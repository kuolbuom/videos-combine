const multer = require("multer");
const path = require("path");
const fs = require("fs");
const uploadsDirectory = require("./uploadsDirectory");

const videosDirectory = path.join(uploadsDirectory, "videos");
const chunkDirectory = path.join(uploadsDirectory, ".video-upload-chunks");
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;
const VIDEO_CHUNK_SIZE = 4 * 1024 * 1024;
const allowedVideoTypes = new Set([
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  "video/x-m4v",
  "video/3gpp",
  "video/3gpp2",
]);
fs.mkdirSync(videosDirectory, { recursive: true });
fs.mkdirSync(chunkDirectory, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, videosDirectory);
  },

  filename: (req, file, cb) => {
    const uniqueName = Date.now() + "-" + Math.round(Math.random() * 1e9);

    cb(null, uniqueName + path.extname(file.originalname));
  },
});

const fileFilter = (req, file, cb) => {
  if (allowedVideoTypes.has(file.mimetype)) {
    cb(null, true);
  } else {
    const error = new Error("Only supported video files are allowed.");
    error.code = "UNSUPPORTED_VIDEO_TYPE";
    cb(error, false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_VIDEO_SIZE,
  },
});

const chunkStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(chunkDirectory, req.params.uploadId));
  },
  filename: (req, file, cb) => {
    cb(null, `${req.params.index}.part`);
  },
});

const chunkUpload = multer({
  storage: chunkStorage,
  limits: {
    fileSize: VIDEO_CHUNK_SIZE,
  },
});

module.exports = upload;
module.exports.chunk = chunkUpload;
module.exports.MAX_VIDEO_SIZE = MAX_VIDEO_SIZE;
module.exports.VIDEO_CHUNK_SIZE = VIDEO_CHUNK_SIZE;
module.exports.allowedVideoTypes = allowedVideoTypes;
module.exports.chunkDirectory = chunkDirectory;
