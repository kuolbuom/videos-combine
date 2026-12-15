const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const ffmpegStaticPath = require("ffmpeg-static");

const candidates = [
  process.env.FFMPEG_PATH,
  ffmpegStaticPath,
  "/usr/bin/ffmpeg",
  "/usr/local/bin/ffmpeg",
].filter(Boolean);

const probeCandidate = (candidate) => {
  try {
    if (candidate !== "ffmpeg") {
      fs.accessSync(candidate, fs.constants.F_OK | fs.constants.X_OK);
    }
    const result = spawnSync(candidate, ["-hide_banner", "-filters"], {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    });
    if (result.error || result.status !== 0) return null;

    return {
      path: candidate,
      supportsDrawtext: /\bdrawtext\s+V->V\b/.test(
        `${result.stdout || ""}\n${result.stderr || ""}`,
      ),
    };
  } catch {
    return null;
  }
};

const availableCandidates = candidates.map(probeCandidate).filter(Boolean);
const selectedCandidate =
  availableCandidates.find((candidate) => candidate.supportsDrawtext) ||
  availableCandidates[0];
const ffmpegPath = selectedCandidate?.path;
const supportsDrawtext = selectedCandidate?.supportsDrawtext || false;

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

const getMediaDimensions = (filePath) =>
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
      const match = output.match(
        /Stream #\d+:\d+(?:\[[^\]]+\])?(?:\([^)]*\))?: Video:.*?\b(\d{2,5})x(\d{2,5})\b/i,
      );
      if (!match) {
        reject(new Error(output || `FFmpeg media probe exited with code ${code}`));
        return;
      }

      let width = Number(match[1]);
      let height = Number(match[2]);
      const rotationMatch =
        output.match(/rotation of (-?\d+(?:\.\d+)?) degrees/i) ||
        output.match(/rotate\s*:\s*(-?\d+(?:\.\d+)?)/i);
      if (rotationMatch && Math.abs(Math.round(Number(rotationMatch[1])) % 180) === 90) {
        [width, height] = [height, width];
      }

      resolve({ width, height });
    });
  });

module.exports = {
  ffmpegPath,
  getMediaDimensions,
  hasAudioStream,
  runFfmpeg,
  supportsDrawtext,
};
