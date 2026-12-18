const express = require("express");
const path = require("path");
const multer = require("multer");
const router = express.Router();
const { authenticate, requireRole } = require("../../middleware/authenticate");
const { uploadMedia, streamMedia, deleteMedia } = require("./media.controller");

const ALLOWED_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".mp4", ".webm", ".mov", ".m4v", ".glb"]);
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
  "model/gltf-binary",
]);
const GLB_ALLOWED_MIME = new Set(["model/gltf-binary", "application/octet-stream", ""]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB max per media file
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    const isAllowedGlb = ext === ".glb" && GLB_ALLOWED_MIME.has(mime);
    if (isAllowedGlb || (ALLOWED_EXT.has(ext) && ALLOWED_MIME.has(mime))) {
      cb(null, true);
    } else {
      const err = new Error("Unsupported media type. Allowed images: PNG, JPG, WEBP, GIF, AVIF. Videos: MP4, WEBM, MOV, M4V. 3D Models: GLB.");
      err.status = 400;
      err.code = "VALIDATION_FAILED";
      cb(err);
    }
  },
});

// Upload image, video, or GLB model to MongoDB GridFS (Admin only)
router.post("/upload", authenticate, requireRole("admin"), upload.single("file"), uploadMedia);

// Stream image, video, or GLB model from MongoDB GridFS (Public so <img>, <video>, and <model-viewer> load seamlessly)
router.get("/:id", streamMedia);

// Delete media from MongoDB GridFS (Admin only)
router.delete("/:id", authenticate, requireRole("admin"), deleteMedia);

module.exports = router;
