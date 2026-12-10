const express = require("express");
const router = express.Router();

const upload = require("../utils/multer").audio;

const {
  uploadAudio,
  getAudios,
  updateAudio,
  deleteAudio,
} = require("../controllers/audio");

// Upload audio
router.post("/upload", upload.single("audio"), uploadAudio);

// Get all audio files
router.get("/", getAudios);
router.patch("/:id", updateAudio);
router.delete("/:id", deleteAudio);

module.exports = router;
