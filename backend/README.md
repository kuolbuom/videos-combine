# Backend storage

The database stores media metadata; uploaded media files are stored on disk.
For production, mount a writable persistent disk and set `UPLOADS_DIR` to its
mount path before starting the backend. The default `backend/uploads` directory
is suitable for local development but may be erased by production redeploys or
instance restarts.

All uploads, media URLs, previews, deletes, and exports use the configured
directory. If files were already lost from an ephemeral production filesystem,
they must be uploaded again after persistent storage is configured.

Exports run as in-process background jobs so the initial HTTP request returns
before rendering finishes. Keep the backend at a single instance; job status and
temporary export files are held by that instance. Completed exports expire after
30 minutes if they are not downloaded.

Exports preserve audio embedded in video clips when no separate soundtrack is
selected. A selected soundtrack is used instead of the clips' original audio.
