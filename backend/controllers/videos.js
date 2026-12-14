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

// Upload video
const uploadVideo = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Video file is required." });
  }

  if (!ffmpegPath) {
    await removeUploadedFiles([req.file.path], "video");
    return res
      .status(500)
      .json({ error: "Video processing is unavailable on this server." });
  }

  const normalizedFilename = `${path.parse(req.file.filename).name}-browser.mp4`;
  const normalizedPath = path.join(path.dirname(req.file.path), normalizedFilename);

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
        "veryfast",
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
  } catch (error) {
    console.error("Video upload conversion failed:", error);
    await removeUploadedFiles([req.file.path, normalizedPath], "video");
    return res.status(400).json({
      error: "This video could not be converted. Try an MP4 or MOV video.",
    });
  }

  await removeUploadedFiles([req.file.path], "video");

  try {
    const video = new Video({
      title: req.body.title,
      description: req.body.description,
      filename: normalizedFilename,
      path: normalizedPath,
      mimetype: "video/mp4",
      size: req.file.size,
    });
    const savedVideo = await video.save();
    return res.status(201).json(savedVideo);
  } catch (error) {
    console.error("Could not save processed video:", error);
    await removeUploadedFiles([normalizedPath], "video");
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
