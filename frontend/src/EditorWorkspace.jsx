import { useCallback, useEffect, useRef, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "";
const TRANSITION_DURATION = 0.15;
const TRANSITION_OPTIONS = [
  { value: "cut", label: "Cut" },
  { value: "fade", label: "Fade" },
  { value: "dissolve", label: "Dissolve" },
  { value: "wipeleft", label: "Wipe left" },
  { value: "slideleft", label: "Slide left" },
];

const getTransitionKey = (fromClipId, toClipId) =>
  `${fromClipId}::${toClipId}`;

const getMediaUrl = (type, asset) => {
  const folder = type === "video" ? "uploads/videos" : "uploads";
  return `${API_URL}/${folder}/${encodeURIComponent(asset.filename)}`;
};

const getVideoPreviewUrl = (asset, useNormalizedPreview) =>
  useNormalizedPreview && asset._id
    ? `${API_URL}/api/videos/${encodeURIComponent(asset._id)}/preview`
    : getMediaUrl("video", asset);

const getResponseErrorMessage = async (response, fallback) => {
  const responseBody = await response.text();
  let serverMessage = "";
  if (responseBody) {
    try {
      const result = JSON.parse(responseBody);
      if (result && typeof result === "object") {
        serverMessage =
          (typeof result.error === "string" && result.error) ||
          (typeof result.message === "string" && result.message) ||
          "";
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }

  return (
    serverMessage ||
    `${fallback} (${response.status}${response.statusText ? ` ${response.statusText}` : ""}).`
  );
};

function EditorWorkspace({
  images,
  videos,
  audios,
  savedProject,
  isProjectLoaded,
  onSaveProject,
  onLoadSavedMedia,
  isLoadingLibrary,
  onUpdateMedia,
  onDeleteMedia,
  onNewProject,
}) {
  const [timeline, setTimeline] = useState([]);
  const [transitions, setTransitions] = useState({});
  const [activeClipId, setActiveClipId] = useState("");
  const [soundtrackId, setSoundtrackId] = useState("");
  const [soundtrackOffset, setSoundtrackOffset] = useState(0);
  const [hasStartedSequence, setHasStartedSequence] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewTransition, setPreviewTransition] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const [normalizedVideoIds, setNormalizedVideoIds] = useState(() => new Set());
  const [clipAspectRatios, setClipAspectRatios] = useState({});
  const [exportError, setExportError] = useState("");
  const [exportMessage, setExportMessage] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [cropByClip, setCropByClip] = useState({});
  const [captions, setCaptions] = useState([]);
  const [captionError, setCaptionError] = useState(null);
  const [isProjectHydrated, setIsProjectHydrated] = useState(false);
  const [projectSaveStatus, setProjectSaveStatus] = useState("saved");
  const [projectSaveError, setProjectSaveError] = useState("");
  const [editingAssetKey, setEditingAssetKey] = useState("");
  const [editingAssetTitle, setEditingAssetTitle] = useState("");
  const [editingAssetDescription, setEditingAssetDescription] = useState("");
  const [assetActionKey, setAssetActionKey] = useState("");
  const [clipPlayback, setClipPlayback] = useState({ clipId: "", time: 0 });
  const [activeVideoSlot, setActiveVideoSlot] = useState(0);
  const videoPlayersRef = useRef([null, null]);
  const videoPlayerRefCallbacks = [
    useCallback((player) => {
      videoPlayersRef.current[0] = player;
    }, []),
    useCallback((player) => {
      videoPlayersRef.current[1] = player;
    }, []),
  ];
  const audioRef = useRef(null);
  const previewTransitionTimerRef = useRef(null);
  const manuallySizedClipsRef = useRef(new Set());
  const imageElapsedAtRef = useRef(0);
  const pendingSoundtrackSeekRef = useRef(null);
  const videoEndTimerRef = useRef(null);
  const projectHydratedRef = useRef(false);
  const projectSaveQueueRef = useRef(Promise.resolve());
  const projectSaveVersionRef = useRef(0);
  const pauseVideoPlayers = () => {
    videoPlayersRef.current.forEach((player) => player?.pause());
  };
  const defaultCrop = { top: 0, right: 0, bottom: 0, left: 0 };
  const projectAspectRatio =
    clipAspectRatios[timeline[0]?.id] || 16 / 9;
  const previewStageMaxHeight = Math.min(window.innerHeight * 0.7, 720);
  const previewStageStyle = {
    aspectRatio: projectAspectRatio,
    maxWidth: `${Math.min(
      window.innerWidth * 0.9,
      previewStageMaxHeight * projectAspectRatio,
    )}px`,
  };

  const updateClipAspectRatio = (clipId, width, height) => {
    if (width <= 0 || height <= 0) return;
    setClipAspectRatios((current) => ({
      ...current,
      [clipId]: width / height,
    }));
  };

  const assetGroups = [
    { type: "image", label: "Images", assets: images },
    { type: "video", label: "Videos", assets: videos },
    { type: "audio", label: "Audio", assets: audios },
  ];
  const activeClipIndex = timeline.findIndex(
    (clip) => clip.id === activeClipId,
  );
  const activeClip = timeline[activeClipIndex];
  const nextClip = timeline[activeClipIndex + 1];
  const activeTransitionType =
    activeClip && nextClip
      ? transitions[getTransitionKey(activeClip.id, nextClip.id)] || "cut"
      : "cut";
  const activeClipPlaybackDuration = activeClip
    ? activeClip.duration -
      (activeTransitionType === "cut" ? 0 : TRANSITION_DURATION)
    : 0;
  const activeVideoClip = activeClip?.type === "video" ? activeClip : null;
  const nextVideoClip = timeline
    .slice(activeClipIndex + 1)
    .find((clip) => clip.type === "video");
  const videoPlayerClips = [0, 1].map((slot) => {
    if (
      previewTransition?.fromSlot === slot &&
      previewTransition.fromClip.type === "video"
    ) {
      return previewTransition.fromClip;
    }
    return slot === activeVideoSlot ? activeVideoClip : nextVideoClip;
  });
  const soundtrack = audios.find((item) => item._id === soundtrackId);
  const activeCrop = activeClip
    ? cropByClip[activeClip.id] || defaultCrop
    : defaultCrop;
  const currentClipTime =
    clipPlayback.clipId === activeClipId ? clipPlayback.time : 0;
  const activeCaptions = captions.filter(
    (caption) =>
      caption.clipId === activeClipId &&
      currentClipTime >= caption.start &&
      currentClipTime < caption.end,
  ).sort((first, second) => first.start - second.start);
  const activeClipCaptions = captions
    .filter((caption) => caption.clipId === activeClipId)
    .sort((first, second) => first.start - second.start);
  const nextCaptionStart = activeClipCaptions.reduce(
    (latestEnd, caption) => Math.max(latestEnd, caption.end),
    0,
  );
  const transitionCrop = previewTransition?.fromClip.type === "image"
    ? cropByClip[previewTransition.fromClip.id] || defaultCrop
    : defaultCrop;

  useEffect(() => {
    if (
      !isProjectLoaded ||
      isLoadingLibrary ||
      projectHydratedRef.current
    ) {
      return;
    }

    const assetsById = new Map([
      ...images.map((asset) => [`image:${asset._id}`, asset]),
      ...videos.map((asset) => [`video:${asset._id}`, asset]),
    ]);
    const restoredTimeline = (savedProject?.timeline || []).flatMap((clip) => {
      const asset = assetsById.get(`${clip.type}:${clip.assetId}`);
      if (!asset) return [];
      return [{
        id: clip.id,
        type: clip.type,
        asset,
        duration: clip.duration,
      }];
    });
    const restoredClipIds = new Set(restoredTimeline.map((clip) => clip.id));
    const restoredActiveClipId = restoredClipIds.has(savedProject?.activeClipId)
      ? savedProject.activeClipId
      : restoredTimeline[0]?.id || "";
    const adjacentTransitionKeys = new Set(
      restoredTimeline.slice(0, -1).map((clip, index) =>
        getTransitionKey(clip.id, restoredTimeline[index + 1].id),
      ),
    );

    setTimeline(restoredTimeline);
    setTransitions(
      Object.fromEntries(
        Object.entries(savedProject?.transitions || {}).filter(([key]) =>
          adjacentTransitionKeys.has(key),
        ),
      ),
    );
    setActiveClipId(restoredActiveClipId);
    setSoundtrackId(
      audios.some((audio) => audio._id === savedProject?.soundtrackId)
        ? savedProject.soundtrackId
        : "",
    );
    setSoundtrackOffset(savedProject?.soundtrackOffset || 0);
    setCropByClip(
      Object.fromEntries(
        Object.entries(savedProject?.cropByClip || {}).filter(([clipId]) =>
          restoredClipIds.has(clipId),
        ),
      ),
    );
    setCaptions(
      (savedProject?.captions || []).filter((caption) =>
        restoredClipIds.has(caption.clipId),
      ),
    );
    setClipPlayback({ clipId: restoredActiveClipId, time: 0 });
    setActiveVideoSlot(0);
    setClipAspectRatios({});
    setHasStartedSequence(false);
    setProjectSaveStatus("saved");
    setProjectSaveError("");
    setIsProjectHydrated(true);
    projectHydratedRef.current = true;
  }, [
    audios,
    images,
    isLoadingLibrary,
    isProjectLoaded,
    savedProject,
    videos,
  ]);

  useEffect(() => {
    if (!projectHydratedRef.current || !isProjectLoaded) return undefined;

    const clipIds = new Set(timeline.map((clip) => clip.id));
    const adjacentTransitionKeys = new Set(
      timeline.slice(0, -1).map((clip, index) =>
        getTransitionKey(clip.id, timeline[index + 1].id),
      ),
    );
    const project = {
      version: 1,
      timeline: timeline.map((clip) => ({
        id: clip.id,
        type: clip.type,
        assetId: clip.asset._id,
        duration: clip.duration,
      })),
      transitions: Object.fromEntries(
        Object.entries(transitions).filter(([key]) =>
          adjacentTransitionKeys.has(key),
        ),
      ),
      activeClipId: clipIds.has(activeClipId) ? activeClipId : "",
      soundtrackId: audios.some((audio) => audio._id === soundtrackId)
        ? soundtrackId
        : "",
      soundtrackOffset,
      cropByClip: Object.fromEntries(
        Object.entries(cropByClip).filter(([clipId]) => clipIds.has(clipId)),
      ),
      captions: captions.filter((caption) => clipIds.has(caption.clipId)),
    };
    const saveVersion = ++projectSaveVersionRef.current;
    let cancelled = false;
    setProjectSaveStatus("pending");
    setProjectSaveError("");
    const saveTimer = window.setTimeout(() => {
      setProjectSaveStatus("saving");
      const saveOperation = projectSaveQueueRef.current
        .catch(() => {})
        .then(() => onSaveProject(project));
      projectSaveQueueRef.current = saveOperation;
      saveOperation
        .then(() => {
          if (!cancelled && saveVersion === projectSaveVersionRef.current) {
            setProjectSaveStatus("saved");
          }
        })
        .catch((error) => {
          console.error("Could not autosave project:", error);
          if (!cancelled && saveVersion === projectSaveVersionRef.current) {
            setProjectSaveStatus("error");
            setProjectSaveError(
              error?.response?.data?.error ||
                (error instanceof Error
                  ? error.message
                  : "Could not save the project."),
            );
          }
        });
    }, 500);

    return () => {
      cancelled = true;
      window.clearTimeout(saveTimer);
    };
  }, [
    activeClipId,
    audios,
    captions,
    cropByClip,
    isProjectLoaded,
    onSaveProject,
    soundtrackId,
    soundtrackOffset,
    timeline,
    transitions,
  ]);

  const getClipStartTime = useCallback(
    (index, clips = timeline) =>
      clips
        .slice(0, index)
        .reduce((elapsed, clip, clipIndex) => {
          const nextClip = clips[clipIndex + 1];
          const transitionType =
            nextClip &&
            transitions[getTransitionKey(clip.id, nextClip.id)];
          return (
            elapsed +
            clip.duration -
            (transitionType && transitionType !== "cut"
              ? TRANSITION_DURATION
              : 0)
          );
        }, 0),
    [timeline, transitions],
  );

  const seekSoundtrackTo = useCallback((time) => {
    const player = audioRef.current;
    if (!player || !Number.isFinite(player.duration) || player.duration <= 0) {
      pendingSoundtrackSeekRef.current = time;
      return;
    }

    player.currentTime = time % player.duration;
    pendingSoundtrackSeekRef.current = null;
  }, []);

  const advancePreview = useCallback(() => {
    imageElapsedAtRef.current = 0;
    if (activeClipIndex >= timeline.length - 1) {
      setIsPlaying(false);
      return;
    }

    const nextClipIndex = activeClipIndex + 1;
    const nextClip = timeline[nextClipIndex];
    const nextClipId = nextClip.id;
    const outgoingVideoPlayer = videoPlayersRef.current[activeVideoSlot];
    const transitionType =
      transitions[getTransitionKey(activeClip.id, nextClip.id)] || "cut";
    if (previewTransitionTimerRef.current !== null) {
      window.clearTimeout(previewTransitionTimerRef.current);
      previewTransitionTimerRef.current = null;
      videoPlayersRef.current[1 - activeVideoSlot]?.pause();
    }
    if (transitionType !== "cut") {
      setPreviewTransition({
        type: transitionType,
        fromClip: activeClip,
        fromSlot: activeVideoSlot,
      });
      previewTransitionTimerRef.current = window.setTimeout(() => {
        if (activeClip.type === "video") outgoingVideoPlayer?.pause();
        setPreviewTransition(null);
        previewTransitionTimerRef.current = null;
      }, TRANSITION_DURATION * 1000);
    } else {
      setPreviewTransition(null);
    }
    if (nextClip.type === "video") {
      const nextVideoSlot = 1 - activeVideoSlot;
      const nextVideoPlayer = videoPlayersRef.current[nextVideoSlot];
      setActiveVideoSlot(nextVideoSlot);
      if (isPlaying) {
        nextVideoPlayer?.play().catch((error) => {
          if (error?.name === "AbortError") return;
          setPreviewError("Your browser could not play this video.");
          setIsPlaying(false);
        });
      }
    }
    setClipPlayback({ clipId: nextClipId, time: 0 });
    setActiveClipId(nextClipId);
  }, [
    activeClip,
    activeClipIndex,
    activeVideoSlot,
    isPlaying,
    timeline,
    transitions,
  ]);

  useEffect(() => {
    if (!isPlaying || activeClip?.type !== "image") return undefined;

    const timer = window.setTimeout(
      advancePreview,
      activeClipPlaybackDuration * 1000,
    );
    const startedAt = Date.now() - imageElapsedAtRef.current * 1000;
    const progressTimer = window.setInterval(() => {
      const time = Math.min(
        activeClipPlaybackDuration,
        (Date.now() - startedAt) / 1000,
      );
      imageElapsedAtRef.current = time;
      setClipPlayback({
        clipId: activeClip.id,
        time,
      });
    }, 100);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(progressTimer);
    };
  }, [
    activeClip,
    activeClipPlaybackDuration,
    advancePreview,
    isPlaying,
  ]);

  useEffect(
    () => () => {
      if (videoEndTimerRef.current !== null) {
        window.clearInterval(videoEndTimerRef.current);
        videoEndTimerRef.current = null;
      }
    },
    [activeClip?.duration, activeClipId, activeClipPlaybackDuration, isPlaying],
  );

  useEffect(
    () => () => {
      if (previewTransitionTimerRef.current !== null) {
        window.clearTimeout(previewTransitionTimerRef.current);
        previewTransitionTimerRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    const player = videoPlayersRef.current[activeVideoSlot];
    if (!player) return;

    if (!isPlaying || activeClip?.type !== "video") {
      player.pause();
      return;
    }

    player.play().catch((error) => {
      if (error?.name === "AbortError") return;
      setPreviewError("Your browser could not play this video.");
      setIsPlaying(false);
    });
  }, [activeClip?.type, activeClipId, activeVideoSlot, isPlaying]);

  useEffect(() => {
    const player = audioRef.current;
    if (!player) return;

    if (!isPlaying) {
      player.pause();
      return;
    }

    player.play().catch(() => {
      setPreviewError("Your browser could not play the selected soundtrack.");
      setIsPlaying(false);
    });
  }, [isPlaying, soundtrackId]);

  const addClip = (type, asset) => {
    const id = `${type}:${asset._id}`;
    if (timeline.some((clip) => clip.id === id)) return;

    const clip = {
      id,
      type,
      asset,
      duration: 5,
    };

    setTimeline((current) => [...current, clip]);
    if (timeline.length === 0) {
      imageElapsedAtRef.current = 0;
      setClipPlayback({ clipId: id, time: 0 });
      setActiveClipId(id);
    }

    if (type === "video") {
      const probe = document.createElement("video");
      let normalizedProbeRequested = false;
      const finishProbe = () => {
        probe.onloadedmetadata = null;
        probe.onerror = null;
        probe.removeAttribute("src");
        probe.load();
      };

      probe.preload = "metadata";
      probe.onloadedmetadata = () => {
        const sourceDuration = probe.duration;
        updateClipAspectRatio(id, probe.videoWidth, probe.videoHeight);
        finishProbe();
        if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) {
          setPreviewError("Could not read video duration. Set Clip length manually.");
          return;
        }

        if (manuallySizedClipsRef.current.has(id)) return;
        const duration = Math.min(
          60,
          Math.max(1, Math.round(sourceDuration * 10) / 10),
        );
        setTimeline((current) =>
          current.map((clip) =>
            clip.id === id ? { ...clip, duration } : clip,
          ),
        );
      };
      probe.onerror = () => {
        const unsupported = probe.error?.code === 4;
        if (unsupported && asset._id && !normalizedProbeRequested) {
          normalizedProbeRequested = true;
          setNormalizedVideoIds((current) =>
            current.has(asset._id) ? current : new Set(current).add(asset._id),
          );
          probe.src = getVideoPreviewUrl(asset, true);
          probe.load();
          return;
        }
        finishProbe();
        setPreviewError("Could not read video duration. Set Clip length manually.");
      };
      probe.src = getVideoPreviewUrl(
        asset,
        normalizedVideoIds.has(asset._id),
      );
      probe.load();
    }
  };

  const moveClip = (index, offset) => {
    const destination = index + offset;
    if (destination < 0 || destination >= timeline.length) return;

    const reordered = [...timeline];
    [reordered[index], reordered[destination]] = [
      reordered[destination],
      reordered[index],
    ];
    setIsPlaying(false);
    clearPreviewTransition();
    pauseVideoPlayers();
    setTimeline(reordered);
    if (hasStartedSequence) {
      const activeIndexAfterMove = reordered.findIndex(
        (clip) => clip.id === activeClipId,
      );
      seekSoundtrackTo(
        soundtrackOffset +
          getClipStartTime(activeIndexAfterMove, reordered) +
          currentClipTime,
      );
    }
  };

  const removeClip = (index) => {
    const remaining = timeline.filter((_, clipIndex) => clipIndex !== index);
    const removedClipId = timeline[index].id;
    manuallySizedClipsRef.current.delete(removedClipId);
    setIsPlaying(false);
    clearPreviewTransition();
    pauseVideoPlayers();
    setTimeline(remaining);
    setClipAspectRatios((current) => {
      const next = { ...current };
      delete next[removedClipId];
      return next;
    });
    setTransitions((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([key]) =>
            !key.startsWith(`${removedClipId}::`) &&
            !key.endsWith(`::${removedClipId}`),
        ),
      ),
    );
    setCropByClip((current) => {
      const next = { ...current };
      delete next[removedClipId];
      return next;
    });
    setCaptions((current) =>
      current.filter((caption) => caption.clipId !== removedClipId),
    );

    if (removedClipId === activeClipId) {
      imageElapsedAtRef.current = 0;
      const nextClipId = remaining[Math.min(index, remaining.length - 1)]?.id || "";
      setClipPlayback({ clipId: nextClipId, time: 0 });
      setActiveClipId(nextClipId);
      if (hasStartedSequence) {
        const nextIndex = remaining.findIndex((clip) => clip.id === nextClipId);
        seekSoundtrackTo(
          soundtrackOffset +
            (nextIndex < 0 ? 0 : getClipStartTime(nextIndex, remaining)),
        );
      }
    } else if (hasStartedSequence) {
      const activeIndexAfterRemoval = remaining.findIndex(
        (clip) => clip.id === activeClipId,
      );
      seekSoundtrackTo(
        soundtrackOffset +
          getClipStartTime(activeIndexAfterRemoval, remaining) +
          currentClipTime,
      );
    }
  };

  const clearPreviewTransition = () => {
    if (previewTransitionTimerRef.current !== null) {
      window.clearTimeout(previewTransitionTimerRef.current);
      previewTransitionTimerRef.current = null;
    }
    setPreviewTransition(null);
  };

  const pausePreview = () => {
    setIsPlaying(false);
    clearPreviewTransition();
    pauseVideoPlayers();
  };

  const resetEditor = () => {
    pausePreview();
    imageElapsedAtRef.current = 0;
    setTimeline([]);
    setTransitions({});
    manuallySizedClipsRef.current.clear();
    setActiveClipId("");
    setActiveVideoSlot(0);
    setClipPlayback({ clipId: "", time: 0 });
    setSoundtrackId("");
    setSoundtrackOffset(0);
    setHasStartedSequence(false);
    pendingSoundtrackSeekRef.current = null;
    setCropByClip({});
    setClipAspectRatios({});
    setCaptions([]);
    setPreviewError("");
    setExportError("");
    setExportMessage("");
    setCaptionError(null);
    onNewProject();
  };

  const updateCrop = (edge, value) => {
    setCropByClip((current) => ({
      ...current,
      [activeClip.id]: {
        ...(current[activeClip.id] || defaultCrop),
        [edge]: Number(value),
      },
    }));
  };

  const addCaption = (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const text = String(formData.get("text") || "").trim();
    const start = Number(formData.get("start"));
    const end = Number(formData.get("end"));
    if (
      !activeClip ||
      !text ||
      start < 0 ||
      end <= start ||
      end > activeClip.duration
    ) {
      setCaptionError({
        clipId: activeClip?.id,
        message:
          "Enter caption text and set an end time after the start, within the clip duration.",
      });
      return;
    }

    setCaptionError(null);
    setCaptions((current) => [
      ...current,
      {
        id: `${activeClip.id}:caption:${Date.now()}:${current.length}`,
        clipId: activeClip.id,
        text,
        start,
        end,
      },
    ]);
    form.reset();
    form.elements.namedItem("start").value = String(end);
    form.elements.namedItem("end").value = String(
      Math.min(activeClip.duration, end + 3),
    );
  };

  const updateCaptionTime = (captionId, edge, value) => {
    const clip = timeline.find(
      (item) => item.id === activeClipId,
    );
    const time = Number(value);
    if (!clip || !Number.isFinite(time)) return;

    setCaptions((current) =>
      current.map((caption) => {
        if (caption.id !== captionId) return caption;
        if (edge === "start") {
          return {
            ...caption,
            start: Math.min(Math.max(0, time), Math.max(0, caption.end - 0.1)),
          };
        }
        return {
          ...caption,
          end: Math.min(clip.duration, Math.max(caption.start + 0.1, time)),
        };
      }),
    );
  };

  const handleExport = async () => {
    pausePreview();
    setIsExporting(true);
    setExportError("");
    setExportMessage("");

    const playerPosition = Number.isFinite(audioRef.current?.currentTime)
      ? audioRef.current.currentTime
      : 0;
    const exportSoundtrackOffset = hasStartedSequence
      ? soundtrackOffset
      : Math.max(
          0,
          playerPosition - getClipStartTime(activeClipIndex) - currentClipTime,
        );
    const exportData = {
      clips: timeline.map((clip) => ({
        id: clip.id,
        type: clip.type,
        filename: clip.asset.filename,
        duration: clip.duration,
      })),
      transitions: timeline.slice(0, -1).map((clip, index) => {
        const nextClip = timeline[index + 1];
        return {
          fromClipId: clip.id,
          toClipId: nextClip.id,
          type:
            transitions[getTransitionKey(clip.id, nextClip.id)] || "cut",
        };
      }),
      soundtrack: soundtrack?.filename || null,
      soundtrackOffset: exportSoundtrackOffset,
      captions,
    };

    try {
      const response = await fetch(`${API_URL}/api/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(exportData),
      });

      if (!response.ok) {
        throw new Error(await getResponseErrorMessage(response, "Video export failed"));
      }

      const { jobId } = await response.json();
      if (typeof jobId !== "string" || !jobId) {
        throw new Error("The server did not return an export job ID.");
      }

      let exportStatus;
      while (true) {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        const statusResponse = await fetch(
          `${API_URL}/api/export/jobs/${encodeURIComponent(jobId)}`,
        );
        if (!statusResponse.ok) {
          throw new Error(
            await getResponseErrorMessage(statusResponse, "Could not check export status"),
          );
        }

        exportStatus = await statusResponse.json();
        if (exportStatus.status === "failed") {
          const errorMessage = exportStatus.error || "Video export failed.";
          const details =
            typeof exportStatus.details === "string" && exportStatus.details
              ? ` Details: ${exportStatus.details}`
              : "";
          throw new Error(`${errorMessage}${details}`);
        }
        if (exportStatus.status === "completed") break;
        if (!["queued", "processing"].includes(exportStatus.status)) {
          throw new Error("The server returned an unknown export status.");
        }
      }

      const downloadResponse = await fetch(
        `${API_URL}/api/export/jobs/${encodeURIComponent(jobId)}/download`,
      );
      if (!downloadResponse.ok) {
        throw new Error(
          await getResponseErrorMessage(downloadResponse, "Could not download export"),
        );
      }

      const videoBlob = await downloadResponse.blob();
      if (videoBlob.size === 0) {
        throw new Error("The export completed but produced an empty video.");
      }
      const downloadUrl = URL.createObjectURL(videoBlob);
      const downloadLink = document.createElement("a");
      downloadLink.href = downloadUrl;
      downloadLink.download = "media-studio-video.mp4";
      downloadLink.click();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setExportMessage("Your video was exported.");
    } catch (error) {
      console.error("Video export failed:", error);
      setExportError(
        error instanceof Error ? error.message : "Video export failed.",
      );
    } finally {
      setIsExporting(false);
    }
  };

  const startPreview = () => {
    if (timeline.length === 0) return;
    let activeIndex = activeClipIndex;
    if (activeClipIndex === timeline.length - 1) {
      imageElapsedAtRef.current = 0;
      setClipPlayback({ clipId: timeline[0].id, time: 0 });
      setActiveClipId(timeline[0].id);
      activeIndex = 0;
    } else if (activeClip?.type === "image") {
      imageElapsedAtRef.current = currentClipTime;
    }

    if (!hasStartedSequence) {
      const playerPosition = Number.isFinite(audioRef.current?.currentTime)
        ? audioRef.current.currentTime
        : 0;
      const startOffset = Math.max(
        0,
        playerPosition -
          getClipStartTime(activeIndex) -
          (activeIndex === activeClipIndex ? currentClipTime : 0),
      );
      setSoundtrackOffset(startOffset);
      setHasStartedSequence(true);
      seekSoundtrackTo(
        startOffset +
          getClipStartTime(activeIndex) +
          (activeIndex === activeClipIndex ? currentClipTime : 0),
      );
    } else {
      seekSoundtrackTo(
        soundtrackOffset +
          getClipStartTime(activeIndex) +
          (activeIndex === activeClipIndex ? currentClipTime : 0),
      );
    }

    setPreviewError("");
    setIsPlaying(true);
  };

  const selectClip = (clip) => {
    setIsPlaying(false);
    clearPreviewTransition();
    imageElapsedAtRef.current = 0;
    setClipPlayback({ clipId: clip.id, time: 0 });
    pauseVideoPlayers();
    const currentVideoPlayer = videoPlayersRef.current[activeVideoSlot];
    if (currentVideoPlayer) currentVideoPlayer.currentTime = 0;
    setPreviewError("");
    if (clip.type === "video" && nextVideoClip?.id === clip.id) {
      setActiveVideoSlot((slot) => 1 - slot);
    }
    setActiveClipId(clip.id);
    if (hasStartedSequence) {
      const clipIndex = timeline.findIndex((item) => item.id === clip.id);
      seekSoundtrackTo(
        soundtrackOffset + getClipStartTime(clipIndex),
      );
    }
  };

  const saveMediaDetails = async (type, asset) => {
    const assetKey = `${type}:${asset._id}`;
    setAssetActionKey(assetKey);
    try {
      const updatedAsset = await onUpdateMedia(type, asset._id, {
        title: editingAssetTitle.trim(),
        description: editingAssetDescription.trim(),
      });
      if (!updatedAsset) return;

      setTimeline((current) =>
        current.map((clip) =>
          clip.id === assetKey ? { ...clip, asset: updatedAsset } : clip,
        ),
      );
      setEditingAssetKey("");
    } finally {
      setAssetActionKey("");
    }
  };

  const deleteLibraryAsset = async (type, asset) => {
    if (!window.confirm(`Delete "${asset.title}" from the media library?`)) {
      return;
    }

    const assetKey = `${type}:${asset._id}`;
    pausePreview();
    setAssetActionKey(assetKey);
    try {
      const result = await onDeleteMedia(type, asset._id);
      if (!result) return;

      const clipIndex = timeline.findIndex((clip) => clip.id === assetKey);
      if (clipIndex >= 0) removeClip(clipIndex);

      if (type === "audio" && soundtrackId === asset._id) {
        setSoundtrackId("");
        setSoundtrackOffset(0);
        setHasStartedSequence(false);
        pendingSoundtrackSeekRef.current = null;
      }
      setEditingAssetKey("");
    } finally {
      setAssetActionKey("");
    }
  };

  return (
    <main className="workspace">
      <header className="workspace-heading">
        <div>
          <p className="eyebrow">YOUR PROJECT</p>
          <h2>Editor workspace</h2>
          <p className="muted">
            Arrange your media, add timed text overlays, and export an MP4.
            Starting a new project keeps your media library.
          </p>
        </div>
        <div className="workspace-heading-actions">
          <button
            className="primary-button"
            type="button"
            onClick={handleExport}
            disabled={timeline.length === 0 || isExporting}
          >
            {isExporting ? "Exporting video..." : "Export MP4"}
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={resetEditor}
            disabled={
              timeline.length === 0 &&
              !soundtrackId &&
              captions.length === 0 &&
              images.length + videos.length + audios.length === 0
            }
          >
            New project
          </button>
          <span className="draft-badge">MP4 · 720p</span>
        </div>
      </header>

      <div className="workspace-grid">
        <aside className="panel asset-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">PROJECT ASSETS</p>
              <h3>Media library</h3>
            </div>
            <div className="asset-panel-actions">
              <span className="asset-count">
                {images.length + videos.length + audios.length}
              </span>
              <button
                className="small-button"
                type="button"
                onClick={onLoadSavedMedia}
                disabled={isLoadingLibrary}
              >
                {isLoadingLibrary ? "Loading..." : "Load saved media"}
              </button>
            </div>
          </div>

          {assetGroups.map((group) => (
            <section className="asset-group" key={group.type}>
              <h4>{group.label}</h4>
              {group.assets.length === 0 ? (
                <p className="empty-note">
                  No {group.label.toLowerCase()} in this project. Upload new files or load saved media.
                </p>
              ) : (
                <ul className="asset-list">
                  {group.assets.map((asset) => {
                    const clipId = `${group.type}:${asset._id}`;
                    const alreadyAdded = timeline.some(
                      (clip) => clip.id === clipId,
                    );
                    const isEditingAsset = editingAssetKey === clipId;
                    const isAssetBusy = assetActionKey === clipId;

                    return (
                      <li className="asset-item" key={asset._id}>
                        <div className="asset-type" aria-hidden="true">
                          {group.type === "image"
                            ? "IMG"
                            : group.type === "video"
                              ? "VID"
                              : "AUD"}
                        </div>
                        <div className="asset-content">
                          {isEditingAsset ? (
                            <form
                              className="asset-edit-form"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void saveMediaDetails(group.type, asset);
                              }}
                            >
                              <label>
                                Title
                                <input
                                  autoFocus
                                  required
                                  value={editingAssetTitle}
                                  onChange={(event) =>
                                    setEditingAssetTitle(event.target.value)
                                  }
                                />
                              </label>
                              <label>
                                Description
                                <textarea
                                  value={editingAssetDescription}
                                  onChange={(event) =>
                                    setEditingAssetDescription(
                                      event.target.value,
                                    )
                                  }
                                />
                              </label>
                              <div className="asset-edit-actions">
                                <button
                                  className="small-button selected"
                                  type="submit"
                                  disabled={assetActionKey !== ""}
                                >
                                  {isAssetBusy ? "Saving..." : "Save"}
                                </button>
                                <button
                                  className="small-button"
                                  type="button"
                                  disabled={assetActionKey !== ""}
                                  onClick={() => setEditingAssetKey("")}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          ) : (
                            <>
                              <div className="asset-main-row">
                                <div className="asset-info">
                                  <span className="asset-title">
                                    {asset.title}
                                  </span>
                                  <span className="asset-description">
                                    {asset.description ||
                                      group.label.slice(0, -1)}
                                  </span>
                                </div>
                                {group.type === "audio" ? (
                                  <button
                                    className={
                                      soundtrackId === asset._id
                                        ? "small-button selected"
                                        : "small-button"
                                    }
                                    type="button"
                                    disabled={assetActionKey !== ""}
                                    onClick={() => {
                                      pausePreview();
                                      setHasStartedSequence(false);
                                      setSoundtrackOffset(0);
                                      pendingSoundtrackSeekRef.current = null;
                                      setSoundtrackId(
                                        soundtrackId === asset._id
                                          ? ""
                                          : asset._id,
                                      );
                                    }}
                                    aria-label={`${
                                      soundtrackId === asset._id
                                        ? "Remove"
                                        : "Use"
                                    } ${asset.title} as soundtrack`}
                                  >
                                    {soundtrackId === asset._id
                                      ? "Selected"
                                      : "Use"}
                                  </button>
                                ) : (
                                  <button
                                    className="small-button"
                                    type="button"
                                    onClick={() =>
                                      addClip(group.type, asset)
                                    }
                                    disabled={
                                      alreadyAdded || assetActionKey !== ""
                                    }
                                    aria-label={`Add ${asset.title} to storyboard`}
                                  >
                                    {alreadyAdded ? "Added" : "Add"}
                                  </button>
                                )}
                              </div>
                              <div className="asset-management-actions">
                                <button
                                  className="small-button"
                                  type="button"
                                  disabled={assetActionKey !== ""}
                                  onClick={() => {
                                    setEditingAssetKey(clipId);
                                    setEditingAssetTitle(asset.title);
                                    setEditingAssetDescription(
                                      asset.description || "",
                                    );
                                  }}
                                  aria-label={`Edit ${asset.title}`}
                                >
                                  Edit
                                </button>
                                <button
                                  className="small-button danger-button"
                                  type="button"
                                  disabled={assetActionKey !== ""}
                                  onClick={() =>
                                    void deleteLibraryAsset(group.type, asset)
                                  }
                                  aria-label={`Delete ${asset.title}`}
                                >
                                  {isAssetBusy ? "Deleting..." : "Delete"}
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}
        </aside>

        <section className="panel preview-panel" aria-label="Sequence preview">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">PREVIEW</p>
              <h3>{activeClip ? activeClip.asset.title : "Your sequence"}</h3>
            </div>
            <span className="preview-position">
              {activeClip ? `${activeClipIndex + 1} / ${timeline.length}` : "—"}
            </span>
          </div>

          <div className="preview-stage" style={previewStageStyle}>
            {activeClip?.type === "image" ? (
              <div className="image-crop-viewport">
                <img
                  className="preview-media"
                  src={getMediaUrl("image", activeClip.asset)}
                  alt={activeClip.asset.title}
                  onLoad={(event) =>
                    updateClipAspectRatio(
                      activeClip.id,
                      event.currentTarget.naturalWidth,
                      event.currentTarget.naturalHeight,
                    )
                  }
                  style={{
                    clipPath: `inset(${activeCrop.top}% ${activeCrop.right}% ${activeCrop.bottom}% ${activeCrop.left}%)`,
                  }}
                  onError={() =>
                    setPreviewError("Could not load the selected image.")
                  }
                />
              </div>
            ) : !activeClip ? (
              <div className="preview-empty">
                <span className="preview-icon">▶</span>
                <strong>Your preview will appear here</strong>
                <span>Add images or videos from the media library.</span>
              </div>
            ) : null}
            {videoPlayerClips.map((clip, slot) => {
              const isActivePlayer =
                activeClip?.type === "video" && slot === activeVideoSlot;
              const isOutgoingPlayer =
                previewTransition?.fromSlot === slot &&
                previewTransition.fromClip.type === "video";
              return (
                <video
                  key={slot}
                  ref={videoPlayerRefCallbacks[slot]}
                  className={
                    isActivePlayer
                      ? "preview-media"
                      : isOutgoingPlayer
                        ? `media-transition-outgoing transition-outgoing-${previewTransition.type}`
                        : "media-preloader"
                  }
                  src={
                    clip
                      ? getVideoPreviewUrl(
                          clip.asset,
                          normalizedVideoIds.has(clip.asset._id),
                        )
                      : undefined
                  }
                  preload="auto"
                  controls={isActivePlayer}
                  muted={!isActivePlayer}
                  playsInline
                  aria-hidden={!isActivePlayer}
                  tabIndex={isActivePlayer ? 0 : -1}
                  onLoadedMetadata={(event) => {
                    if (!clip) return;
                    updateClipAspectRatio(
                      clip.id,
                      event.currentTarget.videoWidth,
                      event.currentTarget.videoHeight,
                    );
                  }}
                  onEnded={(event) => {
                    if (!isActivePlayer || !activeClip) return;
                    const endedAt = event.currentTarget.currentTime;
                    if (isPlaying && endedAt < activeClipPlaybackDuration) {
                      setClipPlayback({ clipId: activeClip.id, time: endedAt });
                      const startedAt = Date.now() - endedAt * 1000;
                      videoEndTimerRef.current = window.setInterval(() => {
                        const time = Math.min(
                          activeClipPlaybackDuration,
                          (Date.now() - startedAt) / 1000,
                        );
                        setClipPlayback({ clipId: activeClip.id, time });
                        if (time >= activeClipPlaybackDuration) {
                          window.clearInterval(videoEndTimerRef.current);
                          videoEndTimerRef.current = null;
                          advancePreview();
                        }
                      }, 100);
                      return;
                    }
                    advancePreview();
                  }}
                  onTimeUpdate={(event) => {
                    if (!isActivePlayer || !activeClip) return;
                    const time = event.currentTarget.currentTime;
                    setClipPlayback({ clipId: activeClip.id, time });
                    if (isPlaying && time >= activeClipPlaybackDuration) {
                      event.currentTarget.pause();
                      advancePreview();
                    }
                  }}
                  onError={(event) => {
                    if (!clip) return;
                    const unsupported =
                      event.currentTarget.error?.code === 4;
                    if (
                      unsupported &&
                      clip.asset._id &&
                      !normalizedVideoIds.has(clip.asset._id)
                    ) {
                      setPreviewError("");
                      setNormalizedVideoIds((current) =>
                        new Set(current).add(clip.asset._id),
                      );
                      return;
                    }
                    if (!isActivePlayer) return;
                    setPreviewError(
                      "Could not load the selected video.",
                    );
                  }}
                />
              );
            })}
            {previewTransition?.fromClip.type === "image" && (
              <img
                className={`preview-media media-transition-outgoing transition-outgoing-${previewTransition.type}`}
                src={getMediaUrl("image", previewTransition.fromClip.asset)}
                alt=""
                aria-hidden="true"
                style={{
                  clipPath: `inset(${transitionCrop.top}% ${transitionCrop.right}% ${transitionCrop.bottom}% ${transitionCrop.left}%)`,
                }}
              />
            )}
            {activeCaptions.length > 0 && (
              <div className="caption-overlay" aria-live="off">
                {activeCaptions.map((caption) => (
                  <span key={caption.id}>{caption.text}</span>
                ))}
              </div>
            )}
          </div>

          {previewError && (
            <p className="status-message error-message" role="alert">
              {previewError}
            </p>
          )}
          {exportError && (
            <p className="status-message error-message" role="alert">
              {exportError}
            </p>
          )}
          {exportMessage && (
            <p className="status-message success-message" role="status">
              {exportMessage}
            </p>
          )}
          {projectSaveStatus === "saving" && (
            <p className="status-message" role="status">
              Saving project...
            </p>
          )}
          {projectSaveStatus === "pending" && (
            <p className="status-message" role="status">
              Unsaved changes.
            </p>
          )}
          {projectSaveStatus === "saved" && isProjectHydrated && (
            <p className="status-message success-message" role="status">
              Project saved.
            </p>
          )}
          {projectSaveError && (
            <p className="status-message error-message" role="alert">
              Project autosave failed: {projectSaveError}
            </p>
          )}

          {activeClip?.type === "image" && (
            <section className="crop-controls" aria-label="Image crop controls">
              <div className="crop-controls-heading">
                <div>
                  <p className="eyebrow">CROP IMAGE</p>
                  <span className="muted">Trim unwanted edges in the preview.</span>
                </div>
                <button
                  className="small-button"
                  type="button"
                  onClick={() =>
                    setCropByClip((current) => ({
                      ...current,
                      [activeClip.id]: defaultCrop,
                    }))
                  }
                  disabled={Object.values(activeCrop).every((value) => value === 0)}
                >
                  Reset crop
                </button>
              </div>
              <div className="crop-edge-controls">
                {(["top", "right", "bottom", "left"]).map((edge) => {
                  const oppositeEdge = {
                    top: "bottom",
                    right: "left",
                    bottom: "top",
                    left: "right",
                  }[edge];

                  return (
                    <label className="crop-edge-control" key={edge}>
                      <span>
                        {edge[0].toUpperCase() + edge.slice(1)}
                        <output>{activeCrop[edge]}%</output>
                      </span>
                      <input
                        type="range"
                        min="0"
                        max={80 - activeCrop[oppositeEdge]}
                        step="1"
                        value={activeCrop[edge]}
                        onChange={(event) => updateCrop(edge, event.target.value)}
                        aria-label={`Crop ${edge} edge`}
                      />
                    </label>
                  );
                })}
              </div>
              <p className="crop-note">Crop adjustments are preview-only and are not included in exported MP4s; the uploaded original stays unchanged.</p>
            </section>
          )}

          <div className="preview-controls">
            <div className="transport-controls">
              <button
                className="secondary-button"
                type="button"
                disabled={activeClipIndex <= 0}
                onClick={() => selectClip(timeline[activeClipIndex - 1])}
              >
                Previous
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={timeline.length === 0}
                onClick={isPlaying ? pausePreview : startPreview}
              >
                {isPlaying ? "Pause sequence" : "Play sequence"}
              </button>
              <button
                className="secondary-button"
                type="button"
                disabled={
                  activeClipIndex < 0 || activeClipIndex >= timeline.length - 1
                }
                onClick={() => selectClip(timeline[activeClipIndex + 1])}
              >
                Next
              </button>
            </div>

            {activeClip && (
              <label className="duration-control">
                {activeClip.type === "image" ? "Still duration" : "Clip length"}
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={activeClip.duration}
                  onChange={(event) => {
                    manuallySizedClipsRef.current.add(activeClip.id);
                    const duration = Math.min(
                      60,
                      Math.max(1, Number(event.target.value) || 1),
                    );
                    setTimeline((current) =>
                      current.map((clip) =>
                        clip.id === activeClip.id
                          ? { ...clip, duration }
                          : clip,
                      ),
                    );
                  }}
                />
                sec
              </label>
            )}
          </div>

          <div className="soundtrack-panel">
            <div>
              <p className="eyebrow">SOUNDTRACK</p>
              <strong>{soundtrack?.title || "No soundtrack selected"}</strong>
            </div>
            {soundtrack ? (
              <div className="soundtrack-actions">
                <audio
                  key={soundtrack._id}
                  ref={audioRef}
                  src={getMediaUrl("audio", soundtrack)}
                  controls
                  loop
                  onLoadedMetadata={(event) => {
                    const pendingSeek = pendingSoundtrackSeekRef.current;
                    const duration = event.currentTarget.duration;
                    if (
                      pendingSeek !== null &&
                      Number.isFinite(duration) &&
                      duration > 0
                    ) {
                      event.currentTarget.currentTime = pendingSeek % duration;
                      pendingSoundtrackSeekRef.current = null;
                    }
                  }}
                />
                <button
                  className="small-button"
                  type="button"
                  onClick={() => {
                    pausePreview();
                    setHasStartedSequence(false);
                    setSoundtrackOffset(0);
                    pendingSoundtrackSeekRef.current = null;
                    setSoundtrackId("");
                  }}
                  aria-label={`Remove ${soundtrack.title} from soundtrack`}
                >
                  Remove
                </button>
              </div>
            ) : (
              <span className="muted">Choose an audio file from the library.</span>
            )}
          </div>

          {activeClip && (
            <section className="caption-controls" aria-label="Text overlay controls">
              <div className="crop-controls-heading">
                <div>
                  <p className="eyebrow">TEXT OVERLAYS</p>
                  <span className="muted">
                    Times are seconds into this clip. New text starts after the previous line; adjust when it should appear.
                  </span>
                </div>
                <button
                  className="small-button"
                  type="button"
                  onClick={() => {
                    setCaptions((current) =>
                      current.filter(
                        (caption) => caption.clipId !== activeClip.id,
                      ),
                    );
                    setCaptionError(null);
                  }}
                  disabled={activeClipCaptions.length === 0}
                >
                  Reset captions
                </button>
              </div>
              <p className="caption-guide">
                <strong>Quick guide:</strong> Select a clip; its caption clock starts at 0. With videos of 0:11, 0:22, and 0:11, the full sequence is 0:44 (overall ranges: 0–11s, 11–33s, 33–44s). But enter local caption times on each clip: 0–11s, 0–22s, and 0–11s. On the same clip, each new caption starts when the previous one ends. New videos use their detected source length (up to 60s); images start at 5s. “Clip length” controls how much of that clip is included.
              </p>
              <form
                className="caption-form"
                key={activeClip.id}
                onSubmit={addCaption}
              >
                <label className="caption-text-field">
                  Caption text
                  <input
                    type="text"
                    name="text"
                    maxLength="240"
                    placeholder="Type a line to show over the video"
                    required
                  />
                </label>
                <label>
                  Start (sec)
                  <input
                    type="number"
                    name="start"
                    min="0"
                    max={activeClip.duration}
                    step="0.1"
                    defaultValue={nextCaptionStart}
                    required
                  />
                </label>
                <label>
                  End (sec)
                  <input
                    type="number"
                    name="end"
                    min={nextCaptionStart + 0.1}
                    max={activeClip.duration}
                    step="0.1"
                    defaultValue={Math.min(
                      activeClip.duration,
                      nextCaptionStart + 3,
                    )}
                    required
                  />
                </label>
                <button
                  className="small-button"
                  type="submit"
                  disabled={nextCaptionStart >= activeClip.duration}
                >
                  Add text
                </button>
              </form>
              {captionError?.clipId === activeClip.id && (
                <p className="status-message error-message" role="alert">
                  {captionError.message}
                </p>
              )}
              {activeClipCaptions.length > 0 ? (
                <ul className="caption-list">
                  {activeClipCaptions.map((caption) => (
                      <li key={caption.id}>
                        <label className="caption-time-control">
                          Start
                          <input
                            type="number"
                            min="0"
                            max={activeClip.duration}
                            step="0.1"
                            value={caption.start}
                            onChange={(event) =>
                              updateCaptionTime(
                                caption.id,
                                "start",
                                event.target.value,
                              )
                            }
                            aria-label={`Start time for ${caption.text}`}
                          />
                        </label>
                        <label className="caption-time-control">
                          End
                          <input
                            type="number"
                            min={caption.start + 0.1}
                            max={activeClip.duration}
                            step="0.1"
                            value={caption.end}
                            onChange={(event) =>
                              updateCaptionTime(
                                caption.id,
                                "end",
                                event.target.value,
                              )
                            }
                            aria-label={`End time for ${caption.text}`}
                          />
                        </label>
                        <strong>{caption.text}</strong>
                        <button
                          className="icon-button remove-button"
                          type="button"
                          onClick={() =>
                            setCaptions((current) =>
                              current.filter((item) => item.id !== caption.id),
                            )
                          }
                          aria-label={`Remove caption: ${caption.text}`}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="caption-empty">
                  No text on this clip yet. Captions follow the video time, so you can add and time them without a soundtrack.
                </p>
              )}
            </section>
          )}
        </section>
      </div>

      <section className="panel timeline-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">STORYBOARD</p>
            <h3>Sequence order</h3>
          </div>
          <span className="muted">
            {timeline.length} {timeline.length === 1 ? "clip" : "clips"}
          </span>
        </div>

        {timeline.length === 0 ? (
          <p className="timeline-empty">
            Add images and videos to start building your sequence.
          </p>
        ) : (
          <ol className="timeline-list">
            {timeline.map((clip, index) => (
              <li
                className={
                  clip.id === activeClipId
                    ? "timeline-item active"
                    : "timeline-item"
                }
                key={clip.id}
              >
                <button
                  className="timeline-select"
                  type="button"
                  onClick={() => selectClip(clip)}
                >
                  <span className="timeline-index">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span>
                    <strong>{clip.asset.title}</strong>
                    <small>
                      {clip.type === "image"
                        ? `Image · ${clip.duration}s`
                        : `Video · ${clip.duration}s`}
                    </small>
                  </span>
                </button>
                {index < timeline.length - 1 && (
                  <label className="transition-control">
                    <span>To next</span>
                    <select
                      value={
                        transitions[
                          getTransitionKey(clip.id, timeline[index + 1].id)
                        ] || "cut"
                      }
                      onChange={(event) => {
                        const key = getTransitionKey(
                          clip.id,
                          timeline[index + 1].id,
                        );
                        setTransitions((current) => ({
                          ...current,
                          [key]: event.target.value,
                        }));
                      }}
                      aria-label={`Transition from ${clip.asset.title} to ${timeline[index + 1].asset.title}`}
                    >
                      {TRANSITION_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <small>0.15s</small>
                  </label>
                )}
                <div className="timeline-actions">
                  <button
                    className="icon-button"
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveClip(index, -1)}
                    aria-label={`Move ${clip.asset.title} earlier`}
                  >
                    ↑
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    disabled={index === timeline.length - 1}
                    onClick={() => moveClip(index, 1)}
                    aria-label={`Move ${clip.asset.title} later`}
                  >
                    ↓
                  </button>
                  <button
                    className="icon-button remove-button"
                    type="button"
                    onClick={() => removeClip(index)}
                    aria-label={`Remove ${clip.asset.title} from storyboard`}
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <p className="export-note">
        MP4 export follows the first clip’s orientation, preserves the full
        image, and renders up to 1280 pixels on its longest side. Selected
        transitions overlap clips by 0.15 seconds.
      </p>
    </main>
  );
}

export default EditorWorkspace;
