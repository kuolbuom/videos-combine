const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");

const uploadsDirectory = fs.mkdtempSync(
  path.join(os.tmpdir(), "project-route-test-"),
);
process.env.UPLOADS_DIR = uploadsDirectory;

const express = require("express");
const projectRoutes = require("../routes/projects");

const app = express();
app.use(express.json());
app.use("/api/projects", projectRoutes);

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/projects/current`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  await fs.promises.rm(uploadsDirectory, { recursive: true, force: true });
});

test("saves and reloads a project with timed captions", async () => {
  const project = {
    timeline: [
      {
        id: "video:video-1",
        type: "video",
        assetId: "video-1",
        duration: 8,
      },
    ],
    transitions: {},
    activeClipId: "video:video-1",
    soundtrackId: "",
    soundtrackOffset: 0,
    cropByClip: {},
    captions: [
      {
        id: "caption-1",
        clipId: "video:video-1",
        text: "Saved caption",
        start: 1,
        end: 4,
      },
    ],
  };

  const initialResponse = await fetch(baseUrl);
  assert.equal(initialResponse.status, 200);
  assert.deepEqual(await initialResponse.json(), { project: null });

  const saveResponse = await fetch(baseUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
  assert.equal(saveResponse.status, 200);
  assert.deepEqual(await saveResponse.json(), { saved: true });

  const loadResponse = await fetch(baseUrl);
  assert.equal(loadResponse.status, 200);
  assert.deepEqual((await loadResponse.json()).project, {
    ...project,
    version: 1,
  });

  const updatedProject = {
    ...project,
    captions: [{ ...project.captions[0], text: "Updated caption" }],
  };
  const updateResponse = await fetch(baseUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updatedProject),
  });
  assert.equal(updateResponse.status, 200);

  const updatedLoadResponse = await fetch(baseUrl);
  assert.equal(updatedLoadResponse.status, 200);
  assert.equal(
    (await updatedLoadResponse.json()).project.captions[0].text,
    "Updated caption",
  );
});

test("rejects invalid captions without replacing the saved project", async () => {
  const invalidProject = {
    timeline: [
      {
        id: "image:image-1",
        type: "image",
        assetId: "image-1",
        duration: 5,
      },
    ],
    transitions: {},
    activeClipId: "image:image-1",
    soundtrackId: "",
    soundtrackOffset: 0,
    cropByClip: {},
    captions: [
      {
        id: "caption-invalid",
        clipId: "image:image-1",
        text: "Out of bounds",
        start: 1,
        end: 6,
      },
    ],
  };

  const response = await fetch(baseUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(invalidProject),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: "The project data is invalid.",
  });

  const loadResponse = await fetch(baseUrl);
  assert.equal(loadResponse.status, 200);
  const storedProject = (await loadResponse.json()).project;
  assert.equal(storedProject.captions[0].text, "Updated caption");
});
