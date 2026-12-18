const express = require("express");
const path = require("path");
const multer = require("multer");
const router = express.Router();
const { authenticate, requireRole } = require("../../middleware/authenticate");
const c = require("./workshop.controller");

const MAX_GLB_MB = Number(process.env.WORKSHOP_MAX_GLB_MB) || 80;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_GLB_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    // Browsers report .glb as model/gltf-binary or application/octet-stream; the real check
    // is the "glTF" magic bytes in the controller.
    if (path.extname(file.originalname).toLowerCase() === ".glb") return cb(null, true);
    const err = new Error("Only binary glTF (.glb) files can be uploaded to the Workshop.");
    err.status = 400;
    err.code = "VALIDATION_FAILED";
    cb(err);
  },
});

// Every Workshop route needs a logged-in user
router.use(authenticate);

// Admin-only helpers (declared before /:id so they are not captured by it)
router.get("/admin/artifacts", requireRole("admin"), c.listAgentArtifacts);
router.post("/from-artifact/:artifactId", requireRole("admin"), c.importFromArtifact);
router.delete("/configs/:configId", c.deleteConfig);

// Models
router.get("/", c.listModels);
router.post("/", requireRole("admin"), upload.single("file"), c.createModel);
router.get("/:id", c.getModel);
router.get("/:id/file", c.streamModelFile);
router.put("/:id", requireRole("admin"), c.updateModel);
router.delete("/:id", requireRole("admin"), c.deleteModel);

// Client configurations
router.get("/:id/configs", c.listConfigs);
router.post("/:id/configs", c.saveConfig);

module.exports = router;
