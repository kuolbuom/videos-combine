const express = require("express");
const router = express.Router();

const upload = require("../utils/videoUpload");
const {
  uploadVideo,
  getVideos,
  updateVideo,
  deleteVideo,
} = require("../controllers/videos");

// Upload a video
router.post("/upload", upload.single("video"), uploadVideo);

// Get all videos
router.get("/", getVideos);
router.patch("/:id", updateVideo);
router.delete("/:id", deleteVideo);

module.exports = router;
