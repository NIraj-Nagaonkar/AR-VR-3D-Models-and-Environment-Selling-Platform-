const express = require("express");
const path = require("path");
const multer = require("multer");
const router = express.Router();
const { authenticate, requireRole } = require("../../middleware/authenticate");
const { uploadMedia, streamMedia, deleteMedia } = require("./media.controller");

const ALLOWED_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".mp4", ".webm", ".mov", ".m4v"]);
const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB max per media file
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_EXT.has(ext) && ALLOWED_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported media type. Allowed images: PNG, JPG, WEBP, GIF, AVIF. Videos: MP4, WEBM, MOV, M4V."));
    }
  },
});

// Upload image or video to MongoDB GridFS (Admin only)
router.post("/upload", authenticate, requireRole("admin"), upload.single("file"), uploadMedia);

// Stream image or video from MongoDB GridFS (Public so <img> and <video> tags load seamlessly)
router.get("/:id", streamMedia);

// Delete media from MongoDB GridFS (Admin only)
router.delete("/:id", authenticate, requireRole("admin"), deleteMedia);

module.exports = router;
