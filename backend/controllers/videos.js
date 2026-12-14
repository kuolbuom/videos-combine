const fs = require("fs");
const path = require("path");
const Video = require("../models/video");
const createMediaManagement = require("../utils/mediaManagement");
const { ffmpegPath, runFfmpeg } = require("../utils/ffmpeg");
const removeUploadedFiles = require("../utils/removeUploadedFiles");

const {
  updateMedia: updateVideo,
  deleteMedia: deleteVideo,
} = createMediaManagement(Video, "videos");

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

  const normalizedFilename = `${path.parse(req.file.filename).name}-browser.mp4`;
  const normalizedPath = path.join(path.dirname(req.file.path), normalizedFilename);
  let filename = req.file.filename;
  let filePath = req.file.path;
  let mimetype = req.file.mimetype;
  let warning;

  if (!browserCompatibleTypes.has(req.file.mimetype)) {
    if (ffmpegPath) {
      try {
        await runFfmpeg(
          [
            "-y",
            "-i",
            req.file.path,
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
            normalizedPath,
          ],
          path.dirname(req.file.path),
        );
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
    const video = new Video({
      title: req.body.title,
      description: req.body.description,
      filename,
      path: filePath,
      mimetype,
      size: req.file.size,
    });
    const savedVideo = await video.save();
    if (filePath !== req.file.path) {
      await removeUploadedFiles([req.file.path], "video");
    }
    return res
      .status(201)
      .json(warning ? { ...savedVideo.toObject(), warning } : savedVideo);
  } catch (error) {
    console.error("Could not save uploaded video:", error);
    await removeUploadedFiles(
      filePath === req.file.path ? [req.file.path] : [req.file.path, filePath],
      "video",
    );
    return res.status(500).json({ error: "Could not save the uploaded video." });
  }
};

// Get all videos
const getVideos = async (req, res) => {
  try {
    const videos = await Video.find().sort({ createdAt: -1 });
    res.status(200).json(videos);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

module.exports = {
  uploadVideo,
  getVideos,
  updateVideo,
  deleteVideo,
};
