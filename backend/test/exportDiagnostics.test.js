const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");

const uploadsDirectory = fs.mkdtempSync(
  path.join(os.tmpdir(), "export-diagnostics-test-"),
);
process.env.UPLOADS_DIR = uploadsDirectory;

const { ffmpegPath } = require("../utils/ffmpeg");
const { getExportJob, startExport } = require("../controllers/export");

after(async () => {
  await fs.promises.rm(uploadsDirectory, { recursive: true, force: true });
});

const response = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test(
  "returns sanitized renderer details when an export fails",
  { skip: !ffmpegPath },
  async () => {
    const filename = "invalid-video.mp4";
    const videosDirectory = path.join(uploadsDirectory, "videos");
    await fs.promises.mkdir(videosDirectory, { recursive: true });
    await fs.promises.writeFile(
      path.join(videosDirectory, filename),
      "not a video",
    );

    const originalConsoleError = console.error;
    console.error = () => {};
    try {
      const startResponse = response();
      startExport(
        {
          body: {
            clips: [{ id: "clip-1", type: "video", filename, duration: 1 }],
          },
        },
        startResponse,
      );
      assert.equal(startResponse.statusCode, 202);

      let job;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        const statusResponse = response();
        getExportJob(
          { params: { id: startResponse.body.jobId } },
          statusResponse,
        );
        job = statusResponse.body;
        if (job.status === "failed") break;
      }

      assert.equal(job.status, "failed");
      assert.equal(typeof job.details, "string");
      assert.ok(job.details.length > 0);
      assert.equal(job.details.includes(uploadsDirectory), false);
    } finally {
      console.error = originalConsoleError;
    }
  },
);
