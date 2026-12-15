const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");

const uploadsDirectory = fs.mkdtempSync(
  path.join(os.tmpdir(), "video-chunk-upload-test-"),
);
process.env.UPLOADS_DIR = uploadsDirectory;

const express = require("express");
const videoRoutes = require("../routes/videos");
const { VIDEO_CHUNK_SIZE } = require("../utils/videoUpload");

const app = express();
app.use(express.json());
app.use("/api/videos", videoRoutes);
let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/videos`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await fs.promises.rm(uploadsDirectory, { recursive: true, force: true });
});

test("uploads, assembles, and stores a video in small chunks", async () => {
  const contents = Buffer.alloc(VIDEO_CHUNK_SIZE + 37, 91);
  const initResponse = await fetch(`${baseUrl}/upload/chunks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: "phone-video.mp4",
      fileSize: contents.length,
      mimetype: "video/mp4",
    }),
  });
  assert.equal(initResponse.status, 201);
  const { uploadId, chunkSize } = await initResponse.json();
  assert.equal(chunkSize, VIDEO_CHUNK_SIZE);

  for (let index = 0; index < Math.ceil(contents.length / chunkSize); index += 1) {
    const start = index * chunkSize;
    const form = new FormData();
    form.append(
      "chunk",
      new Blob([contents.subarray(start, Math.min(start + chunkSize, contents.length))]),
      `phone-video.part-${index}`,
    );
    const chunkResponse = await fetch(
      `${baseUrl}/upload/chunks/${uploadId}/${index}`,
      { method: "PUT", body: form },
    );
    assert.equal(chunkResponse.status, 200);
  }

  const completeResponse = await fetch(
    `${baseUrl}/upload/chunks/${uploadId}/complete`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Phone video", description: "" }),
    },
  );
  assert.equal(completeResponse.status, 201);
  const savedVideo = await completeResponse.json();
  assert.equal(savedVideo.title, "Phone video");
  assert.deepEqual(await fs.promises.readFile(savedVideo.path), contents);
});

test("keeps the existing single-request video upload endpoint working", async () => {
  const contents = Buffer.from("small video upload");
  const form = new FormData();
  form.append("title", "Small video");
  form.append("description", "Existing upload path");
  form.append(
    "video",
    new Blob([contents], { type: "video/mp4" }),
    "small-video.mp4",
  );

  const uploadResponse = await fetch(`${baseUrl}/upload`, {
    method: "POST",
    body: form,
  });
  assert.equal(uploadResponse.status, 201);
  const savedVideo = await uploadResponse.json();
  assert.equal(savedVideo.title, "Small video");
  assert.deepEqual(await fs.promises.readFile(savedVideo.path), contents);
});
