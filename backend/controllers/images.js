const Image = require("../models/images");
const createMediaManagement = require("../utils/mediaManagement");

const {
  updateMedia: updateImage,
  deleteMedia: deleteImage,
} = createMediaManagement(Image, "");

// Upload an image
const uploadImage = async (req, res) => {
  try {
    const { title, description } = req.body;

    if (!req.file) {
      return res.status(400).json({
        error: "Image file is required",
      });
    }

    if (!title || !title.trim()) {
      return res.status(400).json({
        error: "Title is required",
      });
    }

    const image = new Image({
      title,
      description,
      filename: req.file.filename,
      path: req.file.path,
      contentType: req.file.mimetype,
    });

    const savedImage = await image.save();

    res.status(201).json(savedImage);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
};

// Get all images
const getImages = async (req, res) => {
  try {
    const images = await Image.find().sort({ createdAt: -1 });

    res.json(images);
  } catch (error) {
    res.status(500).json({
      error: error.message,
    });
  }
};

module.exports = {
  uploadImage,
  getImages,
  updateImage,
  deleteImage,
};
