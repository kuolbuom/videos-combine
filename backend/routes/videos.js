const express = require("express");
const router = express.Router();

const upload = require("../utils/videoUpload");
const { uploadVideo, getVideos } = require("../controllers/videos");

// Upload a video
router.post("/upload", upload.single("video"), uploadVideo);

// Get all videos
router.get("/", getVideos);

module.exports = router;
