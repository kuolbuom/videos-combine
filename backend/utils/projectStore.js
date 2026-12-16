const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const uploadsDirectory = require("./uploadsDirectory");

const projectPath = path.join(uploadsDirectory, ".current-project.json");
let pendingWrite = Promise.resolve();

const readCurrentProject = async () => {
  await pendingWrite;
  try {
    return JSON.parse(await fs.promises.readFile(projectPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

const saveCurrentProject = (project) => {
  const operation = pendingWrite.then(async () => {
    const temporaryPath = `${projectPath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.promises.writeFile(
        temporaryPath,
        `${JSON.stringify(project, null, 2)}\n`,
        { encoding: "utf8", flag: "wx" },
      );
      await fs.promises.rename(temporaryPath, projectPath);
    } catch (error) {
      await fs.promises.rm(temporaryPath, { force: true }).catch((cleanupError) => {
        console.error("Could not clean up temporary project file:", cleanupError);
      });
      throw error;
    }
  });
  pendingWrite = operation.catch(() => {});
  return operation;
};

module.exports = { readCurrentProject, saveCurrentProject };
