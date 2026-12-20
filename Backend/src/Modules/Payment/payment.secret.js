const crypto = require("crypto");

/**
 * Shared HMAC secret and signature helpers for Payment and Order modules.
 * Fails loudly when required environment secrets are missing — never falls back
 * to hardcoded strings or JWT_SECRET.
 */
const MIN_SECRET_LENGTH = 16;

function getHmacSecret() {
  const secret = String(process.env.PAYMENT_HMAC_SECRET || "").trim();
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`PAYMENT_HMAC_SECRET must be set and at least ${MIN_SECRET_LENGTH} characters long.`);
  }
  return secret;
}

function getWebhookSecret() {
  const secret = String(process.env.PAYMENT_WEBHOOK_SECRET || "").trim();
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`PAYMENT_WEBHOOK_SECRET must be set and at least ${MIN_SECRET_LENGTH} characters long.`);
  }
  return secret;
}

function signIntent({ paymentId, userId, amount, currency = "INR" }) {
  const payload = `${paymentId}|${userId}|${Number(amount).toFixed(2)}|${currency}`;
  return crypto.createHmac("sha256", getHmacSecret()).update(payload).digest("hex");
}

function computeHmacHex(rawData, secret) {
  return crypto.createHmac("sha256", secret).update(rawData).digest("hex");
}

function verifySignatureHex(expectedHex, providedHex) {
  if (!expectedHex || !providedHex || typeof providedHex !== "string") return false;
  const a = Buffer.from(expectedHex, "utf8");
  const b = Buffer.from(providedHex.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  getHmacSecret,
  getWebhookSecret,
  signIntent,
  computeHmacHex,
  verifySignatureHex,
};
