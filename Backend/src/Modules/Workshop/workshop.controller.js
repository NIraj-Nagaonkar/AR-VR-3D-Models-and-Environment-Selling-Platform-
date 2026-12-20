const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");
const mongoose = require("mongoose");
const WorkshopModel = require("./workshop.model");
const WorkshopConfig = require("./workshopConfig.model");
const Artifact = require("../Agent/artifact.model");
const { toWebGlb } = require("./converter");
const needle = require("./needle");

// ── Storage helpers (private GridFS bucket) ──────────────────────────────────
const BUCKET_NAME = "workshop";
const HEX = /^#[0-9a-fA-F]{6}$/;
const EFFECT_TYPES = new Set(["windSnow", "snow", "rain", "fire", "smoke", "sparks", "mist", "dust", "bubbles", "sparkles", "ocean"]);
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

const ownedFilter = (req, extra = {}) => ({ ...extra, createdBy: req.user._id });
const safeName = (name) => `${Date.now()}-${path.basename(name || "model.glb").replace(/[^\w.-]/g, "_")}`;
const SAFE_THUMB_DATA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
function cleanThumbnail(v) {
  if (typeof v !== "string") return "";
  const t = v.trim();
  if (!t) return "";
  if (SAFE_THUMB_DATA.test(t) && t.length <= 200000) return t;
  if (t.length <= 500 && /^\/api\/media\/[a-fA-F0-9]{24}$/.test(t)) return t;
  return "";
}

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

  const effects = (Array.isArray(raw.effects) ? raw.effects : []).slice(0, 30)
    .filter((e) => e && EFFECT_TYPES.has(e.type))
    .map((e) => ({
      type: e.type,
      attachTo: str(e.attachTo, 200) || "scene",
      color: HEX.test(e.color) ? e.color : undefined,
      size: Math.min(5, Math.max(0.1, Number(e.size) || 1)),
      amount: Math.min(5, Math.max(0.1, Number(e.amount) || 1)),
      speed: Number.isFinite(Number(e.speed)) && e.speed !== null && e.speed !== "" ? Math.min(5, Math.max(0, Number(e.speed))) : 1,
      enabled: e.enabled !== false,
    }));

  const num = (v, min, max, def) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Math.min(max, Math.max(min, Number(v))) : def);
  const t = raw.transform && typeof raw.transform === "object" ? raw.transform : {};
  const sc = raw.scene && typeof raw.scene === "object" ? raw.scene : {};
  const cam = raw.camera && typeof raw.camera === "object" ? raw.camera : {};
  const rot = vec3(t.rotation);

  return {
    units: ["m", "cm", "mm"].includes(raw.units) ? raw.units : "m",
    globalPresets: colors(raw.globalPresets),
    components,
    steps,
    effects,
    transform: {
      rotation: rot ? rot.map((d) => Math.max(-360, Math.min(360, d))) : undefined,
      scale: num(t.scale, 0.0001, 10000, 1),
    },
    scene: {
      background: ["auto", "studio", "sky", "dark", "custom"].includes(sc.background) ? sc.background : "auto",
      color: HEX.test(sc.color) ? sc.color : undefined,
      exposure: num(sc.exposure, 0.2, 3, 1),
      ground: sc.ground !== false,
    },
    camera: {
      dir: vec3(cam.dir),
      zoom: num(cam.zoom, 0.1, 10, 1),
    },
    defaultState: raw.defaultState ? cleanState(raw.defaultState) : undefined,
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
    kind: o.kind || "glb",
    build: o.kind === "needle-build" ? { files: o.build?.files || 0, size: o.build?.size || 0 } : undefined,
    config: o.config,
    fileUrl: o.kind === "needle-build" ? null : `/api/workshop/${o._id}/file`,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

// ── Models ────────────────────────────────────────────────────────────────────

// @route GET /api/workshop        (logged in) — strictly the current user's own models
const listModels = async (req, res, next) => {
  try {
    const filter = ownedFilter(req);
    if (req.query.search) filter.$text = { $search: str(req.query.search, 100) };
    const models = await WorkshopModel.find(filter).sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, models: models.map(toPublic) });
  } catch (err) { next(err); }
};

// @route GET /api/workshop/:id    (logged in, owner only)
const getModel = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOne(ownedFilter(req, { _id: req.params.id }));
    if (!m) return notFound(res);
    res.json({ success: true, model: toPublic(m) });
  } catch (err) { next(err); }
};

// @route GET /api/workshop/:id/file   (logged in, owner only) — streams the .glb
const streamModelFile = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOne(ownedFilter(req, { _id: req.params.id }));
    if (!m) return notFound(res);
    await sendGlb(m, res, next);
  } catch (err) { next(err); }
};

async function sendGlb(m, res, next) {
  if (!m.fileId) return notFound(res, "Model file");
  const files = await bucket().find({ _id: new mongoose.Types.ObjectId(m.fileId) }).toArray();
  if (!files.length) return notFound(res, "Model file");

  res.setHeader("Content-Type", "model/gltf-binary");
  res.setHeader("Content-Length", files[0].length);
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("Content-Disposition", `inline; filename="${m.fileName.replace(/[^\w.-]/g, "_")}"`);
  const stream = bucket().openDownloadStream(files[0]._id);
  stream.on("error", next);
  stream.pipe(res);
}

/**
 * Turn an uploaded file into Workshop content:
 *   .zip                       → Needle web build (unzipped to uploads/workshop-builds/<id>/)
 *   .glb exported by Needle    → kept byte-for-byte (its NEEDLE_* data must not be re-optimised)
 *   .glb / .fbx / .unitypackage → converted + optimised for the Workshop viewer
 */
async function prepareUpload(file, id, body = {}) {
  const ext = path.extname(file.originalname || "").toLowerCase();
  if (ext === ".zip" || (ext !== ".unitypackage" && needle.isZip(file.buffer))) {
    const build = await needle.extractBuild(file.buffer, id);
    return { kind: "needle-build", build, notes: build.notes, source: "needle" };
  }
  if (isGlb(file.buffer) && (needle.isNeedleGlb(file.buffer) || body.engine === "needle")) {
    return {
      kind: "needle-glb",
      glb: file.buffer,
      notes: ["Needle Engine scene: kept exactly as exported, so its animations, particles and components keep working."],
      source: "needle",
    };
  }
  const { glb, notes, source } = await toWebGlb(file.buffer, file.originalname, { optimize: body.optimize !== "false" });
  if (!isGlb(glb)) {
    const e = new Error("That file could not be turned into a valid .glb model.");
    e.status = 400; e.code = "VALIDATION_FAILED";
    throw e;
  }
  return { kind: "glb", glb, notes, source: source === "glb" ? "upload" : source };
}

// @route POST /api/workshop   (logged in) — private to req.user._id
// multipart: file (.glb/.fbx/.unitypackage/.zip), title, description, config(JSON), optimize
const createModel = async (req, res, next) => {
  try {
    if (!req.file) return invalid(res, "Please choose a .glb, .fbx, .unitypackage or Needle build .zip to upload.");
    const title = str(req.body.title, 120) || path.parse(req.file.originalname).name;

    const id = new mongoose.Types.ObjectId();
    const prep = await prepareUpload(req.file, id, req.body);
    let fileId, name = req.file.originalname;
    if (prep.glb) {
      name = safeName(path.parse(req.file.originalname).name + ".glb");
      fileId = await saveBuffer(prep.glb, name, req.user._id);
    }
    try {
      const model = await WorkshopModel.create({
        _id: id,
        title,
        description: str(req.body.description, 4000),
        status: "draft", // strictly private to the owning account
        kind: prep.kind,
        build: prep.build ? { entry: prep.build.entry, files: prep.build.files, size: prep.build.size } : undefined,
        fileId,
        fileName: name,
        fileSize: prep.glb ? prep.glb.length : prep.build.size,
        thumbnailUrl: cleanThumbnail(req.body.thumbnailUrl),
        config: cleanConfig(req.body.config) || {},
        source: prep.source,
        createdBy: req.user._id,
      });
      res.status(201).json({ success: true, message: "Model added to your Workshop", notes: prep.notes, model: toPublic(model) });
    } catch (err) {
      if (prep.kind === "needle-build") await needle.removeBuild(id);
      if (fileId) await deleteFile(fileId);
      throw err;
    }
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

    const raw = await fs.promises.readFile(art.filePath);
    if (!isGlb(raw)) return invalid(res, "The agent artifact is not a valid .glb file.");
    const { glb: buffer, notes } = await toWebGlb(raw, art.fileName || "agent.glb");

    const name = safeName(art.fileName || "agent-model.glb");
    const fileId = await saveBuffer(buffer, name, req.user._id);
    const model = await WorkshopModel.create({
      title: str(req.body.title, 120) || path.parse(art.fileName || "Agent model").name,
      description: str(req.body.description, 4000),
      status: "draft", // private to this admin's account
      fileId,
      fileName: name,
      fileSize: buffer.length,
      config: cleanConfig(req.body.config) || {},
      source: "agent",
      createdBy: req.user._id,
    });
    res.status(201).json({ success: true, message: "Agent model added to your Workshop", notes, model: toPublic(model) });
  } catch (err) { next(err); }
};

// @route PUT /api/workshop/:id   (owner only) — title/description/thumbnail/productId/config
const updateModel = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOne(ownedFilter(req, { _id: req.params.id }));
    if (!m) return notFound(res);

    const b = req.body || {};
    if (b.title !== undefined) {
      const t = str(b.title, 120);
      if (!t) return invalid(res, "Title cannot be empty.");
      m.title = t;
    }
    if (b.description !== undefined) m.description = str(b.description, 4000);
    m.status = "draft"; // always private to owner
    if (b.thumbnailUrl !== undefined) m.thumbnailUrl = cleanThumbnail(b.thumbnailUrl);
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

// @route PUT /api/workshop/:id/file   (owner only) — replace the 3D file, keep every setting
const replaceModelFile = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOne(ownedFilter(req, { _id: req.params.id }));
    if (!m) return notFound(res);
    if (!req.file) return invalid(res, "Please choose a .glb, .fbx, .unitypackage or Needle build .zip.");
    const prep = await prepareUpload(req.file, m._id, req.body);
    const oldFile = m.fileId, oldKind = m.kind;
    if (prep.glb) {
      const name = safeName(path.parse(req.file.originalname).name + ".glb");
      m.fileId = await saveBuffer(prep.glb, name, req.user._id);
      m.fileName = name;
      m.fileSize = prep.glb.length;
      m.build = undefined;
    } else {
      m.fileId = undefined;
      m.fileName = req.file.originalname;
      m.fileSize = prep.build.size;
      m.build = { entry: prep.build.entry, files: prep.build.files, size: prep.build.size };
    }
    m.kind = prep.kind;
    m.source = prep.source;
    await m.save();
    if (oldFile && oldFile !== m.fileId) await deleteFile(oldFile);
    if (oldKind === "needle-build" && prep.kind !== "needle-build") await needle.removeBuild(m._id);
    res.json({ success: true, message: "Model file replaced — settings kept", notes: prep.notes, model: toPublic(m) });
  } catch (err) { next(err); }
};

// @route DELETE /api/workshop/:id   (owner only)
const deleteModel = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOneAndDelete(ownedFilter(req, { _id: req.params.id }));
    if (!m) return notFound(res);
    await deleteFile(m.fileId);
    if (m.kind === "needle-build") await needle.removeBuild(m._id);
    await WorkshopConfig.deleteMany({ modelId: m._id });
    res.json({ success: true, message: "Model removed from your Workshop" });
  } catch (err) { next(err); }
};

// ── Needle Engine: view tickets + serving ────────────────────────────────────

// @route GET /api/workshop/:id/view-ticket   (logged in, owner only)
// <needle-engine> and iframes can't send the login header, so the page asks for a short-lived ticket
// and puts it in the URL path (relative links inside a Needle build keep it automatically).
const getViewTicket = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOne(ownedFilter(req, { _id: req.params.id })).select("kind build");
    if (!m) return notFound(res);
    const t = needle.issueTicket(m._id);
    const base = `/api/workshop/${m._id}/t/${t}`;
    res.json({
      success: true,
      kind: m.kind || "glb",
      expiresInHours: needle.TICKET_HOURS,
      fileUrl: m.kind === "needle-build" ? null : `${base}/model.glb`,
      buildUrl: m.kind === "needle-build" ? `${base}/build/${m.build?.entry || "index.html"}` : null,
    });
  } catch (err) { next(err); }
};

async function modelForTicket(req, res) {
  if (!mongoose.Types.ObjectId.isValid(req.params.id) || !needle.verifyTicket(req.params.ticket, req.params.id)) {
    res.status(403).json({ success: false, code: "TICKET_INVALID", message: "This view link has expired. Reload the Workshop page." });
    return null;
  }
  const m = await WorkshopModel.findById(req.params.id);
  if (!m) { notFound(res); return null; }
  return m;
}

// @route GET /api/workshop/:id/t/:ticket/model.glb   (ticket)
const streamTicketFile = async (req, res, next) => {
  try {
    const m = await modelForTicket(req, res);
    if (!m) return;
    res.setHeader("Access-Control-Allow-Origin", "*"); // the glb holds no secrets beyond the ticket itself
    await sendGlb(m, res, next);
  } catch (err) { next(err); }
};

// @route GET /api/workshop/:id/t/:ticket/build/*   (ticket) — files of a Needle web build
const serveBuild = async (req, res, next) => {
  try {
    const m = await modelForTicket(req, res);
    if (!m) return;
    if (m.kind !== "needle-build") return notFound(res, "Build");
    const rel = req.params[0] || m.build?.entry || "index.html";
    const file = needle.resolveBuildFile(m._id, rel);
    if (!file) return notFound(res, "File");
    let stat;
    try { stat = await fs.promises.stat(file); } catch { return notFound(res, "File"); }
    if (stat.isDirectory()) return res.redirect(`${req.baseUrl}${req.path.replace(/\/?$/, "/")}index.html`);

    res.setHeader("Content-Security-Policy", needle.NEEDLE_CSP);
    res.setHeader("Cache-Control", /\.html?$/i.test(file) ? "no-store" : "private, max-age=86400");
    res.setHeader("Permissions-Policy", "xr-spatial-tracking=(self), camera=(self), gyroscope=(self), accelerometer=(self)");
    if (/\.html?$/i.test(file)) {
      // Builds made with root paths ("/assets/x.js") would escape the ticket folder — make them relative
      let html = await fs.promises.readFile(file, "utf8");
      html = html.replace(/(\s(?:src|href)=["'])\/(?!\/)/gi, "$1./");
      res.type("html").send(html);
      return;
    }
    if (/\.wasm$/i.test(file)) res.type("application/wasm");
    if (/\.glb$/i.test(file)) res.type("model/gltf-binary");
    res.sendFile(file);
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

// @route POST /api/workshop/:id/configs   (logged in, model owner only)
const saveConfig = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOne(ownedFilter(req, { _id: req.params.id })).select("_id");
    if (!m) return notFound(res);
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

// @route GET /api/workshop/:id/configs   (logged in, strictly own configs on own model)
const listConfigs = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return notFound(res);
    const m = await WorkshopModel.findOne(ownedFilter(req, { _id: req.params.id })).select("_id");
    if (!m) return notFound(res);
    const items = await WorkshopConfig.find({ modelId: m._id, userId: req.user._id }).sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, configs: items.map((c) => c.toObject({ flattenMaps: true })) });
  } catch (err) { next(err); }
};

// @route DELETE /api/workshop/configs/:configId   (owner only)
const deleteConfig = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.configId)) return notFound(res, "Configuration");
    const c = await WorkshopConfig.findOneAndDelete({ _id: req.params.configId, userId: req.user._id });
    if (!c) return notFound(res, "Configuration");
    res.json({ success: true, message: "Configuration deleted" });
  } catch (err) { next(err); }
};

module.exports = {
  listModels, getModel, streamModelFile, createModel, listAgentArtifacts, importFromArtifact,
  updateModel, replaceModelFile, deleteModel, saveConfig, listConfigs, deleteConfig,
  getViewTicket, streamTicketFile, serveBuild,
};
