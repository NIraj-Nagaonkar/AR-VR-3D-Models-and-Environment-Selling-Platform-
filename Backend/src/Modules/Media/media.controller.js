const path = require("path");
const { Readable } = require("stream");
const mongoose = require("mongoose");

const BUCKET_NAME = "media";

function getMediaBucket() {
  if (!mongoose.connection || mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error("Database connection is not ready");
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET_NAME });
}

function isGlb(buffer) {
  // Binary glTF files always start with the ASCII magic "glTF" and version 2
  return Boolean(buffer && buffer.length > 12 && buffer.toString("ascii", 0, 4) === "glTF" && buffer.readUInt32LE(4) === 2);
}

function getMediaKind(mimeType = "", originalName = "") {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === ".glb" || mimeType === "model/gltf-binary") return "model";
  if (mimeType.startsWith("video/")) return "video";
  return "image";
}

// @route   POST /api/media/upload   (admin only)
// @desc    Upload image, video, or GLB 3D model directly into MongoDB GridFS
const uploadMedia = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Please select an image, video, or .glb file to upload.",
      });
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    if (ext === ".glb" && !isGlb(req.file.buffer)) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Invalid .glb file. Expected a valid binary glTF 2.0 (.glb) model.",
      });
    }

    const bucket = getMediaBucket();
    const safeName = `${Date.now()}-${path.basename(req.file.originalname).replace(/[^\w.-]/g, "_")}`;
    const contentType = ext === ".glb" ? "model/gltf-binary" : (req.file.mimetype || "application/octet-stream");
    const kind = getMediaKind(contentType, req.file.originalname);

    const fileId = await new Promise((resolve, reject) => {
      const uploadStream = bucket.openUploadStream(safeName, {
        metadata: {
          contentType,
          originalName: req.file.originalname,
          uploadedBy: req.user?._id ? String(req.user._id) : "",
          kind,
        },
      });

      uploadStream.on("error", reject);
      uploadStream.on("finish", () => resolve(uploadStream.id));

      Readable.from(req.file.buffer).pipe(uploadStream);
    });

    const idStr = String(fileId);
    res.status(201).json({
      success: true,
      message: "Media uploaded to MongoDB successfully",
      file: {
        id: idStr,
        url: `/api/media/${idStr}`,
        fileName: safeName,
        contentType,
        size: req.file.size,
        kind,
      },
    });
  } catch (err) {
    next(err);
  }
};

// @route   GET /api/media/:id   (public)
// @desc    Stream image or video from MongoDB GridFS (supports HTTP Range for video seeking)
const streamMedia = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Media not found" });
    }

    const bucket = getMediaBucket();
    const objectId = new mongoose.Types.ObjectId(id);
    const files = await bucket.find({ _id: objectId }).toArray();

    if (!files || files.length === 0) {
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Media not found" });
    }

    const file = files[0];
    const totalSize = file.length;
    const contentType = file.metadata?.contentType || file.contentType || "application/octet-stream";

    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");

    const range = req.headers.range;
    if (range && totalSize > 0) {
      const parts = range.replace(/bytes=/, "").split("-");
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? Math.min(parseInt(parts[1], 10), totalSize - 1) : totalSize - 1;

      if (Number.isNaN(start) || start < 0 || start >= totalSize || end < start) {
        res.setHeader("Content-Range", `bytes */${totalSize}`);
        return res.status(416).end();
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${totalSize}`);
      res.setHeader("Content-Length", chunkSize);

      // GridFS openDownloadStream end option is exclusive
      const downloadStream = bucket.openDownloadStream(objectId, { start, end: end + 1 });
      downloadStream.on("error", next);
      return downloadStream.pipe(res);
    }

    res.setHeader("Content-Length", totalSize);
    const downloadStream = bucket.openDownloadStream(objectId);
    downloadStream.on("error", next);
    downloadStream.pipe(res);
  } catch (err) {
    next(err);
  }
};

// Helper to delete a GridFS file safely (used by controller & product cleanup)
async function deleteGridFsFile(id) {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) return false;
  try {
    const bucket = getMediaBucket();
    await bucket.delete(new mongoose.Types.ObjectId(id));
    return true;
  } catch (err) {
    return false;
  }
}

// @route   DELETE /api/media/:id   (admin only)
const deleteMedia = async (req, res, next) => {
  try {
    const deleted = await deleteGridFsFile(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Media not found" });
    }
    res.json({ success: true, message: "Media deleted from MongoDB" });
  } catch (err) {
    next(err);
  }
};

module.exports = { uploadMedia, streamMedia, deleteMedia, deleteGridFsFile };
