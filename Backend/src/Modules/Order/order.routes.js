const express = require("express");
const path = require("path");
const multer = require("multer");
const router = express.Router();
const { authenticate, requireRole } = require("../../middleware/authenticate");
const {
  createOrder,
  checkoutCart,
  getMyOrders,
  getOrders,
  deliverOrder,
  downloadDelivery,
  updateOrderStatus,
} = require("./order.controller");

const ALLOWED_DELIVERY_EXT = new Set([
  ".glb", ".gltf", ".fbx", ".obj", ".usdz", ".stl", ".dae", ".blend", ".unitypackage",
  ".zip", ".rar", ".7z", ".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".mov", ".pdf",
]);

const uploadDelivery = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED_DELIVERY_EXT.has(ext)) return cb(null, true);
    cb(new Error(`Unsupported deliverable file type "${ext}". Allowed: ${[...ALLOWED_DELIVERY_EXT].join(", ")}`));
  },
});

router.post("/",                              authenticate,                       createOrder);
router.post("/checkout",                      authenticate,                       checkoutCart);
router.get("/mine",                           authenticate,                       getMyOrders);
router.get("/",                               authenticate, requireRole("admin"), getOrders);
router.post("/:identifier/deliver",           authenticate, requireRole("admin"), uploadDelivery.single("modelFile"), deliverOrder);
router.get("/:identifier/delivery/download",  authenticate,                       downloadDelivery);
router.patch("/:id/status",                   authenticate, requireRole("admin"), updateOrderStatus);

module.exports = router;
