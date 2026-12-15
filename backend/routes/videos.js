const express = require("express");
const router = express.Router();

const upload = require("../utils/videoUpload");
const {
  uploadVideo,
  startVideoUpload,
  loadVideoUploadSession,
  storeVideoUploadChunk,
  completeVideoUpload,
  cancelVideoUpload,
  getVideoPreview,
  getVideos,
  updateVideo,
  deleteVideo,
} = require("../controllers/videos");

const validateUploadId = (req, res, next) => {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      req.params.uploadId,
    )
  ) {
    return res.status(400).json({ error: "Invalid video upload ID." });
  }
  return next();
};

const validateChunkIndex = (req, res, next) => {
  if (!/^(0|[1-9]\d*)$/.test(req.params.index)) {
    return res.status(400).json({ error: "Invalid video upload chunk index." });
  }
  return next();
};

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

const receiveVideoUploadChunk = (req, res, next) => {
  upload.chunk.single("chunk")(req, res, (error) => {
    if (!error) return next();

    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: "Video upload parts must be 4 MB or smaller.",
      });
    }
    if (error.code === "LIMIT_UNEXPECTED_FILE") {
      return res.status(400).json({ error: "Video upload chunk is required." });
    }

    console.error("Video upload chunk request failed:", error);
    return res
      .status(500)
      .json({ error: "Could not receive the video upload part." });
  });
};

// Upload a video
router.post("/upload/chunks", startVideoUpload);
router.put(
  "/upload/chunks/:uploadId/:index",
  validateUploadId,
  validateChunkIndex,
  loadVideoUploadSession,
  receiveVideoUploadChunk,
  storeVideoUploadChunk,
);
router.post(
  "/upload/chunks/:uploadId/complete",
  validateUploadId,
  loadVideoUploadSession,
  completeVideoUpload,
);
router.delete(
  "/upload/chunks/:uploadId",
  validateUploadId,
  cancelVideoUpload,
);
router.post("/upload", receiveVideoUpload, uploadVideo);
router.get("/:id/preview", getVideoPreview);

// Get all videos
router.get("/", getVideos);
router.patch("/:id", updateVideo);
router.delete("/:id", deleteVideo);

module.exports = router;
