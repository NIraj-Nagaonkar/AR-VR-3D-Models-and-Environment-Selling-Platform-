const mongoose = require("mongoose");

/**
 * WorkshopModel — one interactive 3D model stored privately inside a user's Workshop.
 *
 * Each model is strictly isolated to its owner (`createdBy`): regular users cannot
 * see an admin's models, admins cannot see a user's models, and no account can access
 * another account's files, settings, or saved configurations.
 *
 * The heavy .glb binary lives in its own private GridFS bucket ("workshop"), never in
 * the public "media" bucket, so it can only be streamed by its owner through
 * GET /api/workshop/:id/file (or a short-lived view ticket for Needle Engine).
 *
 * Everything the viewer needs to know about a model (part names, descriptions, specs,
 * allowed colours, exploded-view offsets, guided steps) is stored as data in `config`,
 * so one viewer works for every model — no per-model code.
 */

const componentSchema = new mongoose.Schema(
  {
    nodeName:     { type: String, required: true, trim: true }, // exact mesh/node name inside the GLB
    displayName:  { type: String, default: "", trim: true },
    description:  { type: String, default: "" },
    specs:        { type: Map, of: String, default: {} },        // e.g. { Material: "Aluminium", Weight: "1.2 kg" }
    colorPresets: { type: [String], default: [] },               // hex colours, e.g. ["#ef4444", "#111827"]
    hideable:     { type: Boolean, default: true },
    explodeOffset:{ type: [Number], default: undefined },        // optional [x, y, z] in model units
  },
  { _id: false }
);

const stepSchema = new mongoose.Schema(
  {
    title:     { type: String, required: true, trim: true },
    text:      { type: String, default: "" },
    highlight: { type: [String], default: [] },   // nodeNames to highlight
    explode:   { type: Number, min: 0, max: 1, default: 0 },
    camera:    { type: [Number], default: undefined }, // optional [x, y, z] direction from the model centre
  },
  { _id: false }
);

const effectSchema = new mongoose.Schema(
  {
    type:     { type: String, required: true },          // windSnow | snow | rain | fire | smoke | sparks | mist | dust | bubbles | sparkles | ocean
    attachTo: { type: String, default: "scene" },        // "scene" or a node name in the GLB
    color:    { type: String },
    size:     { type: Number, default: 1 },
    amount:   { type: Number, default: 1 },
    speed:    { type: Number, default: 1 },
    enabled:  { type: Boolean, default: true },
  },
  { _id: false }
);

const workshopModelSchema = new mongoose.Schema(
  {
    title:       { type: String, required: [true, "Title is required"], trim: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 4000 },
    status:      { type: String, enum: ["draft", "published"], default: "draft" },

    // Binary storage (GridFS "workshop" bucket)
    // What kind of content this is:
    //   glb          — a normal model, played by the Workshop's own viewer (customise, effects, AR/VR)
    //   needle-glb   — a Needle Engine scene .glb, played with the <needle-engine> web component
    //   needle-build — a whole Needle Engine web build (zip), served as-is (custom scripts run too)
    kind:     { type: String, enum: ["glb", "needle-glb", "needle-build"], default: "glb" },
    build: {                                       // only for needle-build (files live in uploads/workshop-builds/<id>/)
      entry: { type: String, default: "index.html" },
      files: { type: Number, default: 0 },
      size:  { type: Number, default: 0 },
    },

    fileId:   { type: String, required: function () { return this.kind !== "needle-build"; } },
    fileName: { type: String, default: "model.glb" },
    fileSize: { type: Number, default: 0 },

    thumbnailUrl: { type: String, default: "" },    // optional (e.g. /api/media/<id> image)
    productId:    { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
    source:       { type: String, enum: ["upload", "agent", "fbx", "unitypackage", "needle"], default: "upload" },

    config: {
      units:         { type: String, enum: ["m", "cm", "mm"], default: "m" }, // what 1 GLB unit means
      globalPresets: { type: [String], default: [] },
      components:    { type: [componentSchema], default: [] },
      steps:         { type: [stepSchema], default: [] },
      effects:       { type: [effectSchema], default: [] },  // live particle effects (see Front-end/Customer/workshop/effects.js)
      // Per-model setup, adjusted by admins in the Workshop "Setup" tab
      transform: {                                  // fixes for models exported sideways / at the wrong size
        rotation: { type: [Number], default: undefined },  // [x, y, z] degrees
        scale:    { type: Number, default: 1 },
      },
      scene: {
        background: { type: String, enum: ["auto", "studio", "sky", "dark", "custom"], default: "auto" },
        color:      { type: String },               // for background "custom"
        exposure:   { type: Number, default: 1 },   // brightness
        ground:     { type: Boolean, default: true }, // soft contact shadow under the model
      },
      camera: {                                     // start view
        dir:  { type: [Number], default: undefined },     // direction from the model centre
        zoom: { type: Number, default: 1 },               // 1 = fit the model
      },
      defaultState: { type: mongoose.Schema.Types.Mixed, default: undefined }, // default colours / finishes / hidden parts / explode
    },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

workshopModelSchema.index({ createdBy: 1, createdAt: -1 });
workshopModelSchema.index({ status: 1, createdAt: -1 });
workshopModelSchema.index({ title: "text", description: "text" });

module.exports = mongoose.model("WorkshopModel", workshopModelSchema);
