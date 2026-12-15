const { randomUUID } = require("crypto");
const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const { createMedia, findMedia, listMedia } = require("../utils/mediaStore");
const createMediaManagement = require("../utils/mediaManagement");
const videoUpload = require("../utils/videoUpload");
const { ffmpegPath, runFfmpeg } = require("../utils/ffmpeg");
const removeUploadedFiles = require("../utils/removeUploadedFiles");
const uploadsDirectory = require("../utils/uploadsDirectory");

const videosDirectory = path.join(uploadsDirectory, "videos");
const chunkDirectory = videoUpload.chunkDirectory;
const uploadSessionExpiration = 24 * 60 * 60 * 1000;
const previewConversions = new Map();
const activeUploadCompletions = new Set();
const { MAX_VIDEO_SIZE, VIDEO_CHUNK_SIZE, allowedVideoTypes } = videoUpload;
const {
  updateMedia: updateVideo,
  deleteMedia: deleteVideo,
} = createMediaManagement("videos", "videos");

const normalizeVideo = (inputPath, outputPath) =>
  runFfmpeg(
    [
      "-y",
      "-i",
      inputPath,
      "-map",
      "0:v:0",
      "-map",
      "0:a?",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      "-f",
      "mp4",
      outputPath,
    ],
    path.dirname(inputPath),
  );

const normalizeForPreview = async (inputPath, outputPath) => {
  if (fs.existsSync(outputPath)) return;

  const pendingConversion = previewConversions.get(outputPath);
  if (pendingConversion) return pendingConversion;

  const conversion = normalizeVideo(inputPath, outputPath).finally(() => {
    previewConversions.delete(outputPath);
  });
  previewConversions.set(outputPath, conversion);
  return conversion;
};

const saveVideoRecord = async (file, body, res) => {
  if (!file) {
    return res.status(400).json({ error: "Video file is required." });
  }

  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (!title) {
    await removeUploadedFiles([file.path], "video");
    return res.status(400).json({ error: "Title is required." });
  }

  try {
    const savedVideo = await createMedia("videos", {
      title,
      description:
        typeof body?.description === "string"
          ? body.description.trim()
          : "",
      filename: file.filename,
      path: file.path,
      mimetype: file.mimetype,
    });
    return res.status(201).json(savedVideo);
  } catch (error) {
    console.error("Could not save uploaded video:", error);
    await removeUploadedFiles([file.path], "video");
    return res.status(500).json({ error: "Could not save the uploaded video." });
  }
};

const uploadVideo = (req, res) => saveVideoRecord(req.file, req.body, res);

const removeExpiredUploadSessions = async () => {
  const directories = await fs.promises.readdir(chunkDirectory, {
    withFileTypes: true,
  });
  const expirationCutoff = Date.now() - uploadSessionExpiration;
  for (const entry of directories) {
    if (!entry.isDirectory()) continue;
    const sessionPath = path.join(chunkDirectory, entry.name);
    const stats = await fs.promises.stat(sessionPath);
    if (stats.mtimeMs < expirationCutoff) {
      await fs.promises.rm(sessionPath, { recursive: true, force: true });
    }
  }
};

const startVideoUpload = async (req, res) => {
  const { fileName, fileSize, mimetype } = req.body || {};
  if (
    typeof fileName !== "string" ||
    !fileName.trim() ||
    fileName.length > 255 ||
    !Number.isInteger(fileSize) ||
    fileSize < 1 ||
    !allowedVideoTypes.has(mimetype)
  ) {
    return res.status(400).json({ error: "Invalid video upload details." });
  }
  if (fileSize > MAX_VIDEO_SIZE) {
    return res.status(413).json({ error: "Videos must be 100 MB or smaller." });
  }

  try {
    await removeExpiredUploadSessions();
    const uploadId = randomUUID();
    const sessionPath = path.join(chunkDirectory, uploadId);
    await fs.promises.mkdir(sessionPath);
    const originalName = path.basename(fileName.replace(/\\/g, "/"));
    const session = {
      originalName,
      fileSize,
      mimetype,
      chunkSize: VIDEO_CHUNK_SIZE,
      chunkCount: Math.ceil(fileSize / VIDEO_CHUNK_SIZE),
    };
    await fs.promises.writeFile(
      path.join(sessionPath, "upload.json"),
      JSON.stringify(session),
      { flag: "wx" },
    );
    return res.status(201).json({
      uploadId,
      chunkSize: VIDEO_CHUNK_SIZE,
      chunkCount: session.chunkCount,
    });
  } catch (error) {
    console.error("Could not start chunked video upload:", error);
    return res.status(500).json({ error: "Could not start the video upload." });
  }
};

const loadVideoUploadSession = async (req, res, next) => {
  try {
    const sessionPath = path.join(
      chunkDirectory,
      req.params.uploadId,
      "upload.json",
    );
    const session = JSON.parse(await fs.promises.readFile(sessionPath, "utf8"));
    if (
      !Number.isInteger(session.fileSize) ||
      session.fileSize < 1 ||
      session.fileSize > MAX_VIDEO_SIZE ||
      !Number.isInteger(session.chunkCount) ||
      !Number.isInteger(session.chunkSize) ||
      session.chunkSize !== VIDEO_CHUNK_SIZE ||
      session.chunkCount !== Math.ceil(session.fileSize / VIDEO_CHUNK_SIZE) ||
      typeof session.originalName !== "string" ||
      !allowedVideoTypes.has(session.mimetype)
    ) {
      throw new Error("The video upload session is invalid.");
    }
    req.videoUploadSession = session;
    return next();
  } catch (error) {
    if (error.code === "ENOENT") {
      return res.status(404).json({ error: "Video upload session was not found." });
    }
    console.error("Could not read video upload session:", error);
    return res.status(500).json({ error: "Could not read the video upload session." });
  }
};

const storeVideoUploadChunk = async (req, res) => {
  if (activeUploadCompletions.has(req.params.uploadId)) {
    if (req.file) await removeUploadedFiles([req.file.path], "video upload chunk");
    return res.status(409).json({ error: "This video upload is already completing." });
  }
  if (!req.file) {
    return res.status(400).json({ error: "Video upload chunk is required." });
  }
  const index = Number(req.params.index);
  const { chunkCount, chunkSize, fileSize } = req.videoUploadSession;
  if (index >= chunkCount) {
    await removeUploadedFiles([req.file.path], "video upload chunk");
    return res.status(400).json({ error: "Video upload chunk index is invalid." });
  }

  const expectedSize =
    index === chunkCount - 1 ? fileSize - index * chunkSize : chunkSize;
  if (req.file.size !== expectedSize) {
    await removeUploadedFiles([req.file.path], "video upload chunk");
    return res.status(400).json({ error: "Video upload chunk size is invalid." });
  }

  return res.json({ received: index });
};

const completeVideoUpload = async (req, res) => {
  const { uploadId } = req.params;
  if (activeUploadCompletions.has(uploadId)) {
    return res.status(409).json({ error: "This video upload is already completing." });
  }

  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  if (!title) {
    return res.status(400).json({ error: "Title is required." });
  }

  activeUploadCompletions.add(uploadId);
  let outputPath;
  try {
    const session = req.videoUploadSession;
    const sessionPath = path.join(chunkDirectory, uploadId);
    for (let index = 0; index < session.chunkCount; index += 1) {
      const chunkPath = path.join(sessionPath, `${index}.part`);
      let chunkStats;
      try {
        chunkStats = await fs.promises.stat(chunkPath);
      } catch (error) {
        if (error.code === "ENOENT") {
          return res.status(400).json({ error: `Video upload part ${index + 1} is missing.` });
        }
        throw error;
      }

      const expectedSize =
        index === session.chunkCount - 1
          ? session.fileSize - index * session.chunkSize
          : session.chunkSize;
      if (chunkStats.size !== expectedSize) {
        return res.status(400).json({
          error: `Video upload part ${index + 1} has an invalid size.`,
        });
      }
    }

    const sourceExtension = path.extname(session.originalName).toLowerCase();
    const extension = /^\.[a-z0-9]{1,10}$/.test(sourceExtension)
      ? sourceExtension
      : ".mp4";
    const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`;
    outputPath = path.join(videosDirectory, filename);
    const chunks = async function* () {
      for (let index = 0; index < session.chunkCount; index += 1) {
        yield await fs.promises.readFile(
          path.join(sessionPath, `${index}.part`),
        );
      }
    };
    await pipeline(
      Readable.from(chunks()),
      fs.createWriteStream(outputPath, { flags: "wx" }),
    );

    const outputStats = await fs.promises.stat(outputPath);
    if (outputStats.size !== session.fileSize) {
      throw new Error("The assembled video size did not match the uploaded size.");
    }

    await saveVideoRecord(
      {
        filename,
        path: outputPath,
        mimetype: session.mimetype,
        size: outputStats.size,
      },
      req.body,
      res,
    );
    if (res.statusCode === 201) {
      await fs.promises
        .rm(sessionPath, { recursive: true, force: true })
        .catch((error) => {
          console.error("Could not remove completed video upload chunks:", error);
        });
    }
  } catch (error) {
    console.error("Could not complete chunked video upload:", error);
    if (outputPath) await removeUploadedFiles([outputPath], "video");
    if (!res.headersSent) {
      return res.status(500).json({ error: "Could not assemble the uploaded video." });
    }
  } finally {
    activeUploadCompletions.delete(uploadId);
  }
};

const cancelVideoUpload = async (req, res) => {
  const { uploadId } = req.params;
  if (activeUploadCompletions.has(uploadId)) {
    return res.status(409).json({ error: "This video upload is already completing." });
  }

  try {
    await fs.promises.rm(path.join(chunkDirectory, uploadId), {
      recursive: true,
      force: true,
    });
    return res.json({ deleted: true });
  } catch (error) {
    console.error("Could not remove incomplete video upload:", error);
    return res.status(500).json({ error: "Could not cancel the video upload." });
  }
};

const getVideoPreview = async (req, res) => {
  try {
    const video = await findMedia("videos", req.params.id);
    if (!video) {
      return res.status(404).json({ error: "Video was not found." });
    }

    if (
      typeof video.filename !== "string" ||
      path.basename(video.filename) !== video.filename
    ) {
      return res.status(404).json({ error: "Video file was not found." });
    }

    const sourcePath = path.join(videosDirectory, video.filename);
    if (!fs.existsSync(sourcePath)) {
      return res.status(404).json({ error: "Video file was not found." });
    }

    if (video.filename.endsWith("-browser.mp4")) {
      return res.type("video/mp4").sendFile(sourcePath);
    }

    if (!ffmpegPath) {
      return res
        .status(503)
        .json({ error: "Video conversion is unavailable on this server." });
    }

    const normalizedFilename = `${path.parse(video.filename).name}-browser.mp4`;
    const normalizedPath = path.join(videosDirectory, normalizedFilename);
    try {
      await normalizeForPreview(sourcePath, normalizedPath);
    } catch (error) {
      console.error("Could not prepare video preview:", error);
      await fs.promises.rm(normalizedPath, { force: true });
      return res
        .status(422)
        .json({ error: "This video format could not be prepared for preview." });
    }

    return res.type("video/mp4").sendFile(normalizedPath, (error) => {
      if (error && !res.headersSent) {
        console.error("Could not send normalized video preview:", error);
        res.status(500).json({ error: "Could not load this video preview." });
      }
    });
  } catch (error) {
    console.error("Could not load video preview:", error);
    return res.status(500).json({ error: "Could not load this video preview." });
  }
};

// Get all videos
const getVideos = async (req, res) => {
  try {
    const videos = await listMedia("videos");
    res.status(200).json(videos);
  } catch (error) {
    console.error("Could not retrieve videos:", error);
    res.status(500).json({ error: "Could not retrieve videos." });
  }
};

module.exports = {
  uploadVideo,
  startVideoUpload,
  loadVideoUploadSession,
  storeVideoUploadChunk,
  completeVideoUpload,
  cancelVideoUpload,
  getVideoPreview,
  getVideos,
  updateVideo,
  deleteVideo,
};
