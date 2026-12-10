const Audio = require("../models/audio");
const createMediaManagement = require("../utils/mediaManagement");

const {
  updateMedia: updateAudio,
  deleteMedia: deleteAudio,
} = createMediaManagement(Audio, "");

// Upload audio
const uploadAudio = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: "No audio file uploaded",
      });
    }

    const { title, description } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({
        error: "Audio title is required",
      });
    }

    const audio = new Audio({
      title: title.trim(),
      description: description || "",
      filename: req.file.filename,
      path: req.file.path,
      mimetype: req.file.mimetype,
    });

    const savedAudio = await audio.save();

    res.status(201).json(savedAudio);
  } catch (error) {
    console.error("Audio upload error:", error);

    res.status(500).json({
      error: "Failed to upload audio",
    });
  }
};

// Get all audio files
const getAudios = async (req, res) => {
  try {
    const audios = await Audio.find({}).sort({ createdAt: -1 });

    res.json(audios);
  } catch (error) {
    console.error("Get audio error:", error);

    res.status(500).json({
      error: "Failed to retrieve audio files",
    });
  }
};

module.exports = {
  uploadAudio,
  getAudios,
  updateAudio,
  deleteAudio,
};
