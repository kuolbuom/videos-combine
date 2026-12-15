const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");

const storageDirectory = fs.mkdtempSync(
  path.join(os.tmpdir(), "media-store-test-"),
);
process.env.UPLOADS_DIR = storageDirectory;

const {
  createMedia,
  deleteMedia,
  findMedia,
  listMedia,
  updateMedia,
} = require("../utils/mediaStore");

after(async () => {
  await fs.promises.rm(storageDirectory, { recursive: true, force: true });
});

test("persists and manages media records in file storage", async () => {
  const created = await createMedia("images", {
    title: "Test image",
    description: "",
    filename: "test.jpg",
    path: path.join(storageDirectory, "test.jpg"),
    contentType: "image/jpeg",
  });

  assert.match(created._id, /^[0-9a-f-]{36}$/i);
  assert.equal((await findMedia("images", created._id)).title, "Test image");
  assert.deepEqual((await listMedia("images")).map((item) => item._id), [
    created._id,
  ]);
  assert.ok(fs.existsSync(path.join(storageDirectory, ".media-library.json")));

  const concurrentItems = await Promise.all(
    Array.from({ length: 3 }, (_, index) =>
      createMedia("audio", {
        title: `Audio ${index}`,
        description: "",
        filename: `audio-${index}.mp3`,
        path: path.join(storageDirectory, `audio-${index}.mp3`),
        mimetype: "audio/mpeg",
      }),
    ),
  );
  assert.equal((await listMedia("audio")).length, 3);
  assert.equal(new Set(concurrentItems.map((item) => item._id)).size, 3);

  const updated = await updateMedia("images", created._id, {
    title: "Renamed image",
  });
  assert.equal(updated.title, "Renamed image");
  assert.ok(updated.updatedAt >= created.updatedAt);

  const deleted = await deleteMedia("images", created._id);
  assert.equal(deleted.title, "Renamed image");
  assert.equal(await findMedia("images", created._id), null);
});
