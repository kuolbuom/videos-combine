const multer = require("multer");
const path = require("path");
const uploadsDirectory = require("./uploadsDirectory");

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDirectory);
  },

  filename: (req, file, cb) => {
    const uniqueName = Date.now() + "-" + Math.round(Math.random() * 1e9);

    cb(null, uniqueName + path.extname(file.originalname));
  },
});

const fileFilter = (req, file, cb) => {
  if (
    file.mimetype.startsWith("image/") ||
    file.mimetype.startsWith("audio/")
  ) {
    cb(null, true);
  } else {
    cb(new Error("Only image and audio files are allowed"), false);
  }
};

const createUpload = (fileSize) =>
  multer({
    storage,
    fileFilter,
    limits: {
      fileSize,
    },
  });

module.exports = createUpload(20 * 1024 * 1024);
module.exports.audio = createUpload(100 * 1024 * 1024);
