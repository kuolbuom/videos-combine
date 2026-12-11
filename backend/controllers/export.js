const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const ffmpegPath = require("ffmpeg-static");

const uploadsRoot = path.join(__dirname, "..", "uploads");
const transitionDuration = 0.15;
const allowedTransitions = new Set([
  "cut",
  "fade",
  "dissolve",
  "wipeleft",
  "slideleft",
]);

const resolveFfmpegPath = () => {
  const candidates = [
    process.env.FFMPEG_PATH,
    ffmpegPath,
    "/usr/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
  ].filter(Boolean);

  return candidates.find((candidate) => {
    if (candidate === "ffmpeg") return true;
    try {
      fs.accessSync(candidate, fs.constants.F_OK | fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
};

const rendererPath = resolveFfmpegPath();

const getUploadPath = (filename, folder) => {
  if (
    typeof filename !== "string" ||
    filename !== path.basename(filename) ||
    filename.includes("..")
  ) {
    return null;
  }

  const filePath = path.join(uploadsRoot, folder, filename);
  return fs.existsSync(filePath) ? filePath : null;
};

const findFont = () => {
  const candidates =
    process.platform === "win32"
      ? [path.join(process.env.WINDIR || "C:\\Windows", "Fonts", "arial.ttf")]
      : [
          "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
          "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
        ];

  return candidates.find((fontPath) => fs.existsSync(fontPath));
};

const escapeFilterPath = (filePath) =>
  filePath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

const runFfmpeg = (args, cwd) =>
  new Promise((resolve, reject) => {
    const process = spawn(rendererPath, args, { cwd, windowsHide: true });
    let errorOutput = "";

    process.stderr.on("data", (chunk) => {
      errorOutput = `${errorOutput}${chunk}`.slice(-16000);
    });
    process.on("error", reject);
    process.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(errorOutput || `FFmpeg exited with code ${code}`));
      }
    });
  });

const exportVideo = async (req, res) => {
  const {
    clips,
    soundtrack,
    soundtrackOffset = 0,
    captions = [],
    transitions = [],
  } = req.body || {};
  if (!Array.isArray(clips) || clips.length === 0 || clips.length > 50) {
    return res.status(400).json({ error: "Add between 1 and 50 clips to export." });
  }
  if (!Array.isArray(captions) || captions.length > 200) {
    return res.status(400).json({ error: "The export supports up to 200 captions." });
  }
  if (!Array.isArray(transitions) || transitions.length > 49) {
    return res.status(400).json({ error: "The export supports up to 49 clip transitions." });
  }
  if (
    captions.some(
      (caption) =>
        !caption || typeof caption !== "object" || typeof caption.clipId !== "string",
    )
  ) {
    return res.status(400).json({ error: "Each caption must be linked to a clip." });
  }

  const normalizedClips = [];
  const clipIds = new Set();
  let totalDuration = 0;
  for (const clip of clips) {
    if (
      !clip ||
      !["image", "video"].includes(clip.type) ||
      typeof clip.id !== "string" ||
      clipIds.has(clip.id) ||
      !Number.isFinite(clip.duration) ||
      clip.duration < 1 ||
      clip.duration > 60
    ) {
      return res.status(400).json({ error: "Each clip needs a valid type and a duration between 1 and 60 seconds." });
    }
    clipIds.add(clip.id);

    const folder = clip.type === "video" ? "videos" : "";
    const filePath = getUploadPath(clip.filename, folder);
    if (!filePath) {
      return res.status(400).json({ error: "An image or video in the sequence could not be found." });
    }

    const clipCaptions = captions.filter((caption) => caption.clipId === clip.id);
    if (
      clipCaptions.some(
        (caption) =>
          typeof caption.text !== "string" ||
          !caption.text.trim() ||
          caption.text.length > 240 ||
          !Number.isFinite(caption.start) ||
          !Number.isFinite(caption.end) ||
          caption.start < 0 ||
          caption.end <= caption.start ||
          caption.end > clip.duration,
      )
    ) {
      return res.status(400).json({ error: "Each caption needs text and a valid time range within its clip." });
    }

    normalizedClips.push({
      ...clip,
      filePath,
      captions: clipCaptions,
    });
    totalDuration += clip.duration;
  }

  if (captions.some((caption) => !caption || !clipIds.has(caption.clipId))) {
    return res.status(400).json({ error: "A caption refers to a clip outside the sequence." });
  }

  if (transitions.length > 0 && transitions.length !== normalizedClips.length - 1) {
    return res.status(400).json({ error: "Choose one transition for each adjacent pair of clips." });
  }
  const normalizedTransitions = [];
  for (let index = 0; index < normalizedClips.length - 1; index += 1) {
    const transition = transitions[index];
    if (
      transitions.length > 0 &&
      (!transition ||
        transition.fromClipId !== normalizedClips[index].id ||
        transition.toClipId !== normalizedClips[index + 1].id ||
        !allowedTransitions.has(transition.type))
    ) {
      return res.status(400).json({ error: "Each transition must match adjacent clips and use a supported effect." });
    }
    normalizedTransitions.push(transition?.type || "cut");
  }

  if (totalDuration > 600) {
    return res.status(400).json({ error: "The total video length cannot exceed 10 minutes." });
  }
  const outputDuration =
    totalDuration -
    normalizedTransitions.filter((transition) => transition !== "cut").length *
      transitionDuration;

  let soundtrackPath = null;
  if (soundtrack) {
    if (
      !Number.isFinite(soundtrackOffset) ||
      soundtrackOffset < 0 ||
      soundtrackOffset > 36000
    ) {
      return res.status(400).json({ error: "The soundtrack start time must be between 0 and 36000 seconds." });
    }

    soundtrackPath = getUploadPath(soundtrack, "");
    if (!soundtrackPath) {
      return res.status(400).json({ error: "The selected soundtrack could not be found." });
    }
  }

  const fontPath = findFont();
  if (captions.length > 0 && !fontPath) {
    return res.status(500).json({ error: "No supported font was found on the video-rendering server." });
  }

  if (!rendererPath) {
    return res.status(500).json({ error: "The video renderer is unavailable on this server." });
  }

  let workDirectory;
  try {
    workDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "media-studio-"));
    const outputPath = path.join(workDirectory, "export.mp4");
    const args = ["-y", "-hide_banner", "-loglevel", "error"];
    const filters = [];
    const clipLabels = [];

    normalizedClips.forEach((clip, index) => {
      if (clip.type === "image") {
        args.push("-loop", "1", "-framerate", "30", "-t", String(clip.duration));
      }
      args.push("-i", clip.filePath);

      let chain =
        `[${index}:v]trim=duration=${clip.duration},setpts=PTS-STARTPTS,` +
        `tpad=stop_mode=clone:stop_duration=${clip.duration},trim=duration=${clip.duration},` +
        "scale=1280:720:force_original_aspect_ratio=decrease," +
        "pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,settb=AVTB";

      clip.captions.forEach((caption, captionIndex) => {
        const textFile = `caption-${index}-${captionIndex}.txt`;
        fs.writeFileSync(
          path.join(workDirectory, textFile),
          caption.text.trim(),
          "utf8",
        );
        chain +=
          `,drawtext=fontfile='${escapeFilterPath(fontPath)}':` +
          `textfile='${textFile}':fontcolor=white:fontsize=42:borderw=2:` +
          "bordercolor=black:" +
          `x=(w-text_w)/2:y=h-text_h-48:enable='between(t\\,${caption.start}\\,${caption.end})'`;
      });

      const label = `clip${index}`;
      filters.push(`${chain}[${label}]`);
      clipLabels.push(label);
    });

    let sequenceLabel = clipLabels[0];
    let sequenceDuration = normalizedClips[0].duration;
    for (let index = 0; index < normalizedTransitions.length; index += 1) {
      const transition = normalizedTransitions[index];
      const nextLabel = `sequence${index + 1}`;
      if (transition === "cut") {
        filters.push(
          `[${sequenceLabel}][${clipLabels[index + 1]}]concat=n=2:v=1:a=0[${nextLabel}]`,
        );
        sequenceDuration += normalizedClips[index + 1].duration;
      } else {
        filters.push(
          `[${sequenceLabel}][${clipLabels[index + 1]}]` +
            `xfade=transition=${transition}:duration=${transitionDuration}:` +
            `offset=${sequenceDuration - transitionDuration}[${nextLabel}]`,
        );
        sequenceDuration +=
          normalizedClips[index + 1].duration - transitionDuration;
      }
      sequenceLabel = nextLabel;
    }
    filters.push(`[${sequenceLabel}]null[vout]`);

    if (soundtrackPath) {
      const audioInputIndex = normalizedClips.length;
      args.push(
        "-stream_loop",
        "-1",
        "-ss",
        String(soundtrackOffset),
        "-i",
        soundtrackPath,
      );
      filters.push(
        `[${audioInputIndex}:a]atrim=duration=${outputDuration},asetpts=PTS-STARTPTS[aout]`,
      );
    }

    args.push(
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[vout]",
    );
    if (soundtrackPath) {
      args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k");
    } else {
      args.push("-an");
    }
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-pix_fmt",
      "yuv420p",
      "-r",
      "30",
      "-t",
      String(outputDuration),
      "-movflags",
      "+faststart",
      outputPath,
    );

    await runFfmpeg(args, workDirectory);
    res.download(outputPath, "media-studio-video.mp4", (error) => {
      fs.promises.rm(workDirectory, { recursive: true, force: true }).catch((cleanupError) => {
        console.error("Could not clean up video export files:", cleanupError);
      });
      if (error && !res.headersSent) {
        console.error("Video export download failed:", error);
        res.status(500).json({ error: "The video was rendered but could not be downloaded." });
      }
    });
  } catch (error) {
    if (workDirectory) {
      await fs.promises.rm(workDirectory, { recursive: true, force: true });
    }
    console.error("Video export failed:", error);
    res.status(500).json({ error: "Video export failed. Check the media formats and try again." });
  }
};

module.exports = { exportVideo };
