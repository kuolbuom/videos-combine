const fs = require("fs");

const removeUploadedFiles = async (filePaths, mediaType) => {
  await Promise.all(
    filePaths.map(async (filePath) => {
      try {
        await fs.promises.rm(filePath, { force: true });
      } catch (error) {
        console.error(`Could not remove a ${mediaType} upload file:`, error);
      }
    }),
  );
};

module.exports = removeUploadedFiles;
