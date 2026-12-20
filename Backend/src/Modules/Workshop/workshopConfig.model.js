const mongoose = require("mongoose");

/**
 * WorkshopConfig — a configuration saved privately by a user for one of their own
 * Workshop models (chosen colours, finishes, hidden parts, explode amount).
 * Strictly scoped to `userId` — no other user or admin can view or delete it.
 */
const workshopConfigSchema = new mongoose.Schema(
  {
    modelId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkshopModel", required: true, index: true },
    userId:  { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name:    { type: String, required: true, trim: true, maxlength: 80 },
    note:    { type: String, default: "", maxlength: 1000 },
    state: {
      colors:   { type: Map, of: String, default: {} },   // nodeName -> "#rrggbb"
      finishes: { type: Map, of: String, default: {} },   // nodeName -> "matte" | "satin" | "gloss" | "metal"
      hidden:   { type: [String], default: [] },
      explode:  { type: Number, min: 0, max: 1, default: 0 },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("WorkshopConfig", workshopConfigSchema);
