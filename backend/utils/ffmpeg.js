const { spawn } = require("child_process");
const fs = require("fs");
const ffmpegStaticPath = require("ffmpeg-static");

const candidates = [
  process.env.FFMPEG_PATH,
  ffmpegStaticPath,
  "/usr/bin/ffmpeg",
  "/usr/local/bin/ffmpeg",
].filter(Boolean);

const ffmpegPath = candidates.find((candidate) => {
  if (candidate === "ffmpeg") return true;
  try {
    fs.accessSync(candidate, fs.constants.F_OK | fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
});

const runFfmpeg = (args, cwd) =>
  new Promise((resolve, reject) => {
    const process = spawn(ffmpegPath, args, { cwd, windowsHide: true });
    let errorOutput = "";

    process.stderr.on("data", (chunk) => {
      errorOutput = `${errorOutput}${chunk}`.slice(-16000);
    });
    process.on("error", reject);
    process.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(errorOutput || `FFmpeg exited with code ${code}`));
      }
    });
  });

const hasAudioStream = (filePath) =>
  new Promise((resolve, reject) => {
    const process = spawn(ffmpegPath, ["-hide_banner", "-i", filePath], {
      windowsHide: true,
    });
    let output = "";

    process.stderr.on("data", (chunk) => {
      output = `${output}${chunk}`.slice(-16000);
    });
    process.on("error", reject);
    process.on("close", (code) => {
      if (/Stream #0:\d+.*Audio:/i.test(output)) {
        resolve(true);
      } else if (
        /Input #0,/.test(output) &&
        /Stream #0:\d+.*Video:/i.test(output)
      ) {
        resolve(false);
      } else {
        reject(new Error(output || `FFmpeg media probe exited with code ${code}`));
      }
    });
  });

module.exports = { ffmpegPath, hasAudioStream, runFfmpeg };
