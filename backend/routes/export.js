const express = require("express");
const {
  startExport,
  getExportJob,
  downloadExport,
} = require("../controllers/export");

const router = express.Router();

router.post("/", startExport);
router.get("/jobs/:id", getExportJob);
router.get("/jobs/:id/download", downloadExport);

module.exports = router;
