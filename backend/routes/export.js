const express = require("express");
const { exportVideo } = require("../controllers/export");

const router = express.Router();

router.post("/", exportVideo);

module.exports = router;
