const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const uploadsDirectory = require("./uploadsDirectory");

const storePath = path.join(uploadsDirectory, ".media-library.json");
const collections = new Set(["images", "videos", "audio"]);
let pendingWrite = Promise.resolve();

const emptyStore = () => ({ images: [], videos: [], audio: [] });

const assertCollection = (collection) => {
  if (!collections.has(collection)) {
    throw new Error(`Unknown media collection: ${collection}`);
  }
};

const readStore = async () => {
  let contents;
  try {
    contents = await fs.promises.readFile(storePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return emptyStore();
    throw error;
  }

  const store = JSON.parse(contents);
  if (
    !store ||
    !Array.isArray(store.images) ||
    !Array.isArray(store.videos) ||
    !Array.isArray(store.audio)
  ) {
    throw new Error("The media library file has an invalid format.");
  }
  return store;
};

const writeStore = async (store) => {
  const temporaryPath = `${storePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.promises.writeFile(
      temporaryPath,
      `${JSON.stringify(store, null, 2)}\n`,
      { encoding: "utf8", flag: "wx" },
    );
    await fs.promises.rename(temporaryPath, storePath);
  } catch (error) {
    await fs.promises.rm(temporaryPath, { force: true }).catch((cleanupError) => {
      console.error("Could not clean up temporary media library file:", cleanupError);
    });
    throw error;
  }
};

const mutateStore = (collection, mutation) => {
  assertCollection(collection);
  const operation = pendingWrite.then(async () => {
    const store = await readStore();
    const result = mutation(store[collection]);
    if (result !== null) await writeStore(store);
    return result;
  });
  pendingWrite = operation.catch(() => {});
  return operation;
};

const waitForWrites = () => pendingWrite;

const listMedia = async (collection) => {
  assertCollection(collection);
  await waitForWrites();
  const store = await readStore();
  return store[collection].sort(
    (left, right) => new Date(right.createdAt) - new Date(left.createdAt),
  );
};

const findMedia = async (collection, id) => {
  assertCollection(collection);
  await waitForWrites();
  const store = await readStore();
  return store[collection].find((item) => item._id === id) || null;
};

const createMedia = (collection, fields) =>
  mutateStore(collection, (items) => {
    const now = new Date().toISOString();
    const item = {
      ...fields,
      _id: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    items.push(item);
    return item;
  });

const updateMedia = (collection, id, updates) =>
  mutateStore(collection, (items) => {
    const item = items.find((entry) => entry._id === id);
    if (!item) return null;
    Object.assign(item, updates, { updatedAt: new Date().toISOString() });
    return item;
  });

const deleteMedia = (collection, id) =>
  mutateStore(collection, (items) => {
    const index = items.findIndex((entry) => entry._id === id);
    if (index < 0) return null;
    return items.splice(index, 1)[0];
  });

module.exports = {
  createMedia,
  deleteMedia,
  findMedia,
  listMedia,
  updateMedia,
};
