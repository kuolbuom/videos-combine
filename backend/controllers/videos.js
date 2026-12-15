const fs = require("fs");
const path = require("path");
const { createMedia, findMedia, listMedia } = require("../utils/mediaStore");
const createMediaManagement = require("../utils/mediaManagement");
const { ffmpegPath, runFfmpeg } = require("../utils/ffmpeg");
const removeUploadedFiles = require("../utils/removeUploadedFiles");
const uploadsDirectory = require("../utils/uploadsDirectory");

const videosDirectory = path.join(uploadsDirectory, "videos");
const previewConversions = new Map();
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

const browserCompatibleTypes = new Set([
  "video/mp4",
  "video/webm",
  "video/ogg",
]);

// Upload video
const uploadVideo = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Video file is required." });
  }

  const title =
    typeof req.body.title === "string" ? req.body.title.trim() : "";
  if (!title) {
    await removeUploadedFiles([req.file.path], "video");
    return res.status(400).json({ error: "Title is required." });
  }

  const normalizedFilename = `${path.parse(req.file.filename).name}-browser.mp4`;
  const normalizedPath = path.join(path.dirname(req.file.path), normalizedFilename);
  let filename = req.file.filename;
  let filePath = req.file.path;
  let mimetype = req.file.mimetype;
  let warning;

  if (!browserCompatibleTypes.has(req.file.mimetype)) {
    if (ffmpegPath) {
      try {
        await normalizeVideo(req.file.path, normalizedPath);
        await removeUploadedFiles([req.file.path], "video");
        filename = normalizedFilename;
        filePath = normalizedPath;
        mimetype = "video/mp4";
      } catch (error) {
        console.error("Video upload conversion failed:", error);
        await removeUploadedFiles([normalizedPath], "video");
        warning =
          "The video was uploaded, but could not be converted for broader browser support.";
      }
    } else {
      warning =
        "The video was uploaded, but video conversion is unavailable on this server.";
    }
  }

  try {
    const savedVideo = await createMedia("videos", {
      title,
      description:
        typeof req.body.description === "string"
          ? req.body.description.trim()
          : "",
      filename,
      path: filePath,
      mimetype,
    });
    if (filePath !== req.file.path) {
      await removeUploadedFiles([req.file.path], "video");
    }
    return res
      .status(201)
      .json(warning ? { ...savedVideo, warning } : savedVideo);
  } catch (error) {
    console.error("Could not save uploaded video:", error);
    await removeUploadedFiles(
      filePath === req.file.path ? [req.file.path] : [req.file.path, filePath],
      "video",
    );
    return res.status(500).json({ error: "Could not save the uploaded video." });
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
  getVideoPreview,
  getVideos,
  updateVideo,
  deleteVideo,
};
