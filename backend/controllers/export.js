const { randomUUID } = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  ffmpegPath,
  getMediaDimensions,
  hasAudioStream,
  runFfmpeg,
  supportsDrawtext,
} = require("../utils/ffmpeg");
const uploadsRoot = require("../utils/uploadsDirectory");

const transitionDuration = 0.15;
const exportJobExpiration = 30 * 60 * 1000;
const exportJobs = new Map();
const activeExportJobs = new Set();
const allowedTransitions = new Set([
  "cut",
  "fade",
  "dissolve",
  "wipeleft",
  "slideleft",
]);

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

const getOutputDimensions = ({ width, height }) => {
  const scale = 1280 / Math.max(width, height);
  return {
    width: Math.max(2, Math.round((width * scale) / 2) * 2),
    height: Math.max(2, Math.round((height * scale) / 2) * 2),
  };
};

const getCaptionCharacterWidth = (character) => {
  if (/\s/u.test(character)) return 0.3;
  if (/[ilI1|.,:;'`!]/u.test(character)) return 0.3;
  if (/[MW@%&]/u.test(character)) return 0.95;
  if (/[A-Z]/u.test(character)) return 0.72;
  if (/[0-9]/u.test(character)) return 0.58;
  if (/[mw]/u.test(character)) return 0.82;
  if (/[fjt]/u.test(character)) return 0.38;
  if (/[a-z]/u.test(character)) return 0.56;
  return 1;
};

const wrapCaptionText = (text, frameWidth, fontSize = 42) => {
  const maxLineWidth = Math.max(1, (frameWidth * 0.8) / fontSize);
  const lines = [];
  let line = "";
  let lineWidth = 0;

  for (const word of text.trim().split(/\s+/u)) {
    const characters = Array.from(word);
    const wordWidth = characters.reduce(
      (width, character) => width + getCaptionCharacterWidth(character),
      0,
    );

    if (
      line &&
      lineWidth + getCaptionCharacterWidth(" ") + wordWidth <= maxLineWidth
    ) {
      line += ` ${word}`;
      lineWidth += getCaptionCharacterWidth(" ") + wordWidth;
      continue;
    }

    if (line) lines.push(line);
    line = "";
    lineWidth = 0;

    for (const character of characters) {
      const characterWidth = getCaptionCharacterWidth(character);
      if (line && lineWidth + characterWidth > maxLineWidth) {
        lines.push(line);
        line = "";
        lineWidth = 0;
      }
      line += character;
      lineWidth += characterWidth;
    }
  }

  if (line) lines.push(line);
  return lines.join("\n");
};

const getExportErrorDetails = (error, plan) => {
  const rawDetails = error instanceof Error ? error.message : String(error);
  const errorLines = rawDetails
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const usefulLines = errorLines.filter(
    (line) =>
      !/^(?:ffmpeg version|built with|configuration:|duration:|input #|stream #|failed to set value .* for option)/i.test(
        line,
      ),
  );
  let details = (usefulLines.length ? usefulLines : errorLines)
    .slice(-6)
    .join("\n");
  const paths = [
    uploadsRoot,
    os.tmpdir(),
    ffmpegPath,
    plan.fontPath,
    plan.soundtrackPath,
    ...plan.normalizedClips.map((clip) => clip.filePath),
  ].filter(Boolean);

  for (const filePath of paths) {
    details = details.split(filePath).join("[server path]");
  }
  return details.slice(-1200);
};

const createExportPlan = (body) => {
  const {
    clips,
    soundtrack,
    soundtrackOffset = 0,
    captions = [],
    transitions = [],
  } = body || {};
  if (!Array.isArray(clips) || clips.length === 0 || clips.length > 50) {
    return { status: 400, error: "Add between 1 and 50 clips to export." };
  }
  if (!Array.isArray(captions) || captions.length > 200) {
    return { status: 400, error: "The export supports up to 200 captions." };
  }
  if (!Array.isArray(transitions) || transitions.length > 49) {
    return { status: 400, error: "The export supports up to 49 clip transitions." };
  }
  if (
    captions.some(
      (caption) =>
        !caption || typeof caption !== "object" || typeof caption.clipId !== "string",
    )
  ) {
    return { status: 400, error: "Each caption must be linked to a clip." };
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
      return {
        status: 400,
        error: "Each clip needs a valid type and a duration between 1 and 60 seconds.",
      };
    }
    clipIds.add(clip.id);

    const folder = clip.type === "video" ? "videos" : "";
    const filePath = getUploadPath(clip.filename, folder);
    if (!filePath) {
      return {
        status: 400,
        error: "An image or video in the sequence could not be found.",
      };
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
      return {
        status: 400,
        error: "Each caption needs text and a valid time range within its clip.",
      };
    }

    normalizedClips.push({
      ...clip,
      filePath,
      captions: clipCaptions,
    });
    totalDuration += clip.duration;
  }

  if (captions.some((caption) => !caption || !clipIds.has(caption.clipId))) {
    return {
      status: 400,
      error: "A caption refers to a clip outside the sequence.",
    };
  }

  if (transitions.length > 0 && transitions.length !== normalizedClips.length - 1) {
    return {
      status: 400,
      error: "Choose one transition for each adjacent pair of clips.",
    };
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
      return {
        status: 400,
        error: "Each transition must match adjacent clips and use a supported effect.",
      };
    }
    normalizedTransitions.push(transition?.type || "cut");
  }

  if (totalDuration > 600) {
    return {
      status: 400,
      error: "The total video length cannot exceed 10 minutes.",
    };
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
      return {
        status: 400,
        error: "The soundtrack start time must be between 0 and 36000 seconds.",
      };
    }

    soundtrackPath = getUploadPath(soundtrack, "");
    if (!soundtrackPath) {
      return {
        status: 400,
        error: "The selected soundtrack could not be found.",
      };
    }
  }

  const fontPath = findFont();
  if (captions.length > 0 && !fontPath) {
    return {
      status: 500,
      error: "No supported font was found on the video-rendering server.",
    };
  }

  if (!ffmpegPath) {
    return { status: 500, error: "The video renderer is unavailable on this server." };
  }
  if (captions.length > 0 && !supportsDrawtext) {
    return {
      status: 500,
      error:
        "The video renderer does not support captions. Configure FFmpeg with drawtext and libfreetype.",
    };
  }

  return {
    normalizedClips,
    normalizedTransitions,
    soundtrackPath,
    soundtrackOffset,
    captions,
    outputDuration,
    fontPath,
  };
};

const renderExport = async (plan) => {
  const {
    normalizedClips,
    normalizedTransitions,
    soundtrackPath,
    soundtrackOffset,
    outputDuration,
    fontPath,
  } = plan;
  let workDirectory;
  try {
    workDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "media-studio-"));
    const outputPath = path.join(workDirectory, "export.mp4");
    const outputDimensions = getOutputDimensions(
      await getMediaDimensions(normalizedClips[0].filePath),
    );
    const clipAudioAvailable = [];
    if (!soundtrackPath) {
      for (const clip of normalizedClips) {
        clipAudioAvailable.push(
          clip.type === "video" ? await hasAudioStream(clip.filePath) : false,
        );
      }
    }
    const hasClipAudio = clipAudioAvailable.some(Boolean);
    const args = [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-filter_complex_threads",
      "1",
    ];
    const filters = [];
    const clipLabels = [];
    const audioClipLabels = [];

    normalizedClips.forEach((clip, index) => {
      if (clip.type === "image") {
        args.push("-loop", "1", "-framerate", "30", "-t", String(clip.duration));
      }
      args.push("-threads", "1", "-i", clip.filePath);

      let chain =
        `[${index}:v]trim=duration=${clip.duration},setpts=PTS-STARTPTS,` +
        `scale=${outputDimensions.width}:${outputDimensions.height}:force_original_aspect_ratio=decrease,` +
        `pad=${outputDimensions.width}:${outputDimensions.height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,` +
        `tpad=stop_mode=clone:stop_duration=${clip.duration},` +
        `trim=duration=${clip.duration},settb=AVTB`;

      clip.captions.forEach((caption, captionIndex) => {
        const lines = wrapCaptionText(caption.text, outputDimensions.width).split(
          "\n",
        );
        lines.forEach((line, lineIndex) => {
          const textFile = `caption-${index}-${captionIndex}-${lineIndex}.txt`;
          fs.writeFileSync(
            path.join(workDirectory, textFile),
            line,
            "utf8",
          );
          const bottomOffset = 48 + (lines.length - lineIndex - 1) * 56;
          chain +=
            `,drawtext=fontfile='${escapeFilterPath(fontPath)}':` +
            `textfile='${textFile}':fontcolor=white:fontsize=42:borderw=2:` +
            "bordercolor=black:" +
            `x=(w-text_w)/2:y=h-text_h-${bottomOffset}:` +
            `enable='between(t\\,${caption.start}\\,${caption.end})'`;
        });
      });

      const label = `clip${index}`;
      filters.push(`${chain}[${label}]`);
      clipLabels.push(label);

      if (!soundtrackPath && hasClipAudio) {
        const audioLabel = `audioClip${index}`;
        if (clipAudioAvailable[index]) {
          filters.push(
            `[${index}:a:0]aresample=48000,` +
              "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo," +
              `atrim=duration=${clip.duration},asetpts=PTS-STARTPTS,` +
              `apad=whole_dur=${clip.duration},atrim=duration=${clip.duration}[${audioLabel}]`,
          );
        } else {
          filters.push(
            `anullsrc=r=48000:cl=stereo,atrim=duration=${clip.duration},` +
              `asetpts=PTS-STARTPTS[${audioLabel}]`,
          );
        }
        audioClipLabels.push(audioLabel);
      }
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

    let audioSequenceLabel;
    if (!soundtrackPath && hasClipAudio) {
      audioSequenceLabel = audioClipLabels[0];
      for (let index = 0; index < normalizedTransitions.length; index += 1) {
        const transition = normalizedTransitions[index];
        const nextLabel = `audioSequence${index + 1}`;
        if (transition === "cut") {
          filters.push(
            `[${audioSequenceLabel}][${audioClipLabels[index + 1]}]` +
              `concat=n=2:v=0:a=1[${nextLabel}]`,
          );
        } else {
          filters.push(
            `[${audioSequenceLabel}][${audioClipLabels[index + 1]}]` +
              `acrossfade=d=${transitionDuration}:c1=tri:c2=tri[${nextLabel}]`,
          );
        }
        audioSequenceLabel = nextLabel;
      }
      filters.push(
        `[${audioSequenceLabel}]atrim=duration=${outputDuration},` +
          "asetpts=PTS-STARTPTS[aout]",
      );
    }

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
    if (soundtrackPath || hasClipAudio) {
      args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k");
    } else {
      args.push("-an");
    }
    args.push(
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-preset",
      "ultrafast",
      "-crf",
      "23",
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
    return { outputPath, workDirectory };
  } catch (error) {
    if (workDirectory) {
      await fs.promises
        .rm(workDirectory, { recursive: true, force: true })
        .catch((cleanupError) => {
          console.error("Could not clean up failed video export:", cleanupError);
        });
    }
    throw error;
  }
};

const removeExportJob = (jobId) => {
  const job = exportJobs.get(jobId);
  if (!job) return;

  clearTimeout(job.expirationTimer);
  exportJobs.delete(jobId);
  if (job.workDirectory) {
    fs.promises
      .rm(job.workDirectory, { recursive: true, force: true })
      .catch((error) => {
        console.error("Could not clean up video export files:", error);
      });
  }
};

const startExport = (req, res) => {
  const plan = createExportPlan(req.body);
  if (plan.status) {
    return res.status(plan.status).json({ error: plan.error });
  }
  if (activeExportJobs.size > 0) {
    return res.status(429).json({ error: "Another video export is already running." });
  }

  const jobId = randomUUID();
  const job = { status: "queued" };
  exportJobs.set(jobId, job);
  activeExportJobs.add(jobId);

  setImmediate(async () => {
    job.status = "processing";
    try {
      const result = await renderExport(plan);
      job.outputPath = result.outputPath;
      job.workDirectory = result.workDirectory;
      job.status = "completed";
    } catch (error) {
      console.error("Video export failed:", error);
      job.error = "Video export failed. Check the media formats and try again.";
      job.details = getExportErrorDetails(error, plan);
      job.status = "failed";
    } finally {
      activeExportJobs.delete(jobId);
      job.expirationTimer = setTimeout(
        () => removeExportJob(jobId),
        exportJobExpiration,
      );
      if (typeof job.expirationTimer.unref === "function") {
        job.expirationTimer.unref();
      }
    }
  });

  return res.status(202).json({ jobId, status: job.status });
};

const getExportJob = (req, res) => {
  const job = exportJobs.get(req.params.id);
  if (!job) {
    return res.status(404).json({ error: "Export job was not found or has expired." });
  }

  return res.json({
    status: job.status,
    ...(job.error ? { error: job.error } : {}),
    ...(job.details ? { details: job.details } : {}),
  });
};

const downloadExport = (req, res) => {
  const job = exportJobs.get(req.params.id);
  if (!job) {
    return res.status(404).json({ error: "Export job was not found or has expired." });
  }
  if (job.status !== "completed" || !job.outputPath) {
    return res.status(409).json({ error: "The export is not ready to download." });
  }

  return res.download(job.outputPath, "media-studio-video.mp4", (error) => {
    removeExportJob(req.params.id);
    if (error && !res.headersSent) {
      console.error("Video export download failed:", error);
      res.status(500).json({ error: "The video was rendered but could not be downloaded." });
    }
  });
};

module.exports = {
  startExport,
  getExportJob,
  downloadExport,
  wrapCaptionText,
};
