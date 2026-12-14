const express = require("express");
const router = express.Router();

const upload = require("../utils/videoUpload");
const {
  uploadVideo,
  getVideoPreview,
  getVideos,
  updateVideo,
  deleteVideo,
} = require("../controllers/videos");

const receiveVideoUpload = (req, res, next) => {
  upload.single("video")(req, res, (error) => {
    if (!error) return next();

    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "Videos must be 100 MB or smaller." });
    }
    if (error.code === "UNSUPPORTED_VIDEO_TYPE") {
      return res.status(400).json({ error: error.message });
    }

    console.error("Video upload request failed:", error);
    return res.status(500).json({ error: "Could not receive the video upload." });
  });
};

// Upload a video
router.post("/upload", receiveVideoUpload, uploadVideo);
router.get("/:id/preview", getVideoPreview);

// Get all videos
router.get("/", getVideos);
router.patch("/:id", updateVideo);
router.delete("/:id", deleteVideo);

module.exports = router;
