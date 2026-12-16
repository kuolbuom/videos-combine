# Backend storage

Media metadata is stored in `.media-library.json` inside `UPLOADS_DIR`; uploaded
media files are stored in the same directory. For production, mount a writable
persistent disk and set `UPLOADS_DIR` to its mount path before starting the
backend. The default `backend/uploads` directory is suitable for local
development but may be erased by production redeploys or instance restarts.

The editor's current timeline, captions, transitions, crop settings, and
soundtrack selection are autosaved to `.current-project.json` in the same
directory. This is one shared project for the single backend instance; mount
persistent storage to keep it across restarts and redeploys.

All uploads, media URLs, previews, deletes, and exports use the configured
directory. If files were already lost from an ephemeral production filesystem,
they must be uploaded again after persistent storage is configured.

The JSON library replaces MongoDB and is intended for one backend instance.
Writes are serialized within that process; do not run multiple instances against
the same library file. Existing MongoDB records are not imported automatically.
Export or migrate those records before removing the old database if their
titles/descriptions must be retained. The uploaded media files themselves are
not deleted by this change.

Exports run as in-process background jobs so the initial HTTP request returns
before rendering finishes. Keep the backend at a single instance; job status and
temporary export files are held by that instance. Completed exports expire after
30 minutes if they are not downloaded.

Exports preserve audio embedded in video clips when no separate soundtrack is
selected. A selected soundtrack is used instead of the clips' original audio.

Caption exports require an FFmpeg build with the `drawtext` filter and
`libfreetype`. The backend checks available FFmpeg executables and prefers one
with `drawtext`; if none is available, set `FFMPEG_PATH` to a compatible FFmpeg
binary on the production host. Caption lines wrap and stay centered within 80%
of the output frame width.

Video uploads support files up to 100 MiB. Larger browser uploads are sent in
4 MiB chunks to work around common per-request limits; incomplete chunks are
pruned on a later upload after 24 hours or removed when the browser cancels an
upload. Uploading stores the original video without transcoding; unsupported
browser previews are normalized only when needed.

Exports match the first clip's aspect ratio, preserve full frames, and scale the
longest side to 1280 pixels. H.264 uses the `ultrafast` preset to reduce render
time while keeping the existing single-thread resource limit.
