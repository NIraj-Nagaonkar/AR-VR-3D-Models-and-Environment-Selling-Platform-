const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    orderType: {
      type: String,
      enum: ["catalog", "custom_request"],
      default: "catalog",
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
    },
    request: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Request",
    },
    title: {
      type: String,
      required: [true, "Order title is required"],
      trim: true,
    },
    category: {
      type: String,
      default: "3D Model",
    },
    targetPlatform: {
      type: String,
      default: "",
    },
    previewUrl: {
      type: String,
      default: "",
    },
    mediaType: {
      type: String,
      enum: ["image", "video", "model"],
      default: "image",
    },
    amount: {
      type: Number,
      min: 0,
      default: 0,
    },
    amountPaise: {
      type: Number,
      min: 0,
      default: 0,
      validate: {
        validator: (v) => Number.isSafeInteger(v) && v >= 0,
        message: "amountPaise must be a non-negative integer",
      },
    },
    quantity: {
      type: Number,
      min: 1,
      default: 1,
    },
    status: {
      type: String,
      enum: ["Placed", "Processing", "Completed", "Delivered", "Cancelled"],
      default: "Placed",
    },
    paymentStatus: {
      type: String,
      enum: ["Unpaid", "Paid", "Refunded"],
      default: "Unpaid",
    },
    paymentId: {
      type: String,
      default: "",
    },
    transactionId: {
      type: String,
      default: "",
    },
    notes: {
      type: String,
      default: "",
    },
    delivery: {
      fileId: { type: String, default: "" },
      fileName: { type: String, default: "" },
      fileSize: { type: Number, default: 0 },
      mimeType: { type: String, default: "" },
      externalUrl: { type: String, default: "" },
      note: { type: String, default: "" },
      deliveredAt: { type: Date },
      deliveredBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    },
  },
  { timestamps: true }
);

orderSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Order", orderSchema);
