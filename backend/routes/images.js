const express = require("express");
const router = express.Router();

const upload = require("../utils/multer");
const {
  uploadImage,
  getImages,
  updateImage,
  deleteImage,
} = require("../controllers/images");

// Upload an image
router.post("/upload", upload.single("image"), uploadImage);

// Get all images
router.get("/", getImages);
router.patch("/:id", updateImage);
router.delete("/:id", deleteImage);

module.exports = router;
