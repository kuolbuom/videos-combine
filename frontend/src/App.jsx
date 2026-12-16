import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import EditorWorkspace from "./EditorWorkspace";
import "./App.css";
import "./App.css";

const API_URL = import.meta.env.VITE_API_URL || "";
const MEDIA_ENDPOINTS = {
  image: "images",
  video: "videos",
  audio: "audio",
};
const MEDIA_LABELS = {
  image: "Image",
  video: "Video",
  audio: "Audio",
};
const MAX_VIDEO_UPLOAD_SIZE = 100 * 1024 * 1024;
const VIDEO_CHUNK_SIZE = 4 * 1024 * 1024;
const CHUNKED_UPLOAD_THRESHOLD = 8 * 1024 * 1024;

// Video preview component
function VideoPreview({ preview }) {
  if (!preview) return null;

  return (
    <div>
      <h3>Video Preview</h3>
      <video src={preview} controls width="400" />
    </div>
  );
}

// Image preview component
function ImagePreview({ preview }) {
  if (!preview) return null;

  return (
    <div>
      <h3>Image Preview</h3>
      <img src={preview} alt="Selected preview" width="300" />
    </div>
  );
}

// Main application
function App() {
  // Image states
  const [images, setImages] = useState([]);
  const [image, setImage] = useState(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [uploading, setUploading] = useState(false);
  const [imagePreview, setImagePreview] = useState("");
  const imagePreviewUrl = useRef("");

  // Video states
  const [videos, setVideos] = useState([]);
  const [video, setVideo] = useState(null);
  const [videoTitle, setVideoTitle] = useState("");
  const [videoDescription, setVideoDescription] = useState("");
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [videoPreview, setVideoPreview] = useState("");
  const videoPreviewUrl = useRef("");

  // Audio states
  const [audios, setAudios] = useState([]);
  const [audio, setAudio] = useState(null);
  const [audioTitle, setAudioTitle] = useState("");
  const [audioDescription, setAudioDescription] = useState("");
  const [audioUploading, setAudioUploading] = useState(false);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [savedProject, setSavedProject] = useState(null);
  const [isProjectLoaded, setIsProjectLoaded] = useState(false);

  // Shared message state
  const [message, setMessage] = useState("");

  useEffect(
    () => () => {
      if (imagePreviewUrl.current) {
        URL.revokeObjectURL(imagePreviewUrl.current);
      }
      if (videoPreviewUrl.current) {
        URL.revokeObjectURL(videoPreviewUrl.current);
      }
    },
    [],
  );

  const fetchSavedMedia = useCallback(async () => {
    const [imageResponse, videoResponse, audioResponse] = await Promise.all([
      axios.get(`${API_URL}/api/images`),
      axios.get(`${API_URL}/api/videos`),
      axios.get(`${API_URL}/api/audio`),
    ]);
    return {
      images: imageResponse.data,
      videos: videoResponse.data,
      audios: audioResponse.data,
    };
  }, []);

  const fetchSavedProject = useCallback(async () => {
    const response = await axios.get(`${API_URL}/api/projects/current`);
    return response.data.project;
  }, []);

  const handleLoadSavedMedia = useCallback(async () => {
    try {
      setLoadingLibrary(true);
      const [savedMedia, project] = await Promise.all([
        fetchSavedMedia(),
        fetchSavedProject(),
      ]);
      setImages(savedMedia.images);
      setVideos(savedMedia.videos);
      setAudios(savedMedia.audios);
      setSavedProject(project);
      setIsProjectLoaded(true);
      setMessage("");
    } catch (error) {
      console.error("Could not load saved media and project:", error);
      setMessage("Could not load saved media and project. Please try again.");
    } finally {
      setLoadingLibrary(false);
    }
  }, [fetchSavedMedia, fetchSavedProject]);

  const handleSaveProject = useCallback(async (project) => {
    await axios.put(`${API_URL}/api/projects/current`, project);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetchSavedMedia(), fetchSavedProject()])
      .then(([savedMedia, project]) => {
        if (!active) return;
        setImages(savedMedia.images);
        setVideos(savedMedia.videos);
        setAudios(savedMedia.audios);
        setSavedProject(project);
        setIsProjectLoaded(true);
        setMessage("");
      })
      .catch((error) => {
        if (!active) return;
        console.error("Could not load saved media and project:", error);
        setMessage("Could not load saved media and project. Please try again.");
      })
      .finally(() => {
        if (active) setLoadingLibrary(false);
      });

    return () => {
      active = false;
    };
  }, [fetchSavedMedia, fetchSavedProject]);

  const handleUpdateMedia = async (type, mediaId, details) => {
    try {
      const response = await axios.patch(
        `${API_URL}/api/${MEDIA_ENDPOINTS[type]}/${mediaId}`,
        details,
      );
      const setMedia =
        type === "image" ? setImages : type === "video" ? setVideos : setAudios;
      setMedia((current) =>
        current.map((item) =>
          item._id === mediaId ? response.data : item,
        ),
      );
      setMessage(`${MEDIA_LABELS[type]} details updated.`);
      return response.data;
    } catch (error) {
      console.error(`Could not update ${type}:`, error);
      setMessage(
        error.response?.data?.error || `Could not update this ${type}.`,
      );
      return null;
    }
  };

  const handleDeleteMedia = async (type, mediaId) => {
    try {
      const response = await axios.delete(
        `${API_URL}/api/${MEDIA_ENDPOINTS[type]}/${mediaId}`,
      );
      const setMedia =
        type === "image" ? setImages : type === "video" ? setVideos : setAudios;
      setMedia((current) =>
        current.filter((item) => item._id !== mediaId),
      );
      setMessage(
        response.data.warning || `${MEDIA_LABELS[type]} deleted from the library.`,
      );
      return response.data;
    } catch (error) {
      console.error(`Could not delete ${type}:`, error);
      setMessage(
        error.response?.data?.error || `Could not delete this ${type}.`,
      );
      return null;
    }
  };

  const startNewProject = () => {
    setMessage("");
  };

  // Handle image selection
  const handleImageChange = (event) => {
    const selectedImage = event.target.files[0];

    if (selectedImage) {
      setImage(selectedImage);
      if (imagePreviewUrl.current) {
        URL.revokeObjectURL(imagePreviewUrl.current);
      }
      imagePreviewUrl.current = URL.createObjectURL(selectedImage);
      setImagePreview(imagePreviewUrl.current);
      setMessage("");
    }
  };

  // Handle video selection
  const handleVideoChange = (event) => {
    const selectedVideo = event.target.files[0];

    if (selectedVideo) {
      setVideo(selectedVideo);
      if (videoPreviewUrl.current) {
        URL.revokeObjectURL(videoPreviewUrl.current);
      }
      videoPreviewUrl.current = URL.createObjectURL(selectedVideo);
      setVideoPreview(videoPreviewUrl.current);
      setMessage("");
    }
  };

  // Handle audio selection
  const handleAudioChange = (event) => {
    const selectedAudio = event.target.files[0];

    if (selectedAudio) {
      setAudio(selectedAudio);
      setMessage("");
    }
  };

  // Handle image upload
  const handleUpload = async (event) => {
    event.preventDefault();

    if (!image) {
      setMessage("Please choose an image first.");
      return;
    }

    const formData = new FormData();

    formData.append("title", title);
    formData.append("description", description);
    formData.append("image", image);

    try {
      setUploading(true);
      setMessage("Uploading image...");

      const response = await axios.post(
        `${API_URL}/api/images/upload`,
        formData,
      );

      setImages((previousImages) => [response.data, ...previousImages]);

      setImage(null);
      setTitle("");
      setDescription("");
      if (imagePreviewUrl.current) {
        URL.revokeObjectURL(imagePreviewUrl.current);
        imagePreviewUrl.current = "";
      }
      setImagePreview("");
      event.target.reset();

      setMessage("Image successfully uploaded!");
    } catch (error) {
      console.error("Image upload error:", error);
      setMessage(error.response?.data?.error || "Image upload failed.");
    } finally {
      setUploading(false);
    }
  };

  // Handle video upload
  const handleVideoUpload = async (event) => {
    event.preventDefault();

    if (!video) {
      setMessage("Please choose a video first.");
      return;
    }

    if (video.size > MAX_VIDEO_UPLOAD_SIZE) {
      setMessage("Videos must be 100 MB or smaller.");
      return;
    }

    let activeUploadId;
    try {
      setVideoUploading(true);
      setVideoUploadProgress(0);
      let response;
      if (video.size > CHUNKED_UPLOAD_THRESHOLD) {
        setMessage("Starting video upload...");
        const sessionResponse = await axios.post(
          `${API_URL}/api/videos/upload/chunks`,
          {
            fileName: video.name,
            fileSize: video.size,
            mimetype: video.type,
          },
        );
        const { uploadId, chunkSize } = sessionResponse.data;
        activeUploadId = uploadId;
        if (
          typeof uploadId !== "string" ||
          !uploadId ||
          chunkSize !== VIDEO_CHUNK_SIZE
        ) {
          throw new Error("The server returned invalid video upload details.");
        }

        const chunkCount = Math.ceil(video.size / chunkSize);
        for (let index = 0; index < chunkCount; index += 1) {
          const start = index * chunkSize;
          const end = Math.min(start + chunkSize, video.size);
          const chunkForm = new FormData();
          chunkForm.append(
            "chunk",
            video.slice(start, end),
            `${video.name}.part-${index}`,
          );
          await axios.put(
            `${API_URL}/api/videos/upload/chunks/${encodeURIComponent(uploadId)}/${index}`,
            chunkForm,
            {
              onUploadProgress: (progressEvent) => {
                const loaded = Math.min(
                  end,
                  start + (progressEvent.loaded || 0),
                );
                const progress = Math.floor((loaded / video.size) * 100);
                setVideoUploadProgress(progress);
                setMessage(`Uploading video: ${progress}%`);
              },
            },
          );
          setVideoUploadProgress(Math.floor((end / video.size) * 100));
        }

        setMessage("Finishing video upload...");
        response = await axios.post(
          `${API_URL}/api/videos/upload/chunks/${encodeURIComponent(uploadId)}/complete`,
          { title: videoTitle, description: videoDescription },
        );
        activeUploadId = undefined;
      } else {
        const formData = new FormData();
        formData.append("title", videoTitle);
        formData.append("description", videoDescription);
        formData.append("video", video);
        setMessage("Uploading video...");
        response = await axios.post(
          `${API_URL}/api/videos/upload`,
          formData,
        );
      }

      setVideos((previousVideos) => [response.data, ...previousVideos]);

      setVideo(null);
      setVideoTitle("");
      setVideoDescription("");
      if (videoPreviewUrl.current) {
        URL.revokeObjectURL(videoPreviewUrl.current);
        videoPreviewUrl.current = "";
      }
      setVideoPreview("");
      event.target.reset();

      setMessage(response.data.warning || "Video successfully uploaded!");
    } catch (error) {
      console.error("Video upload error:", error);
      if (typeof activeUploadId === "string" && activeUploadId) {
        await axios
          .delete(
            `${API_URL}/api/videos/upload/chunks/${encodeURIComponent(activeUploadId)}`,
          )
          .catch((cleanupError) => {
            console.error("Could not clean up incomplete video upload:", cleanupError);
          });
      }
      const serverError = error.response?.data?.error;
      const status = error.response?.status;
      setMessage(
        serverError ||
          (status
            ? `Video upload failed (${status}).`
            : error.request
              ? "The server did not respond. Check your connection or try a smaller video."
              : error.message || "Video upload failed."),
      );
    } finally {
      setVideoUploading(false);
      setVideoUploadProgress(0);
    }
  };

  // Handle audio upload
  const handleAudioUpload = async (event) => {
    event.preventDefault();

    if (!audio) {
      setMessage("Please choose an audio file first.");
      return;
    }

    const formData = new FormData();

    formData.append("title", audioTitle);
    formData.append("description", audioDescription);
    formData.append("audio", audio);

    try {
      setAudioUploading(true);
      setMessage("Uploading audio...");

      const response = await axios.post(
        `${API_URL}/api/audio/upload`,
        formData,
      );

      setAudios((previousAudios) => [response.data, ...previousAudios]);

      setAudio(null);
      setAudioTitle("");
      setAudioDescription("");
      event.target.reset();

      setMessage("Audio successfully uploaded!");
    } catch (error) {
      console.error("Audio upload error:", error);
      setMessage(error.response?.data?.error || "Audio upload failed.");
    } finally {
      setAudioUploading(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1>Media Studio</h1>
          <p>Bring your images, videos, and audio together.</p>
        </div>
      </header>

      <details className="upload-panel">
        <summary>Upload images, videos, or audio</summary>
        <div className="upload-forms">
          {/* IMAGE UPLOAD SECTION */}
          <section>
            <h2>Upload an Image</h2>

            <form onSubmit={handleUpload}>
              <div>
                <label htmlFor="imageTitle">Image Title</label>
                <br />

                <input
                  id="imageTitle"
                  type="text"
                  placeholder="Enter image title"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                />
              </div>

              <br />

              <div>
                <label htmlFor="imageDescription">Image Description</label>
                <br />

                <textarea
                  id="imageDescription"
                  placeholder="Enter image description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </div>

              <br />

              <div>
                <label htmlFor="image">Choose an image</label>
                <br />

                <input
                  id="image"
                  type="file"
                  accept="image/*"
                  onChange={handleImageChange}
                />
              </div>

              {image && <ImagePreview preview={imagePreview} />}

              <br />

              <button type="submit" disabled={!image || uploading}>
                {uploading ? "Uploading..." : "Upload Image"}
              </button>
            </form>
          </section>

          {/* VIDEO UPLOAD SECTION */}
          <section>
            <h2>Upload a Video</h2>

            <form onSubmit={handleVideoUpload}>
              <div>
                <label htmlFor="videoTitle">Video Title</label>
                <br />

                <input
                  id="videoTitle"
                  type="text"
                  placeholder="Enter video title"
                  value={videoTitle}
                  onChange={(event) => setVideoTitle(event.target.value)}
                  required
                />
              </div>

              <br />

              <div>
                <label htmlFor="videoDescription">Video Description</label>
                <br />

                <textarea
                  id="videoDescription"
                  placeholder="Enter video description"
                  value={videoDescription}
                  onChange={(event) => setVideoDescription(event.target.value)}
                />
              </div>

              <br />

              <div>
                <label htmlFor="video">Choose a video</label>
                <br />

                <input
                  id="video"
                  type="file"
                  accept="video/*"
                  onChange={handleVideoChange}
                />
              </div>

              {video && <VideoPreview preview={videoPreview} />}
              {videoUploading && (
                <progress
                  className="video-upload-progress"
                  value={videoUploadProgress}
                  max="100"
                  aria-label="Video upload progress"
                />
              )}

              <br />

              <button type="submit" disabled={!video || videoUploading}>
                {videoUploading ? "Uploading..." : "Upload Video"}
              </button>
            </form>
          </section>

          {/* AUDIO UPLOAD SECTION */}
          <section>
            <h2>Upload Audio</h2>

            <form onSubmit={handleAudioUpload}>
              <div>
                <label htmlFor="audioTitle">Audio Title</label>
                <br />
                <input
                  id="audioTitle"
                  type="text"
                  placeholder="Enter audio title"
                  value={audioTitle}
                  onChange={(event) => setAudioTitle(event.target.value)}
                  required
                />
              </div>

              <br />

              <div>
                <label htmlFor="audioDescription">Audio Description</label>
                <br />
                <textarea
                  id="audioDescription"
                  placeholder="Enter audio description"
                  value={audioDescription}
                  onChange={(event) => setAudioDescription(event.target.value)}
                />
              </div>

              <br />

              <div>
                <label htmlFor="audio">Choose an audio file</label>
                <br />
                <input
                  id="audio"
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioChange}
                />
              </div>

              <br />

              <button type="submit" disabled={!audio || audioUploading}>
                {audioUploading ? "Uploading..." : "Upload Audio"}
              </button>
            </form>
          </section>
        </div>
      </details>

      {message && <p className="upload-message">{message}</p>}

      <EditorWorkspace
        images={images}
        videos={videos}
        audios={audios}
        savedProject={savedProject}
        isProjectLoaded={isProjectLoaded}
        onSaveProject={handleSaveProject}
        onLoadSavedMedia={handleLoadSavedMedia}
        isLoadingLibrary={loadingLibrary}
        onUpdateMedia={handleUpdateMedia}
        onDeleteMedia={handleDeleteMedia}
        onNewProject={startNewProject}
      />
    </div>
  );
}

export default App;
