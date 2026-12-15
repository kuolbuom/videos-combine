const fs = require("fs");
const path = require("path");
const heicConvert = require("heic-convert");
const { createMedia, listMedia } = require("../utils/mediaStore");
const createMediaManagement = require("../utils/mediaManagement");
const removeUploadedFiles = require("../utils/removeUploadedFiles");

const {
  updateMedia: updateImage,
  deleteMedia: deleteImage,
} = createMediaManagement("images", "");

// Upload an image
const uploadImage = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Image file is required." });
  }

  const isHeic =
    ["image/heic", "image/heif"].includes(req.file.mimetype) ||
    /\.(heic|heif)$/i.test(req.file.originalname);
  let filename = req.file.filename;
  let filePath = req.file.path;
  let contentType = req.file.mimetype;
  const { title, description } = req.body;

  if (!title || !title.trim()) {
    await removeUploadedFiles([req.file.path], "image");
    return res.status(400).json({
      error: "Title is required",
    });
  }

  if (isHeic) {
    try {
      filename = `${path.parse(req.file.filename).name}-browser.jpg`;
      filePath = path.join(path.dirname(req.file.path), filename);
      const jpeg = await heicConvert({
        buffer: await fs.promises.readFile(req.file.path),
        format: "JPEG",
        quality: 0.9,
      });
      await fs.promises.writeFile(filePath, jpeg);
      await removeUploadedFiles([req.file.path], "image");
      contentType = "image/jpeg";
    } catch (error) {
      console.error("HEIC image conversion failed:", error);
      await removeUploadedFiles([req.file.path, filePath], "image");
      return res.status(400).json({
        error: "This HEIC image could not be converted. Try uploading a JPEG or PNG.",
      });
    }
  }

  try {
    const savedImage = await createMedia("images", {
      title: title.trim(),
      description: typeof description === "string" ? description.trim() : "",
      filename,
      path: filePath,
      contentType,
    });

    return res.status(201).json(savedImage);
  } catch (error) {
    console.error("Could not save uploaded image:", error);
    await removeUploadedFiles([req.file.path, filePath], "image");
    return res.status(500).json({ error: "Could not save the uploaded image." });
  }
};

// Get all images
const getImages = async (req, res) => {
  try {
    const images = await listMedia("images");
    res.json(images);
  } catch (error) {
    console.error("Could not retrieve images:", error);
    res.status(500).json({
      error: "Could not retrieve images.",
    });
  }
};

module.exports = {
  uploadImage,
  getImages,
  updateImage,
  deleteImage,
};
