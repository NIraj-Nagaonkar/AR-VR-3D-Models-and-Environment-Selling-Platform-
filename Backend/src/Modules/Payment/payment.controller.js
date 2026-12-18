const crypto = require("crypto");
const mongoose = require("mongoose");
const Order = require("../Order/order.model");
const Product = require("../Product/product.model");
const { generateCode } = require("../Order/order.controller");
const { getMySQLPool } = require("../../config/mysql");

const INTENT_TTL_MINUTES = 15;
const ALLOWED_METHODS = new Set(["card", "upi", "netbanking", "free"]);
const ALLOWED_BANKS = new Set(["HDFC", "ICICI", "SBI", "AXIS", "KOTAK", "YES", "OTHER"]);

function getHmacSecret() {
  return process.env.PAYMENT_HMAC_SECRET || process.env.JWT_SECRET;
}

function signIntent({ paymentId, userId, amount, currency = "INR" }) {
  const payload = `${paymentId}|${userId}|${Number(amount).toFixed(2)}|${currency}`;
  return crypto.createHmac("sha256", getHmacSecret()).update(payload).digest("hex");
}

function verifyIntentSignature(expectedHex, providedHex) {
  if (!expectedHex || !providedHex || typeof providedHex !== "string") return false;
  const a = Buffer.from(expectedHex, "utf8");
  const b = Buffer.from(providedHex.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function luhnValid(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function detectCardBrand(digits) {
  if (/^4/.test(digits)) return "VISA";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "MASTERCARD";
  if (/^(60|65|81|82)/.test(digits)) return "RUPAY";
  if (/^3[47]/.test(digits)) return "AMEX";
  return "CARD";
}

function validateAndMaskDetails(method, rawDetails = {}, amount = 0) {
  if (amount === 0) {
    return {
      ok: true,
      effectiveMethod: "free",
      maskedAccount: "Free Showcase Order",
      cardBrand: null,
      bankCode: null,
    };
  }

  if (!ALLOWED_METHODS.has(method) || method === "free") {
    return { ok: false, code: "INVALID_METHOD", message: "Select a valid payment method (card, upi, or netbanking)." };
  }

  if (method === "card") {
    const digits = String(rawDetails.cardNumber || "").replace(/\D/g, "");
    const expiry = String(rawDetails.expiry || "").trim();
    const cvv = String(rawDetails.cvv || "").replace(/\D/g, "");

    if (digits.length < 13 || digits.length > 19 || !luhnValid(digits)) {
      return { ok: false, code: "INVALID_CARD", message: "Enter a valid card number." };
    }

    const expMatch = expiry.match(/^(\d{2})\s*\/\s*(\d{2}|\d{4})$/);
    if (!expMatch) {
      return { ok: false, code: "INVALID_EXPIRY", message: "Card expiry must be in MM/YY format." };
    }
    const expMonth = parseInt(expMatch[1], 10);
    let expYear = parseInt(expMatch[2], 10);
    if (expYear < 100) expYear += 2000;
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;
    if (expMonth < 1 || expMonth > 12 || expYear < curYear || (expYear === curYear && expMonth < curMonth)) {
      return { ok: false, code: "CARD_EXPIRED", message: "Card has expired." };
    }

    if (cvv.length < 3 || cvv.length > 4) {
      return { ok: false, code: "INVALID_CVV", message: "Enter a valid 3 or 4 digit CVV." };
    }

    const brand = detectCardBrand(digits);
    const last4 = digits.slice(-4);
    return {
      ok: true,
      effectiveMethod: "card",
      maskedAccount: `${brand} •••• ${last4}`,
      cardBrand: brand,
      bankCode: null,
    };
  }

  if (method === "upi") {
    const vpa = String(rawDetails.upiId || "").trim().toLowerCase();
    const match = vpa.match(/^([a-z0-9._\-]{2,})@([a-z0-9]{2,})$/);
    if (!match) {
      return { ok: false, code: "INVALID_UPI", message: "Enter a valid UPI ID (e.g. name@bank)." };
    }
    const maskedUser = match[1].slice(0, 2) + "***";
    return {
      ok: true,
      effectiveMethod: "upi",
      maskedAccount: `${maskedUser}@${match[2]}`,
      cardBrand: null,
      bankCode: null,
    };
  }

  if (method === "netbanking") {
    const bank = String(rawDetails.bankCode || "OTHER").trim().toUpperCase();
    if (!ALLOWED_BANKS.has(bank)) {
      return { ok: false, code: "UNSUPPORTED_BANK", message: "Unsupported bank selection." };
    }
    return {
      ok: true,
      effectiveMethod: "netbanking",
      maskedAccount: `NetBanking (${bank})`,
      cardBrand: null,
      bankCode: bank,
    };
  }

  return { ok: false, code: "INVALID_METHOD", message: "Unsupported payment method." };
}

function getPoolOrFail(res) {
  const pool = getMySQLPool();
  if (!pool) {
    res.status(503).json({
      success: false,
      code: "PAYMENT_DB_UNAVAILABLE",
      message: "MySQL payment database (ar_vr_payment) is not connected. Verify MYSQL_USER and MYSQL_PASSWORD in .env.",
    });
    return null;
  }
  return pool;
}

function sanitizeUa(req) {
  return String(req.headers["user-agent"] || "").slice(0, 255);
}

// @route  POST /api/payments/create-intent   (authenticated customer/admin)
// @desc   1. Creates PENDING payment_intents row + payment_intent_items lines + audit log
const createPaymentIntent = async (req, res, next) => {
  const pool = getPoolOrFail(res);
  if (!pool) return;

  let conn;
  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const rawOrderIds = Array.isArray(req.body?.orderIds) ? req.body.orderIds : [];

    let mode = "cart";
    let snapshot = null;
    let intentItems = [];
    let totalAmount = 0;

    if (rawItems.length > 0) {
      if (rawItems.length > 50) {
        return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Too many items in cart." });
      }
      const normalized = [];
      for (const entry of rawItems) {
        const productId = String(entry?.productId || "").trim();
        const qty = Math.min(Math.max(parseInt(entry?.qty, 10) || 1, 1), 99);
        if (!mongoose.Types.ObjectId.isValid(productId)) {
          return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Invalid productId in cart." });
        }
        normalized.push({ productId, qty });
      }

      const uniqueIds = [...new Set(normalized.map((i) => i.productId))];
      const products = await Product.find({ _id: { $in: uniqueIds }, status: "published" });
      const productMap = new Map(products.map((p) => [String(p._id), p]));

      if (productMap.size !== uniqueIds.length) {
        return res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: "One or more selected models are unavailable.",
        });
      }

      const lineItems = normalized.map(({ productId, qty }, idx) => {
        const p = productMap.get(productId);
        const unitPrice = typeof p.price === "number" ? p.price : 0;
        const lineAmount = Number((unitPrice * qty).toFixed(2));
        totalAmount += lineAmount;
        intentItems.push({
          lineNo: idx + 1,
          itemType: "product",
          productId: String(p._id),
          orderId: null,
          title: String(p.title || "3D Model").slice(0, 200),
          category: String(p.category || "3D Model").slice(0, 80),
          quantity: qty,
          unitPrice,
          lineAmount,
        });
        return {
          lineNo: idx + 1,
          productId: String(p._id),
          title: p.title,
          category: p.category || "3D Model",
          previewUrl: p.previewUrl || p.thumbnailUrl || "",
          mediaType: p.mediaType || "image",
          qty,
          unitPrice,
          amount: lineAmount,
        };
      });
      mode = "cart";
      snapshot = { mode: "cart", lineItems };
    } else if (rawOrderIds.length > 0) {
      const cleanIds = [...new Set(rawOrderIds.map((id) => String(id || "").trim().toUpperCase()).filter(Boolean))];
      const orders = await Order.find({
        user: req.user._id,
        orderId: { $in: cleanIds },
        status: { $ne: "Cancelled" },
      });

      if (orders.length !== cleanIds.length) {
        return res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: "One or more orders were not found.",
        });
      }

      const unpaid = orders.filter((o) => o.paymentStatus !== "Paid");
      if (unpaid.length === 0) {
        return res.status(400).json({
          success: false,
          code: "VALIDATION_FAILED",
          message: "Selected order(s) are already paid.",
        });
      }

      const existingOrders = unpaid.map((o, idx) => {
        const qty = Math.max(1, parseInt(o.quantity, 10) || 1);
        const amt = Number((typeof o.amount === "number" ? o.amount : 0).toFixed(2));
        const unitPrice = Number((amt / qty).toFixed(2));
        totalAmount += amt;
        intentItems.push({
          lineNo: idx + 1,
          itemType: "order",
          productId: o.product ? String(o.product) : null,
          orderId: o.orderId,
          title: String(o.title || o.orderId).slice(0, 200),
          category: String(o.category || "3D Model").slice(0, 80),
          quantity: qty,
          unitPrice,
          lineAmount: amt,
        });
        return {
          lineNo: idx + 1,
          mongoOrderId: String(o._id),
          orderId: o.orderId,
          title: o.title,
          amount: amt,
          quantity: qty,
        };
      });
      mode = "orders";
      snapshot = { mode: "orders", existingOrders };
    } else {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Provide cart items or orderIds to initialize payment.",
      });
    }

    totalAmount = Number(totalAmount.toFixed(2));
    const paymentId = generateCode("PAY");
    const userId = String(req.user._id);
    const actorRole = req.user.role === "admin" ? "admin" : "customer";
    const currency = "INR";
    const signatureToken = signIntent({ paymentId, userId, amount: totalAmount, currency });
    const expiresAt = new Date(Date.now() + INTENT_TTL_MINUTES * 60 * 1000);

    conn = await pool.getConnection();
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO payment_intents
       (payment_id, user_id, user_email, mode, amount, amount_captured, amount_refunded, currency, item_count, order_refs_json, signature_token, status, attempt_count, max_attempts, client_ip, expires_at)
       VALUES (?, ?, ?, ?, ?, 0.00, 0.00, ?, ?, ?, ?, 'PENDING', 0, 3, ?, ?)`,
      [
        paymentId,
        userId,
        req.user.email,
        mode,
        totalAmount,
        currency,
        intentItems.length,
        JSON.stringify(snapshot),
        signatureToken,
        String(req.ip || "").slice(0, 64),
        expiresAt,
      ]
    );

    for (const item of intentItems) {
      await conn.query(
        `INSERT INTO payment_intent_items
         (payment_id, line_no, item_type, product_id, order_id, title, category, quantity, unit_price, line_amount)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          paymentId,
          item.lineNo,
          item.itemType,
          item.productId,
          item.orderId,
          item.title,
          item.category,
          item.quantity,
          item.unitPrice,
          item.lineAmount,
        ]
      );
    }

    await conn.query(
      `INSERT INTO payment_audit_logs
       (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
       VALUES (?, ?, ?, 'INTENT_CREATED', NULL, 'PENDING', ?, ?)`,
      [
        paymentId,
        userId,
        actorRole,
        `Created ${mode} intent (${intentItems.length} item${intentItems.length === 1 ? "" : "s"}) for ₹${totalAmount}`,
        String(req.ip || "").slice(0, 64),
      ]
    );

    await conn.commit();

    res.status(201).json({
      success: true,
      intent: {
        paymentId,
        mode,
        itemCount: intentItems.length,
        amount: totalAmount,
        currency,
        signatureToken,
        expiresAt: expiresAt.toISOString(),
        isFree: totalAmount === 0,
      },
    });
  } catch (err) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(err);
  } finally {
    if (conn) conn.release();
  }
};

// Helper: commit a failed payment_attempt + audit row when validation/signature fails (Flow step 3b)
async function commitFailedAttempt(conn, {
  attemptId,
  paymentId,
  intent,
  attemptNo,
  userId,
  actorRole,
  failureCode,
  failureMessage,
  ipAddress,
}) {
  const maxAttempts = intent.max_attempts || 3;
  const reachedLimit = attemptNo >= maxAttempts;
  const nextIntentStatus = reachedLimit ? "FAILED" : "PENDING";

  await conn.query(
    `UPDATE payment_attempts
     SET status = 'FAILED', failure_code = ?, failure_message = ?, completed_at = NOW()
     WHERE attempt_id = ?`,
    [failureCode, failureMessage.slice(0, 255), attemptId]
  );

  await conn.query(
    `UPDATE payment_intents
     SET attempt_count = ?, status = ?, last_failure_reason = ?
     WHERE payment_id = ?`,
    [attemptNo, nextIntentStatus, failureMessage.slice(0, 255), paymentId]
  );

  await conn.query(
    `INSERT INTO payment_audit_logs
     (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
     VALUES (?, ?, ?, 'PAYMENT_FAILED', ?, ?, ?, ?)`,
    [
      paymentId,
      userId,
      actorRole,
      intent.status,
      nextIntentStatus,
      `${failureCode}: ${failureMessage}`,
      ipAddress,
    ]
  );

  await conn.commit();
}

// @route  POST /api/payments/verify   (authenticated customer/admin)
// @desc   2 & 3a/3b. Logs payment_attempt, verifies HMAC/method, captures payment_transactions atomically
const verifyAndCapturePayment = async (req, res, next) => {
  const pool = getPoolOrFail(res);
  if (!pool) return;

  const paymentId = String(req.body?.paymentId || "").trim().toUpperCase();
  const signatureToken = String(req.body?.signatureToken || "").trim();
  const methodInput = String(req.body?.method || "").trim().toLowerCase();
  const details = req.body?.details || {};
  const idempotencyKey = String(req.body?.idempotencyKey || `${paymentId}-${req.user._id}-${Date.now()}`).trim().slice(0, 80);
  const ipAddress = String(req.ip || "").slice(0, 64);
  const userId = String(req.user._id);
  const actorRole = req.user.role === "admin" ? "admin" : "customer";

  if (!paymentId || !signatureToken) {
    return res.status(400).json({
      success: false,
      code: "VALIDATION_FAILED",
      message: "paymentId and signatureToken are required.",
    });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT * FROM payment_intents WHERE payment_id = ? FOR UPDATE`,
      [paymentId]
    );

    if (!rows || rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Payment intent not found." });
    }

    const intent = rows[0];
    if (intent.user_id !== userId) {
      await conn.rollback();
      return res.status(403).json({ success: false, code: "FORBIDDEN", message: "Unauthorized payment intent access." });
    }

    if (intent.status === "CAPTURED") {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        code: "DUPLICATE_KEY",
        message: "This payment has already been completed.",
      });
    }

    if (intent.status !== "PENDING") {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: `Cannot pay an intent with status ${intent.status}.`,
      });
    }

    if (new Date(intent.expires_at) < new Date()) {
      await conn.query(`UPDATE payment_intents SET status = 'EXPIRED' WHERE payment_id = ?`, [paymentId]);
      await conn.query(
        `INSERT INTO payment_audit_logs
         (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
         VALUES (?, ?, 'system', 'INTENT_EXPIRED', 'PENDING', 'EXPIRED', 'Intent expired before verify', ?)`,
        [paymentId, userId, ipAddress]
      );
      await conn.commit();
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Payment session expired. Please start checkout again.",
      });
    }

    const maxAttempts = intent.max_attempts || 3;
    const attemptNo = (intent.attempt_count || 0) + 1;
    if (attemptNo > maxAttempts) {
      await conn.query(`UPDATE payment_intents SET status = 'FAILED' WHERE payment_id = ?`, [paymentId]);
      await conn.commit();
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Maximum payment attempts reached for this session.",
      });
    }

    const [dupAttempt] = await conn.query(
      `SELECT attempt_id FROM payment_attempts WHERE idempotency_key = ? LIMIT 1`,
      [idempotencyKey]
    );
    const [dupTxn] = await conn.query(
      `SELECT transaction_id FROM payment_transactions WHERE idempotency_key = ? LIMIT 1`,
      [idempotencyKey]
    );
    if (dupAttempt.length > 0 || dupTxn.length > 0) {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        code: "DUPLICATE_KEY",
        message: "Duplicate payment submission blocked.",
      });
    }

    const amountNum = Number(intent.amount) || 0;
    const normalizedMethod = ALLOWED_METHODS.has(methodInput) ? methodInput : (amountNum === 0 ? "free" : "card");
    const validation = validateAndMaskDetails(normalizedMethod, details, amountNum);

    const attemptId = generateCode("ATT");
    await conn.query(
      `INSERT INTO payment_attempts
       (attempt_id, payment_id, attempt_no, idempotency_key, method, masked_account, card_brand, bank_code, amount, status, ip_address, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'INITIATED', ?, ?)`,
      [
        attemptId,
        paymentId,
        attemptNo,
        idempotencyKey,
        validation.ok ? validation.effectiveMethod : normalizedMethod,
        validation.ok ? validation.maskedAccount : "",
        validation.ok ? validation.cardBrand : null,
        validation.ok ? validation.bankCode : null,
        amountNum,
        ipAddress,
        sanitizeUa(req),
      ]
    );

    await conn.query(
      `INSERT INTO payment_audit_logs
       (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
       VALUES (?, ?, ?, 'ATTEMPT_STARTED', 'PENDING', 'PENDING', ?, ?)`,
      [paymentId, userId, actorRole, `Attempt #${attemptNo} (${attemptId}) via ${normalizedMethod}`, ipAddress]
    );

    // Check HMAC signature
    if (!verifyIntentSignature(intent.signature_token, signatureToken)) {
      await commitFailedAttempt(conn, {
        attemptId,
        paymentId,
        intent,
        attemptNo,
        userId,
        actorRole,
        failureCode: "INVALID_SIGNATURE",
        failureMessage: "Invalid payment HMAC signature.",
        ipAddress,
      });
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Invalid payment signature." });
    }

    // Check payment method details
    if (!validation.ok) {
      await commitFailedAttempt(conn, {
        attemptId,
        paymentId,
        intent,
        attemptNo,
        userId,
        actorRole,
        failureCode: validation.code || "VALIDATION_FAILED",
        failureMessage: validation.message,
        ipAddress,
      });
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: validation.message });
    }

    // Flow step 3a: Capture payment & create/confirm MongoDB orders
    const snapshot = typeof intent.order_refs_json === "string"
      ? JSON.parse(intent.order_refs_json)
      : intent.order_refs_json;

    const gatewayRef = `GW-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
    let confirmedOrders = [];

    if (snapshot.mode === "cart") {
      const lineItems = snapshot.lineItems || [];
      const txnIds = lineItems.map(() => generateCode("TXN"));
      const docs = lineItems.map((item, idx) => ({
        orderId: generateCode("ORD"),
        user: req.user._id,
        orderType: "catalog",
        product: item.productId,
        title: item.title,
        category: item.category || "3D Model",
        previewUrl: item.previewUrl || "",
        mediaType: item.mediaType || "image",
        quantity: item.qty || 1,
        amount: item.amount || 0,
        status: "Placed",
        paymentStatus: "Paid",
        paymentId,
        transactionId: txnIds[idx],
        notes: `${validation.maskedAccount} · ${paymentId}`,
      }));

      confirmedOrders = await Order.insertMany(docs);

      for (let i = 0; i < confirmedOrders.length; i++) {
        const ord = confirmedOrders[i];
        const lineNo = lineItems[i]?.lineNo || (i + 1);
        const rowIdemKey = confirmedOrders.length === 1 ? idempotencyKey : `${idempotencyKey}-${i}`;

        await conn.query(
          `UPDATE payment_intent_items SET order_id = ? WHERE payment_id = ? AND line_no = ?`,
          [ord.orderId, paymentId, lineNo]
        );

        await conn.query(
          `INSERT INTO payment_transactions
           (transaction_id, payment_id, attempt_id, order_id, user_id, user_email, method, masked_account, amount, refunded_amount, currency, idempotency_key, status, gateway_ref)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?, ?, 'CAPTURED', ?)`,
          [
            txnIds[i],
            paymentId,
            attemptId,
            ord.orderId,
            userId,
            req.user.email,
            validation.effectiveMethod,
            validation.maskedAccount,
            ord.amount || 0,
            intent.currency || "INR",
            rowIdemKey,
            gatewayRef,
          ]
        );
      }
    } else if (snapshot.mode === "orders") {
      const targetOrderIds = (snapshot.existingOrders || []).map((o) => o.orderId);
      const orders = await Order.find({ user: req.user._id, orderId: { $in: targetOrderIds } });
      for (let i = 0; i < orders.length; i++) {
        const ord = orders[i];
        const rowTxnId = generateCode("TXN");
        const rowIdemKey = orders.length === 1 ? idempotencyKey : `${idempotencyKey}-${i}`;
        ord.paymentStatus = "Paid";
        ord.paymentId = paymentId;
        ord.transactionId = rowTxnId;
        await ord.save();

        await conn.query(
          `INSERT INTO payment_transactions
           (transaction_id, payment_id, attempt_id, order_id, user_id, user_email, method, masked_account, amount, refunded_amount, currency, idempotency_key, status, gateway_ref)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?, ?, 'CAPTURED', ?)`,
          [
            rowTxnId,
            paymentId,
            attemptId,
            ord.orderId,
            userId,
            req.user.email,
            validation.effectiveMethod,
            validation.maskedAccount,
            ord.amount || 0,
            intent.currency || "INR",
            rowIdemKey,
            gatewayRef,
          ]
        );
        confirmedOrders.push(ord);
      }
    }

    await conn.query(
      `UPDATE payment_attempts
       SET status = 'SUCCEEDED', gateway_ref = ?, completed_at = NOW()
       WHERE attempt_id = ?`,
      [gatewayRef, attemptId]
    );

    await conn.query(
      `UPDATE payment_intents
       SET status = 'CAPTURED', amount_captured = ?, attempt_count = ?, last_failure_reason = NULL, captured_at = NOW()
       WHERE payment_id = ?`,
      [amountNum, attemptNo, paymentId]
    );

    await conn.query(
      `INSERT INTO payment_audit_logs
       (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
       VALUES (?, ?, ?, 'PAYMENT_VERIFIED', 'PENDING', 'CAPTURED', ?, ?)`,
      [
        paymentId,
        userId,
        actorRole,
        `Captured ₹${amountNum} via ${validation.effectiveMethod} (${validation.maskedAccount}) [${attemptId}]`,
        ipAddress,
      ]
    );

    await conn.commit();

    res.status(200).json({
      success: true,
      message: `Payment successful! ${confirmedOrders.length} order${confirmedOrders.length === 1 ? "" : "s"} confirmed.`,
      paymentId,
      attemptId,
      gatewayRef,
      maskedAccount: validation.maskedAccount,
      method: validation.effectiveMethod,
      amount: amountNum,
      orders: confirmedOrders,
    });
  } catch (err) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(err);
  } finally {
    if (conn) conn.release();
  }
};

// @route  POST /api/payments/webhook   (gateway webhook receiver, deduplicated)
const gatewayWebhook = async (req, res, next) => {
  const pool = getPoolOrFail(res);
  if (!pool) return;

  const gateway = String(req.body?.gateway || "mock").trim().toLowerCase().slice(0, 24);
  const gatewayEventId = String(req.body?.eventId || req.body?.id || generateCode("EVT")).trim().slice(0, 80);
  const eventType = String(req.body?.eventType || req.body?.event || "payment.event").trim().slice(0, 64);
  const paymentId = req.body?.paymentId ? String(req.body.paymentId).trim().toUpperCase().slice(0, 36) : null;
  const gatewayRef = req.body?.gatewayRef ? String(req.body.gatewayRef).trim().slice(0, 64) : null;

  const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET || getHmacSecret();
  const providedSig = String(req.headers["x-webhook-signature"] || "");
  const expectedSig = crypto
    .createHmac("sha256", webhookSecret)
    .update(JSON.stringify(req.body || {}))
    .digest("hex");
  const signatureValid = providedSig ? (verifyIntentSignature(expectedSig, providedSig) ? 1 : 0) : 0;

  try {
    const [existing] = await pool.query(
      `SELECT id FROM payment_gateway_events WHERE gateway = ? AND gateway_event_id = ? LIMIT 1`,
      [gateway, gatewayEventId]
    );
    if (existing.length > 0) {
      return res.json({ success: true, deduplicated: true, message: "Webhook event already recorded." });
    }

    await pool.query(
      `INSERT INTO payment_gateway_events
       (gateway, gateway_event_id, event_type, payment_id, gateway_ref, payload, signature_valid, processing_status, processed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCESSED', NOW())`,
      [gateway, gatewayEventId, eventType, paymentId, gatewayRef, JSON.stringify(req.body || {}), signatureValid]
    );

    if (paymentId) {
      await pool.query(
        `INSERT INTO payment_audit_logs
         (payment_id, actor_user_id, actor_role, event_type, detail, ip_address)
         VALUES (?, 'system', 'gateway', 'WEBHOOK_RECEIVED', ?, ?)`,
        [paymentId, `${gateway}:${eventType} (${gatewayEventId})`, String(req.ip || "").slice(0, 64)]
      );
    }

    res.status(200).json({ success: true, eventId: gatewayEventId, signatureValid: Boolean(signatureValid) });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/payments/mine   (authenticated)
const getMyPayments = async (req, res, next) => {
  try {
    const pool = getPoolOrFail(res);
    if (!pool) return;

    const [transactions] = await pool.query(
      `SELECT transaction_id, payment_id, attempt_id, order_id, method, masked_account, amount, refunded_amount, currency, status, gateway_ref, created_at
       FROM payment_transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
      [String(req.user._id)]
    );

    res.json({ success: true, count: transactions.length, transactions });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/payments/:paymentId   (authenticated owner or admin)
const getPaymentDetails = async (req, res, next) => {
  try {
    const pool = getPoolOrFail(res);
    if (!pool) return;

    const paymentId = String(req.params.paymentId || "").trim().toUpperCase();
    const [overviewRows] = await pool.query(
      `SELECT * FROM v_payment_overview WHERE payment_id = ? LIMIT 1`,
      [paymentId]
    );
    if (!overviewRows.length) {
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Payment intent not found." });
    }

    const overview = overviewRows[0];
    if (req.user.role !== "admin" && overview.user_id !== String(req.user._id)) {
      return res.status(403).json({ success: false, code: "FORBIDDEN", message: "Forbidden." });
    }

    const [[items], [attempts], [transactions], [refunds], [auditLogs]] = await Promise.all([
      pool.query(`SELECT * FROM payment_intent_items WHERE payment_id = ? ORDER BY line_no ASC`, [paymentId]),
      pool.query(`SELECT attempt_id, attempt_no, method, masked_account, card_brand, bank_code, amount, status, failure_code, failure_message, gateway_ref, created_at, completed_at FROM payment_attempts WHERE payment_id = ? ORDER BY attempt_no ASC`, [paymentId]),
      pool.query(`SELECT * FROM payment_transactions WHERE payment_id = ? ORDER BY id ASC`, [paymentId]),
      pool.query(`SELECT * FROM payment_refunds WHERE payment_id = ? ORDER BY created_at DESC`, [paymentId]),
      pool.query(`SELECT * FROM payment_audit_logs WHERE payment_id = ? ORDER BY created_at ASC`, [paymentId]),
    ]);

    res.json({
      success: true,
      overview,
      items,
      attempts,
      transactions,
      refunds,
      auditLogs,
    });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/payments   (admin only)
const getAllPayments = async (req, res, next) => {
  try {
    const pool = getPoolOrFail(res);
    if (!pool) return;

    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const [[transactions], [overview], [dailyRevenue], [summaryRows]] = await Promise.all([
      pool.query(
        `SELECT transaction_id, payment_id, attempt_id, order_id, user_id, user_email, method, masked_account, amount, refunded_amount, currency, status, gateway_ref, created_at
         FROM payment_transactions
         ORDER BY created_at DESC
         LIMIT ?`,
        [limit]
      ),
      pool.query(`SELECT * FROM v_payment_overview ORDER BY created_at DESC LIMIT ?`, [limit]),
      pool.query(`SELECT * FROM v_revenue_daily ORDER BY day DESC LIMIT 30`),
      pool.query(
        `SELECT
           COUNT(*) AS totalTransactions,
           COALESCE(SUM(amount), 0) AS totalCapturedRevenue,
           COALESCE(SUM(refunded_amount), 0) AS totalRefunded,
           COALESCE(SUM(amount - refunded_amount), 0) AS netRevenue
         FROM payment_transactions
         WHERE status IN ('CAPTURED','PARTIALLY_REFUNDED','REFUNDED')`
      ),
    ]);

    res.json({
      success: true,
      summary: summaryRows[0] || { totalTransactions: 0, totalCapturedRevenue: 0, totalRefunded: 0, netRevenue: 0 },
      overview,
      dailyRevenue,
      transactions,
    });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/payments/:paymentId/refund   (admin only)
// @desc   5. Records full or partial refund in payment_refunds and syncs transactions, intents, audit & Mongo Orders
const refundPayment = async (req, res, next) => {
  const pool = getPoolOrFail(res);
  if (!pool) return;

  const paymentId = String(req.params.paymentId || "").trim().toUpperCase();
  const targetTxnId = req.body?.transactionId ? String(req.body.transactionId).trim().toUpperCase() : null;
  const requestedAmount = req.body?.amount != null ? Number(req.body.amount) : null;
  const reason = String(req.body?.reason || "Admin issued refund").trim().slice(0, 300);
  const ipAddress = String(req.ip || "").slice(0, 64);
  const adminId = String(req.user._id);

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [intents] = await conn.query(`SELECT * FROM payment_intents WHERE payment_id = ? FOR UPDATE`, [paymentId]);
    if (!intents.length) {
      await conn.rollback();
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Payment intent not found." });
    }

    const intent = intents[0];
    if (!["CAPTURED", "PARTIALLY_REFUNDED"].includes(intent.status)) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Only captured or partially refunded payments can be refunded.",
      });
    }

    const remainingIntent = Number((Number(intent.amount_captured) - Number(intent.amount_refunded)).toFixed(2));
    if (remainingIntent <= 0) {
      await conn.rollback();
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Payment is already fully refunded." });
    }

    let refundAmount = requestedAmount !== null ? Number(requestedAmount.toFixed(2)) : remainingIntent;
    if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > remainingIntent) {
      await conn.rollback();
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: `Refund amount must be between ₹0.01 and ₹${remainingIntent}.`,
      });
    }

    const refundId = generateCode("RFD");
    const gatewayRef = `RFDGW-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    if (targetTxnId) {
      const [txnRows] = await conn.query(
        `SELECT * FROM payment_transactions WHERE transaction_id = ? AND payment_id = ? FOR UPDATE`,
        [targetTxnId, paymentId]
      );
      if (!txnRows.length) {
        await conn.rollback();
        return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Transaction not found for this payment." });
      }
      const txn = txnRows[0];
      const txnRemaining = Number((Number(txn.amount) - Number(txn.refunded_amount)).toFixed(2));
      if (refundAmount > txnRemaining) {
        await conn.rollback();
        return res.status(400).json({
          success: false,
          code: "VALIDATION_FAILED",
          message: `Transaction ${targetTxnId} only has ₹${txnRemaining} refundable.`,
        });
      }
      const nextTxnRefunded = Number((Number(txn.refunded_amount) + refundAmount).toFixed(2));
      const nextTxnStatus = nextTxnRefunded >= Number(txn.amount) ? "REFUNDED" : "PARTIALLY_REFUNDED";
      await conn.query(
        `UPDATE payment_transactions SET refunded_amount = ?, status = ? WHERE transaction_id = ?`,
        [nextTxnRefunded, nextTxnStatus, targetTxnId]
      );
      if (nextTxnStatus === "REFUNDED") {
        await Order.updateOne({ orderId: txn.order_id }, { $set: { paymentStatus: "Refunded" } });
      }
    } else if (refundAmount >= remainingIntent) {
      // Full payment refund across all transactions of this intent
      await conn.query(
        `UPDATE payment_transactions SET refunded_amount = amount, status = 'REFUNDED' WHERE payment_id = ?`,
        [paymentId]
      );
      await Order.updateMany({ paymentId }, { $set: { paymentStatus: "Refunded" } });
    } else {
      // Partial whole-payment refund: distribute across transactions sequentially
      const [txnRows] = await conn.query(
        `SELECT * FROM payment_transactions WHERE payment_id = ? ORDER BY id ASC FOR UPDATE`,
        [paymentId]
      );
      let left = refundAmount;
      for (const txn of txnRows) {
        if (left <= 0) break;
        const avail = Number((Number(txn.amount) - Number(txn.refunded_amount)).toFixed(2));
        if (avail <= 0) continue;
        const take = Math.min(avail, left);
        const nextTxnRefunded = Number((Number(txn.refunded_amount) + take).toFixed(2));
        const nextTxnStatus = nextTxnRefunded >= Number(txn.amount) ? "REFUNDED" : "PARTIALLY_REFUNDED";
        await conn.query(
          `UPDATE payment_transactions SET refunded_amount = ?, status = ? WHERE transaction_id = ?`,
          [nextTxnRefunded, nextTxnStatus, txn.transaction_id]
        );
        if (nextTxnStatus === "REFUNDED") {
          await Order.updateOne({ orderId: txn.order_id }, { $set: { paymentStatus: "Refunded" } });
        }
        left = Number((left - take).toFixed(2));
      }
    }

    const nextIntentRefunded = Number((Number(intent.amount_refunded) + refundAmount).toFixed(2));
    const nextIntentStatus = nextIntentRefunded >= Number(intent.amount_captured) ? "REFUNDED" : "PARTIALLY_REFUNDED";

    await conn.query(
      `INSERT INTO payment_refunds
       (refund_id, payment_id, transaction_id, amount, currency, reason, status, initiated_by, gateway_ref, processed_at)
       VALUES (?, ?, ?, ?, ?, ?, 'PROCESSED', ?, ?, NOW())`,
      [refundId, paymentId, targetTxnId, refundAmount, intent.currency || "INR", reason, adminId, gatewayRef]
    );

    await conn.query(
      `UPDATE payment_intents SET amount_refunded = ?, status = ? WHERE payment_id = ?`,
      [nextIntentRefunded, nextIntentStatus, paymentId]
    );

    await conn.query(
      `INSERT INTO payment_audit_logs
       (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
       VALUES (?, ?, 'admin', 'PAYMENT_REFUNDED', ?, ?, ?, ?)`,
      [
        paymentId,
        adminId,
        intent.status,
        nextIntentStatus,
        `Refunded ₹${refundAmount} (${refundId}): ${reason}`,
        ipAddress,
      ]
    );

    await conn.commit();

    res.json({
      success: true,
      message: `Refund ${refundId} (₹${refundAmount}) processed for ${paymentId}.`,
      refundId,
      paymentId,
      status: nextIntentStatus,
      refundedAmount: refundAmount,
    });
  } catch (err) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    next(err);
  } finally {
    if (conn) conn.release();
  }
};

module.exports = {
  createPaymentIntent,
  verifyAndCapturePayment,
  gatewayWebhook,
  getMyPayments,
  getPaymentDetails,
  getAllPayments,
  refundPayment,
};
