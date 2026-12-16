const { readCurrentProject, saveCurrentProject } = require("../utils/projectStore");

const allowedClipTypes = new Set(["image", "video"]);
const allowedTransitions = new Set([
  "cut",
  "fade",
  "dissolve",
  "wipeleft",
  "slideleft",
]);
const cropEdges = ["top", "right", "bottom", "left"];

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isIdentifier = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

const normalizeProject = (body) => {
  if (
    !isRecord(body) ||
    !Array.isArray(body.timeline) ||
    body.timeline.length > 50 ||
    !Array.isArray(body.captions) ||
    body.captions.length > 200 ||
    !isRecord(body.transitions) ||
    !isRecord(body.cropByClip) ||
    typeof body.activeClipId !== "string" ||
    (typeof body.soundtrackId !== "string" && body.soundtrackId !== null) ||
    !Number.isFinite(body.soundtrackOffset) ||
    body.soundtrackOffset < 0
  ) {
    return null;
  }

  const clipIds = new Set();
  const clipsById = new Map();
  const timeline = [];
  for (const clip of body.timeline) {
    if (
      !isRecord(clip) ||
      !allowedClipTypes.has(clip.type) ||
      !isIdentifier(clip.assetId) ||
      clip.id !== `${clip.type}:${clip.assetId}` ||
      clipIds.has(clip.id) ||
      !Number.isFinite(clip.duration) ||
      clip.duration < 1 ||
      clip.duration > 60
    ) {
      return null;
    }

    clipIds.add(clip.id);
    clipsById.set(clip.id, clip);
    timeline.push({
      id: clip.id,
      type: clip.type,
      assetId: clip.assetId,
      duration: clip.duration,
    });
  }

  if (body.activeClipId && !clipIds.has(body.activeClipId)) return null;
  if (body.soundtrackId && !isIdentifier(body.soundtrackId)) return null;

  const adjacentTransitionKeys = new Set(
    timeline.slice(0, -1).map((clip, index) =>
      `${clip.id}::${timeline[index + 1].id}`,
    ),
  );
  const transitions = {};
  for (const [key, type] of Object.entries(body.transitions)) {
    if (!adjacentTransitionKeys.has(key) || !allowedTransitions.has(type)) {
      return null;
    }
    transitions[key] = type;
  }

  const captions = [];
  for (const caption of body.captions) {
    const clip = isRecord(caption) ? clipsById.get(caption.clipId) : null;
    if (
      !clip ||
      typeof caption.id !== "string" ||
      caption.id.length > 256 ||
      typeof caption.text !== "string" ||
      !caption.text.trim() ||
      caption.text.length > 240 ||
      !Number.isFinite(caption.start) ||
      !Number.isFinite(caption.end) ||
      caption.start < 0 ||
      caption.end <= caption.start ||
      caption.end > clip.duration
    ) {
      return null;
    }
    captions.push({
      id: caption.id,
      clipId: caption.clipId,
      text: caption.text,
      start: caption.start,
      end: caption.end,
    });
  }

  const cropByClip = {};
  for (const [clipId, crop] of Object.entries(body.cropByClip)) {
    if (!clipIds.has(clipId) || !isRecord(crop)) return null;
    const normalizedCrop = {};
    for (const edge of cropEdges) {
      const value = crop[edge] ?? 0;
      if (!Number.isFinite(value) || value < 0 || value > 80) return null;
      normalizedCrop[edge] = value;
    }
    if (
      normalizedCrop.top + normalizedCrop.bottom > 80 ||
      normalizedCrop.left + normalizedCrop.right > 80
    ) {
      return null;
    }
    cropByClip[clipId] = normalizedCrop;
  }

  return {
    version: 1,
    timeline,
    transitions,
    activeClipId: body.activeClipId,
    soundtrackId: body.soundtrackId || "",
    soundtrackOffset: body.soundtrackOffset,
    cropByClip,
    captions,
  };
};

const getCurrentProject = async (req, res) => {
  try {
    const project = await readCurrentProject();
    if (project === null) return res.json({ project: null });
    const normalizedProject = normalizeProject(project);
    if (!normalizedProject) {
      throw new Error("The saved project data is invalid.");
    }
    return res.json({ project: normalizedProject });
  } catch (error) {
    console.error("Could not read the saved project:", error);
    return res.status(500).json({ error: "Could not read the saved project." });
  }
};

const putCurrentProject = async (req, res) => {
  const project = normalizeProject(req.body);
  if (!project) {
    return res.status(400).json({ error: "The project data is invalid." });
  }

  try {
    await saveCurrentProject(project);
    return res.json({ saved: true });
  } catch (error) {
    console.error("Could not save the project:", error);
    return res.status(500).json({ error: "Could not save the project." });
  }
};

module.exports = { getCurrentProject, putCurrentProject };
