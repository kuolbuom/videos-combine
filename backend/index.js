require("dotenv").config();

const express = require("express");
const cors = require("cors");
const connectToDatabase = require("./utils/db");

const path = require("path");

const imageRoutes = require("./routes/images");
const videoRoutes = require("./routes/videos");
const audioRoutes = require("./routes/audio");
const exportRoutes = require("./routes/export");

const app = express();

app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use(cors());
app.use(express.json());

// Test route
app.get("/", (req, res) => {
  res.send("Image Sharing API is running!");
});

// Image routes
app.use("/api/images", imageRoutes);
// Video routes
app.use("/api/videos", videoRoutes);
// Audio routes
app.use("/api/audio", audioRoutes);
app.use("/api/export", exportRoutes);

// Start server after connecting to MongoDB
const startServer = async () => {
  await connectToDatabase();

  const PORT = process.env.PORT || 3001;

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

startServer();
