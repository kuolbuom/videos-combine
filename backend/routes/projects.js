const express = require("express");
const { getCurrentProject, putCurrentProject } = require("../controllers/projects");

const router = express.Router();

router.get("/current", getCurrentProject);
router.put("/current", putCurrentProject);

module.exports = router;
