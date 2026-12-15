const { createMedia, listMedia } = require("../utils/mediaStore");
const removeUploadedFiles = require("../utils/removeUploadedFiles");
const createMediaManagement = require("../utils/mediaManagement");

const {
  updateMedia: updateAudio,
  deleteMedia: deleteAudio,
} = createMediaManagement("audio", "");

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
      await removeUploadedFiles([req.file.path], "audio");
      return res.status(400).json({
        error: "Audio title is required",
      });
    }

    const savedAudio = await createMedia("audio", {
      title: title.trim(),
      description:
        typeof description === "string" ? description.trim() : "",
      filename: req.file.filename,
      path: req.file.path,
      mimetype: req.file.mimetype,
    });

    res.status(201).json(savedAudio);
  } catch (error) {
    console.error("Audio upload error:", error);
    if (req.file) {
      await removeUploadedFiles([req.file.path], "audio");
    }

    res.status(500).json({
      error: "Failed to upload audio",
    });
  }
};

// Get all audio files
const getAudios = async (req, res) => {
  try {
    const audios = await listMedia("audio");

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
