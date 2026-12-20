const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const { authenticate, requireRole } = require("../../middleware/authenticate");
const {
  createPaymentIntent,
  verifyAndCapturePayment,
  gatewayWebhook,
  getMyPayments,
  getPaymentDetails,
  getAllPayments,
  refundPayment,
} = require("./payment.controller");

const paymentMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: "RATE_LIMIT", message: "Too many payment attempts. Please wait a moment." },
});

router.post("/create-intent",     authenticate,                       paymentMutationLimiter, createPaymentIntent);
router.post("/verify",            authenticate,                       paymentMutationLimiter, verifyAndCapturePayment);
router.post("/webhook",           express.raw({ type: "application/json", limit: "1mb" }), paymentMutationLimiter, gatewayWebhook);
router.get("/mine",               authenticate,                                               getMyPayments);
router.get("/",                   authenticate, requireRole("admin"),                         getAllPayments);
router.get("/:paymentId",         authenticate,                                               getPaymentDetails);
router.post("/:paymentId/refund", authenticate, requireRole("admin"), paymentMutationLimiter, refundPayment);

module.exports = router;
