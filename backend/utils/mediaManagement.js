const fs = require("fs");
const path = require("path");
const {
  deleteMedia: removeMediaRecord,
  updateMedia: updateMediaRecord,
} = require("./mediaStore");
const uploadsRoot = require("./uploadsDirectory");

const createMediaManagement = (collection, folder) => {
  const updateMedia = async (req, res) => {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id)) {
      return res.status(400).json({ error: "Invalid media ID." });
    }

    const { title, description } = req.body || {};
    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({ error: "Title is required." });
    }
    if (description !== undefined && typeof description !== "string") {
      return res.status(400).json({ error: "Description must be text." });
    }

    try {
      const updates = { title: title.trim() };
      if (description !== undefined) updates.description = description.trim();

      const media = await updateMediaRecord(collection, req.params.id, updates);
      if (!media) {
        return res.status(404).json({ error: "Media was not found." });
      }

      return res.json(media);
    } catch (error) {
      console.error("Could not update media:", error);
      return res.status(500).json({ error: "Could not update media." });
    }
  };

  const deleteMedia = async (req, res) => {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.params.id)) {
      return res.status(400).json({ error: "Invalid media ID." });
    }

    try {
      const media = await removeMediaRecord(collection, req.params.id);
      if (!media) {
        return res.status(404).json({ error: "Media was not found." });
      }

      let warning = "";
      const filename = media.filename;
      if (
        typeof filename !== "string" ||
        filename !== path.basename(filename) ||
        filename.includes("..")
      ) {
        warning = "The library item was deleted, but its file could not be removed.";
        console.error("Refusing to delete media with an invalid filename.");
      } else {
        const filePath = path.join(uploadsRoot, folder, filename);
        try {
          await fs.promises.unlink(filePath);
        } catch (error) {
          if (error.code !== "ENOENT") {
            warning =
              "The library item was deleted, but its file could not be removed.";
            console.error("Could not remove deleted media file:", error);
          }
        }
      }

      return res.json({
        deleted: true,
        ...(warning ? { warning } : {}),
      });
    } catch (error) {
      console.error("Could not delete media:", error);
      return res.status(500).json({ error: "Could not delete media." });
    }
  };

  return { updateMedia, deleteMedia };
};

module.exports = createMediaManagement;
