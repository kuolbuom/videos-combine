const Video = require("../models/video");
const createMediaManagement = require("../utils/mediaManagement");

const {
  updateMedia: updateVideo,
  deleteMedia: deleteVideo,
} = createMediaManagement(Video, "videos");

// Upload video
const uploadVideo = async (req, res) => {
  try {
    const video = new Video({
      title: req.body.title,
      description: req.body.description,
      filename: req.file.filename,
      path: req.file.path,
      mimetype: req.file.mimetype,
      size: req.file.size,
    });

    const savedVideo = await video.save();

    res.status(201).json(savedVideo);
  } catch (error) {
    res.status(500).json({ error: error.message });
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
