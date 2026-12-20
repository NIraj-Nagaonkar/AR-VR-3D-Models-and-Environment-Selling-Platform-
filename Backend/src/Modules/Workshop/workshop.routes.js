const express = require("express");
const path = require("path");
const multer = require("multer");
const router = express.Router();
const { authenticate, requireRole } = require("../../middleware/authenticate");
const c = require("./workshop.controller");

const MAX_UPLOAD_MB = Number(process.env.WORKSHOP_MAX_UPLOAD_MB) || 200;
const ALLOWED = new Set([".glb", ".fbx", ".unitypackage", ".zip"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    // The real check is done on the file's bytes in the converter (glTF / FBX / gzip headers)
    if (ALLOWED.has(path.extname(file.originalname).toLowerCase())) return cb(null, true);
    const err = new Error("Upload a .glb, .fbx, .unitypackage or a Needle Engine build .zip.");
    err.status = 400;
    err.code = "VALIDATION_FAILED";
    cb(err);
  },
});

// Needle Engine content is fetched by <needle-engine> / an iframe, which can't send the login header.
// These two routes check a short-lived view ticket instead (issued by /:id/view-ticket below).
router.get("/:id/t/:ticket/model.glb", c.streamTicketFile);
router.get("/:id/t/:ticket/build/*", c.serveBuild);

// Every other Workshop route needs a logged-in user
router.use(authenticate);

// Admin-only helpers (declared before /:id so they are not captured by it)
router.get("/admin/artifacts", requireRole("admin"), c.listAgentArtifacts);
router.post("/from-artifact/:artifactId", requireRole("admin"), c.importFromArtifact);
router.delete("/configs/:configId", c.deleteConfig);

// Models (strictly scoped per user account — every user manages only their own models)
router.get("/", c.listModels);
router.post("/", upload.single("file"), c.createModel);
router.get("/:id", c.getModel);
router.get("/:id/file", c.streamModelFile);
router.get("/:id/view-ticket", c.getViewTicket);
router.put("/:id", c.updateModel);
router.put("/:id/file", upload.single("file"), c.replaceModelFile);
router.delete("/:id", c.deleteModel);

// Saved configurations (strictly scoped to the owning user)
router.get("/:id/configs", c.listConfigs);
router.post("/:id/configs", c.saveConfig);

module.exports = router;
