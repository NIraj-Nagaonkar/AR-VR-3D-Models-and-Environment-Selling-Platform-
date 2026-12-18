const mongoose = require("mongoose");

/**
 * WorkshopModel — one interactive 3D model shown in the Workshop explorer.
 *
 * The heavy .glb binary lives in its own private GridFS bucket ("workshop"), never in
 * the public "media" bucket, so it can only be streamed by logged-in users through
 * GET /api/workshop/:id/file.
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

const workshopModelSchema = new mongoose.Schema(
  {
    title:       { type: String, required: [true, "Title is required"], trim: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 4000 },
    status:      { type: String, enum: ["draft", "published"], default: "draft" },

    // Binary storage (GridFS "workshop" bucket)
    fileId:   { type: String, required: true },
    fileName: { type: String, default: "model.glb" },
    fileSize: { type: Number, default: 0 },

    thumbnailUrl: { type: String, default: "" },    // optional (e.g. /api/media/<id> image)
    productId:    { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
    source:       { type: String, enum: ["upload", "agent"], default: "upload" },

    config: {
      units:         { type: String, enum: ["m", "cm", "mm"], default: "m" }, // what 1 GLB unit means
      globalPresets: { type: [String], default: [] },
      components:    { type: [componentSchema], default: [] },
      steps:         { type: [stepSchema], default: [] },
    },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

workshopModelSchema.index({ status: 1, createdAt: -1 });
workshopModelSchema.index({ title: "text", description: "text" });

module.exports = mongoose.model("WorkshopModel", workshopModelSchema);
