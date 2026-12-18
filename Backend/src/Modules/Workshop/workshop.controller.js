const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");
const mongoose = require("mongoose");
const WorkshopModel = require("./workshop.model");
const WorkshopConfig = require("./workshopConfig.model");
const Artifact = require("../Agent/artifact.model");

// ── Storage helpers (private GridFS bucket) ──────────────────────────────────
const BUCKET_NAME = "workshop";
const HEX = /^#[0-9a-fA-F]{6}$/;
const FINISHES = new Set(["matte", "satin", "gloss", "metal"]);

function bucket() {
  if (!mongoose.connection || mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error("Database connection is not ready");
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET_NAME });
}

function isGlb(buffer) {
  // Binary glTF files always start with the ASCII magic "glTF" and version 2
  return buffer && buffer.length > 12 && buffer.toString("ascii", 0, 4) === "glTF" && buffer.readUInt32LE(4) === 2;
}

function saveBuffer(buffer, fileName, userId) {
  return new Promise((resolve, reject) => {
    const up = bucket().openUploadStream(fileName, {
      metadata: { contentType: "model/gltf-binary", uploadedBy: String(userId || "") },
    });
    up.on("error", reject);
    up.on("finish", () => resolve(String(up.id)));
    Readable.from(buffer).pipe(up);
  });
}

async function deleteFile(id) {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) return;
  try { await bucket().delete(new mongoose.Types.ObjectId(id)); } catch { /* already gone */ }
}

const notFound = (res, what = "Model") =>
  res.status(404).json({ success: false, code: "NOT_FOUND", message: `${what} not found` });
const invalid = (res, message) =>
  res.status(400).json({ success: false, code: "VALIDATION_FAILED", message });

const isAdmin = (req) => req.user && req.user.role === "admin";
const safeName = (name) => `${Date.now()}-${path.basename(name || "model.glb").replace(/[^\w.-]/g, "_")}`;

// ── Input cleaning (never trust the body as-is) ───────────────────────────────
function str(v, max = 500) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function cleanConfig(raw) {
  if (!raw) return undefined;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return undefined; }
  }
  if (typeof raw !== "object") return undefined;

  const colors = (arr) => (Array.isArray(arr) ? arr.filter((c) => HEX.test(c)).slice(0, 16) : []);
  const vec3 = (v) => (Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(Number(n))) ? v.map(Number) : undefined);

  const components = (Array.isArray(raw.components) ? raw.components : []).slice(0, 300)
    .filter((c) => c && str(c.nodeName, 200))
    .map((c) => {
      const specs = {};
      if (c.specs && typeof c.specs === "object") {
        Object.entries(c.specs).slice(0, 20).forEach(([k, v]) => {
          const key = str(k, 60).replace(/[.$]/g, "_");
          if (key) specs[key] = str(String(v), 200);
        });
      }
      return {
        nodeName: str(c.nodeName, 200),
        displayName: str(c.displayName, 120),
        description: str(c.description, 2000),
        specs,
        colorPresets: colors(c.colorPresets),
        hideable: c.hideable !== false,
        explodeOffset: vec3(c.explodeOffset),
      };
    });

  const steps = (Array.isArray(raw.steps) ? raw.steps : []).slice(0, 50)
    .filter((s) => s && str(s.title, 120))
    .map((s) => ({
      title: str(s.title, 120),
      text: str(s.text, 2000),
      highlight: (Array.isArray(s.highlight) ? s.highlight : []).map((h) => str(h, 200)).filter(Boolean).slice(0, 50),
      explode: Math.min(1, Math.max(0, Number(s.explode) || 0)),
      camera: vec3(s.camera),
    }));

  return {
    units: ["m", "cm", "mm"].includes(raw.units) ? raw.units : "m",
    globalPresets: colors(raw.globalPresets),
    components,
    steps,
  };
}

// Public shape of a model (no internal storage ids except what the viewer needs)
function toPublic(m) {
  const o = m.toObject ? m.toObject({ flattenMaps: true }) : m;
  return {
    _id: o._id,
    title: o.title,
    description: o.description,
    status: o.status,
    fileName: o.fileName,
    fileSize: o.fileSize,
    thumbnailUrl: o.thumbnailUrl,
    productId: o.productId,
    source: o.source,
    config: o.config,
    fileUrl: `/api/workshop/${o._id}/file`,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

// ── Models ────────────────────────────────────────────────────────────────────

// @route GET /api/workshop        (logged in) — published models; admins see drafts too
const listModels = async (req, res, next) => {
  try {
    const filter = isAdmin(req) ? {} : { status: "published" };
    if (req.query.search) filter.$text = { $search: str(req.query.search, 100) };
    const models = await WorkshopModel.find(filter).sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, models: models.map(toPublic) });
  } catch (err) { next(err); }
};

// @route GET /api/workshop/:id    (logged in)
const getModel = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findById(req.params.id);
    if (!m || (m.status !== "published" && !isAdmin(req))) return notFound(res);
    res.json({ success: true, model: toPublic(m) });
  } catch (err) { next(err); }
};

// @route GET /api/workshop/:id/file   (logged in) — streams the .glb
const streamModelFile = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findById(req.params.id);
    if (!m || (m.status !== "published" && !isAdmin(req))) return notFound(res);

    const files = await bucket().find({ _id: new mongoose.Types.ObjectId(m.fileId) }).toArray();
    if (!files.length) return notFound(res, "Model file");

    res.setHeader("Content-Type", "model/gltf-binary");
    res.setHeader("Content-Length", files[0].length);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Content-Disposition", `inline; filename="${m.fileName.replace(/[^\w.-]/g, "_")}"`);
    const stream = bucket().openDownloadStream(files[0]._id);
    stream.on("error", next);
    stream.pipe(res);
  } catch (err) { next(err); }
};

// @route POST /api/workshop   (admin) — multipart: file (.glb), title, description, status, config(JSON)
const createModel = async (req, res, next) => {
  try {
    if (!req.file) return invalid(res, "Please choose a .glb file to upload.");
    if (!isGlb(req.file.buffer)) return invalid(res, "That file is not a valid binary glTF (.glb) model.");
    const title = str(req.body.title, 120) || path.parse(req.file.originalname).name;

    const name = safeName(req.file.originalname);
    const fileId = await saveBuffer(req.file.buffer, name, req.user._id);
    const model = await WorkshopModel.create({
      title,
      description: str(req.body.description, 4000),
      status: req.body.status === "published" ? "published" : "draft",
      fileId,
      fileName: name,
      fileSize: req.file.size,
      thumbnailUrl: str(req.body.thumbnailUrl, 500),
      config: cleanConfig(req.body.config) || {},
      source: "upload",
      createdBy: req.user._id,
    });
    res.status(201).json({ success: true, message: "Model added to the Workshop", model: toPublic(model) });
  } catch (err) { next(err); }
};

// @route GET /api/workshop/admin/artifacts   (admin) — GLBs produced by the Unity agent
const listAgentArtifacts = async (req, res, next) => {
  try {
    const items = await Artifact.find({ kind: "glb" }).sort({ createdAt: -1 }).limit(30);
    res.json({
      success: true,
      artifacts: items
        .filter((a) => a.filePath && fs.existsSync(a.filePath))
        .map((a) => ({ _id: a._id, fileName: a.fileName, fileSize: a.fileSize, createdAt: a.createdAt, runId: a.runId })),
    });
  } catch (err) { next(err); }
};

// @route POST /api/workshop/from-artifact/:artifactId   (admin) — publish a Unity agent GLB to the Workshop
const importFromArtifact = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.artifactId)) return notFound(res, "Artifact");
    const art = await Artifact.findById(req.params.artifactId);
    if (!art || art.kind !== "glb" || !art.filePath || !fs.existsSync(art.filePath)) return notFound(res, "Artifact");

    const buffer = await fs.promises.readFile(art.filePath);
    if (!isGlb(buffer)) return invalid(res, "The agent artifact is not a valid .glb file.");

    const name = safeName(art.fileName || "agent-model.glb");
    const fileId = await saveBuffer(buffer, name, req.user._id);
    const model = await WorkshopModel.create({
      title: str(req.body.title, 120) || path.parse(art.fileName || "Agent model").name,
      description: str(req.body.description, 4000),
      status: req.body.status === "published" ? "published" : "draft",
      fileId,
      fileName: name,
      fileSize: buffer.length,
      config: cleanConfig(req.body.config) || {},
      source: "agent",
      createdBy: req.user._id,
    });
    res.status(201).json({ success: true, message: "Agent model added to the Workshop", model: toPublic(model) });
  } catch (err) { next(err); }
};

// @route PUT /api/workshop/:id   (admin) — title/description/status/thumbnail/productId/config
const updateModel = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findById(req.params.id);
    if (!m) return notFound(res);

    const b = req.body || {};
    if (b.title !== undefined) {
      const t = str(b.title, 120);
      if (!t) return invalid(res, "Title cannot be empty.");
      m.title = t;
    }
    if (b.description !== undefined) m.description = str(b.description, 4000);
    if (b.status !== undefined) m.status = b.status === "published" ? "published" : "draft";
    if (b.thumbnailUrl !== undefined) m.thumbnailUrl = str(b.thumbnailUrl, 500);
    if (b.productId !== undefined) {
      m.productId = mongoose.Types.ObjectId.isValid(b.productId) ? b.productId : null;
    }
    if (b.config !== undefined) {
      const cfg = cleanConfig(b.config);
      if (!cfg) return invalid(res, "config must be a JSON object.");
      m.config = cfg;
    }
    await m.save();
    res.json({ success: true, message: "Model updated", model: toPublic(m) });
  } catch (err) { next(err); }
};

// @route DELETE /api/workshop/:id   (admin)
const deleteModel = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findByIdAndDelete(req.params.id);
    if (!m) return notFound(res);
    await deleteFile(m.fileId);
    await WorkshopConfig.deleteMany({ modelId: m._id });
    res.json({ success: true, message: "Model removed from the Workshop" });
  } catch (err) { next(err); }
};

// ── Saved client configurations ───────────────────────────────────────────────

function cleanState(s) {
  s = s && typeof s === "object" ? s : {};
  const map = (obj, ok) => {
    const out = {};
    if (obj && typeof obj === "object") {
      Object.entries(obj).slice(0, 300).forEach(([k, v]) => {
        const key = str(k, 200).replace(/[.$]/g, "_");
        if (key && ok(v)) out[key] = v;
      });
    }
    return out;
  };
  return {
    colors: map(s.colors, (v) => HEX.test(v)),
    finishes: map(s.finishes, (v) => FINISHES.has(v)),
    hidden: (Array.isArray(s.hidden) ? s.hidden : []).map((h) => str(h, 200)).filter(Boolean).slice(0, 300),
    explode: Math.min(1, Math.max(0, Number(s.explode) || 0)),
  };
}

// @route POST /api/workshop/:id/configs   (logged in)
const saveConfig = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findById(req.params.id).select("status");
    if (!m || (m.status !== "published" && !isAdmin(req))) return notFound(res);
    const name = str(req.body.name, 80);
    if (!name) return invalid(res, "Give your configuration a name.");

    const count = await WorkshopConfig.countDocuments({ userId: req.user._id, modelId: m._id });
    if (count >= 25) return invalid(res, "You can save up to 25 configurations per model. Delete one first.");

    const cfg = await WorkshopConfig.create({
      modelId: m._id,
      userId: req.user._id,
      name,
      note: str(req.body.note, 1000),
      state: cleanState(req.body.state),
    });
    res.status(201).json({ success: true, message: "Configuration saved", config: cfg.toObject({ flattenMaps: true }) });
  } catch (err) { next(err); }
};

// @route GET /api/workshop/:id/configs   (logged in) — own configs; admins get everyone's
const listConfigs = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const filter = { modelId: req.params.id };
    if (!isAdmin(req)) filter.userId = req.user._id;
    const items = await WorkshopConfig.find(filter).sort({ createdAt: -1 }).limit(100).populate("userId", "name email");
    res.json({ success: true, configs: items.map((c) => c.toObject({ flattenMaps: true })) });
  } catch (err) { next(err); }
};

// @route DELETE /api/workshop/configs/:configId   (owner or admin)
const deleteConfig = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.configId)) return notFound(res, "Configuration");
    const filter = { _id: req.params.configId };
    if (!isAdmin(req)) filter.userId = req.user._id;
    const c = await WorkshopConfig.findOneAndDelete(filter);
    if (!c) return notFound(res, "Configuration");
    res.json({ success: true, message: "Configuration deleted" });
  } catch (err) { next(err); }
};

module.exports = {
  listModels, getModel, streamModelFile, createModel, listAgentArtifacts, importFromArtifact,
  updateModel, deleteModel, saveConfig, listConfigs, deleteConfig,
};
