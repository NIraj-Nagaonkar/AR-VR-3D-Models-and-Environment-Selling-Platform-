const crypto = require("crypto");
const path = require("path");
const { Readable } = require("stream");
const mongoose = require("mongoose");
const Order = require("./order.model");
const Product = require("../Product/product.model");
const Request = require("../Request/request.model");
const { getMySQLPool } = require("../../config/mysql");

const VALID_ORDER_STATUSES = ["Placed", "Processing", "Completed", "Delivered", "Cancelled"];
const DELIVERABLES_BUCKET = "deliverables";

async function syncDirectOrdersToMySQL(orders, user, req) {
  const pool = getMySQLPool();
  if (!pool || !Array.isArray(orders) || orders.length === 0 || !user?._id) return;

  let conn;
  try {
    const paymentId = generateCode("PAY");
    const userId = String(user._id);
    const userEmail = user.email || "customer@ather3d.com";
    const totalAmount = Number(
      orders.reduce((sum, o) => sum + (typeof o.amount === "number" ? o.amount : 0), 0).toFixed(2)
    );
    const isFree = totalAmount === 0;
    const secret = process.env.PAYMENT_HMAC_SECRET || process.env.JWT_SECRET || "ather3d";
    const sigToken = crypto
      .createHmac("sha256", secret)
      .update(`${paymentId}|${userId}|${totalAmount.toFixed(2)}|INR`)
      .digest("hex");

    const snapshot = {
      mode: "orders",
      existingOrders: orders.map((o, idx) => ({
        lineNo: idx + 1,
        mongoOrderId: String(o._id),
        orderId: o.orderId,
        title: o.title,
        amount: Number((o.amount || 0).toFixed(2)),
        quantity: o.quantity || 1,
      })),
    };

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    const ipAddress = String(req?.ip || "").slice(0, 64);

    conn = await pool.getConnection();
    await conn.beginTransaction();

    await conn.query(
      `INSERT INTO payment_intents
       (payment_id, user_id, user_email, mode, amount, amount_captured, amount_refunded, currency, item_count, order_refs_json, signature_token, status, attempt_count, max_attempts, client_ip, expires_at, captured_at)
       VALUES (?, ?, ?, 'orders', ?, ?, 0.00, 'INR', ?, ?, ?, ?, ?, 3, ?, ?, ?)`,
      [
        paymentId,
        userId,
        userEmail,
        totalAmount,
        isFree ? 0.0 : 0.0,
        orders.length,
        JSON.stringify(snapshot),
        sigToken,
        isFree ? "CAPTURED" : "PENDING",
        isFree ? 1 : 0,
        ipAddress,
        expiresAt,
        isFree ? new Date() : null,
      ]
    );

    for (let i = 0; i < orders.length; i++) {
      const ord = orders[i];
      const qty = Math.max(1, parseInt(ord.quantity, 10) || 1);
      const amt = Number((ord.amount || 0).toFixed(2));
      const unitPrice = Number((amt / qty).toFixed(2));
      await conn.query(
        `INSERT INTO payment_intent_items
         (payment_id, line_no, item_type, product_id, order_id, title, category, quantity, unit_price, line_amount)
         VALUES (?, ?, 'order', ?, ?, ?, ?, ?, ?, ?)`,
        [
          paymentId,
          i + 1,
          ord.product ? String(ord.product) : null,
          ord.orderId,
          String(ord.title || ord.orderId).slice(0, 200),
          String(ord.category || "3D Model").slice(0, 80),
          qty,
          unitPrice,
          amt,
        ]
      );
    }

    await conn.query(
      `INSERT INTO payment_audit_logs
       (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
       VALUES (?, ?, ?, 'INTENT_CREATED', NULL, 'PENDING', ?, ?)`,
      [paymentId, userId, user.role === "admin" ? "admin" : "customer", `Direct order intent (${orders.length} item) for ₹${totalAmount}`, ipAddress]
    );

    if (isFree) {
      const attemptId = generateCode("ATT");
      const gwRef = `GW-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
      await conn.query(
        `INSERT INTO payment_attempts
         (attempt_id, payment_id, attempt_no, idempotency_key, method, masked_account, amount, status, gateway_ref, ip_address, completed_at)
         VALUES (?, ?, 1, ?, 'free', 'Free Showcase Order', 0.00, 'SUCCEEDED', ?, ?, NOW())`,
        [attemptId, paymentId, `${paymentId}-free`, gwRef, ipAddress]
      );

      for (let i = 0; i < orders.length; i++) {
        const ord = orders[i];
        const txnId = generateCode("TXN");
        await conn.query(
          `INSERT INTO payment_transactions
           (transaction_id, payment_id, attempt_id, order_id, user_id, user_email, method, masked_account, amount, refunded_amount, currency, idempotency_key, status, gateway_ref)
           VALUES (?, ?, ?, ?, ?, ?, 'free', 'Free Showcase Order', 0.00, 0.00, 'INR', ?, 'CAPTURED', ?)`,
          [txnId, paymentId, attemptId, ord.orderId, userId, userEmail, `${paymentId}-txn-${i}`, gwRef]
        );
        ord.paymentStatus = "Paid";
        ord.paymentId = paymentId;
        ord.transactionId = txnId;
        await ord.save();
      }

      await conn.query(
        `INSERT INTO payment_audit_logs
         (payment_id, actor_user_id, actor_role, event_type, from_status, to_status, detail, ip_address)
         VALUES (?, ?, ?, 'PAYMENT_VERIFIED', 'PENDING', 'CAPTURED', 'Free direct order captured in MySQL', ?)`,
        [paymentId, userId, user.role === "admin" ? "admin" : "customer", ipAddress]
      );
    } else {
      for (const ord of orders) {
        ord.paymentId = paymentId;
        await ord.save();
      }
    }

    await conn.commit();
  } catch (err) {
    if (conn) {
      try { await conn.rollback(); } catch { /* ignore */ }
    }
    console.warn("MySQL direct order sync failed:", err.message);
  } finally {
    if (conn) conn.release();
  }
}

function getDeliverablesBucket() {
  if (!mongoose.connection || mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error("Database connection is not ready");
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: DELIVERABLES_BUCKET });
}

async function deleteDeliverableFile(fileId) {
  if (!fileId || !mongoose.Types.ObjectId.isValid(fileId)) return;
  try {
    await getDeliverablesBucket().delete(new mongoose.Types.ObjectId(fileId));
  } catch {
    // Ignore missing/already-deleted GridFS files
  }
}

function isValidHttpUrl(value) {
  if (!value || typeof value !== "string") return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

async function resolveOrderByIdentifier(rawIdentifier) {
  const clean = String(rawIdentifier || "").trim();
  if (!clean) return { order: null, requestDoc: null };

  if (mongoose.Types.ObjectId.isValid(clean)) {
    const orderById = await Order.findById(clean);
    if (orderById) {
      const reqDoc = orderById.request ? await Request.findById(orderById.request) : null;
      return { order: orderById, requestDoc: reqDoc };
    }
    const reqById = await Request.findById(clean);
    if (reqById) {
      const order = await ensureOrderForRequest(reqById);
      if (order && reqById.orderId !== order.orderId) {
        reqById.orderId = order.orderId;
        await reqById.save();
      }
      return { order, requestDoc: reqById };
    }
  }

  const normalizedCode = clean.toUpperCase();
  const orderByCode = await Order.findOne({ orderId: normalizedCode });
  if (orderByCode) {
    const reqDoc = orderByCode.request ? await Request.findById(orderByCode.request) : null;
    return { order: orderByCode, requestDoc: reqDoc };
  }

  const reqByCode = await Request.findOne({ requestCode: normalizedCode });
  if (reqByCode) {
    const order = await ensureOrderForRequest(reqByCode);
    if (order && reqByCode.orderId !== order.orderId) {
      reqByCode.orderId = order.orderId;
      await reqByCode.save();
    }
    return { order, requestDoc: reqByCode };
  }

  return { order: null, requestDoc: null };
}

function generateCode(prefix = "ORD") {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${year}-${suffix}`;
}

// Helper used by Request approval to create/sync an Order record with a unique Order ID
async function ensureOrderForRequest(requestDoc) {
  if (!requestDoc) return null;

  let existing = await Order.findOne({ request: requestDoc._id });
  const mappedStatus =
    requestDoc.status === "Delivered"
      ? "Delivered"
      : requestDoc.status === "Completed"
      ? "Completed"
      : requestDoc.status === "InProgress"
      ? "Processing"
      : requestDoc.status === "Rejected"
      ? "Cancelled"
      : "Placed";

  if (existing) {
    existing.status = mappedStatus;
    if (requestDoc.quotedPrice != null) existing.amount = requestDoc.quotedPrice;
    if (requestDoc.adminNote) existing.notes = requestDoc.adminNote;
    await existing.save();
    return existing;
  }

  const orderId = requestDoc.orderId || generateCode("ORD");
  const order = await Order.create({
    orderId,
    user: requestDoc.user?._id || requestDoc.user,
    orderType: "custom_request",
    request: requestDoc._id,
    title: `Custom Request (${requestDoc.targetPlatform || "AR/VR"})`,
    category: "Custom Commission",
    targetPlatform: requestDoc.targetPlatform || "",
    amount: requestDoc.quotedPrice != null ? requestDoc.quotedPrice : 0,
    status: mappedStatus,
    notes: requestDoc.adminNote || requestDoc.specifications?.slice(0, 140) || "",
  });

  return order;
}

// @route  POST /api/orders   (authenticated customer/admin)
const createOrder = async (req, res, next) => {
  try {
    const { productId, notes } = req.body;
    if (!productId) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "productId is required to place an order",
      });
    }

    const product = await Product.findOne({ _id: productId, status: "published" });
    if (!product) {
      return res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "Published model not found",
      });
    }

    const order = await Order.create({
      orderId: generateCode("ORD"),
      user: req.user._id,
      orderType: "catalog",
      product: product._id,
      title: product.title,
      category: product.category || "3D Model",
      previewUrl: product.mediaType === "model"
        ? (product.thumbnailUrl || "")
        : (product.previewUrl || product.thumbnailUrl || ""),
      mediaType: product.mediaType || "image",
      amount: typeof product.price === "number" ? product.price : 0,
      status: "Placed",
      notes: typeof notes === "string" ? notes.trim().slice(0, 500) : "",
    });

    await syncDirectOrdersToMySQL([order], req.user, req);

    res.status(201).json({
      success: true,
      message: "Order placed successfully",
      order,
    });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/orders/checkout   (authenticated customer/admin)
const checkoutCart = async (req, res, next) => {
  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0 || rawItems.length > 50) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Cart must contain between 1 and 50 items.",
      });
    }

    const normalized = [];
    for (const entry of rawItems) {
      const productId = String(entry?.productId || "").trim();
      const qty = Math.min(Math.max(parseInt(entry?.qty, 10) || 1, 1), 99);
      if (!mongoose.Types.ObjectId.isValid(productId)) {
        return res.status(400).json({
          success: false,
          code: "VALIDATION_FAILED",
          message: "Invalid productId in cart.",
        });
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
        message: "One or more models in your cart are no longer available.",
      });
    }

    const notes = typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 500) : "";
    const docs = normalized.map(({ productId, qty }) => {
      const product = productMap.get(productId);
      const unitPrice = typeof product.price === "number" ? product.price : 0;
      return {
        orderId: generateCode("ORD"),
        user: req.user._id,
        orderType: "catalog",
        product: product._id,
        title: product.title,
        category: product.category || "3D Model",
        previewUrl: product.mediaType === "model"
          ? (product.thumbnailUrl || "")
          : (product.previewUrl || product.thumbnailUrl || ""),
        mediaType: product.mediaType || "image",
        quantity: qty,
        amount: unitPrice * qty,
        status: "Placed",
        notes: notes || (qty > 1 ? `Cart checkout (Qty: ${qty})` : "Cart checkout"),
      };
    });

    const orders = await Order.insertMany(docs);
    await syncDirectOrdersToMySQL(orders, req.user, req);
    res.status(201).json({
      success: true,
      message: `${orders.length} order${orders.length === 1 ? "" : "s"} placed successfully!`,
      orders,
    });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/orders/mine   (authenticated)
const getMyOrders = async (req, res, next) => {
  try {
    const orders = await Order.find({ user: req.user._id })
      .populate("request", "requestCode targetPlatform status")
      .sort({ createdAt: -1, _id: -1 });
    res.json({ success: true, count: orders.length, orders });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/orders   (admin only)
const getOrders = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.status && VALID_ORDER_STATUSES.includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .populate("user", "name email")
        .populate("request", "requestCode targetPlatform status")
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit),
      Order.countDocuments(filter),
    ]);

    res.json({ success: true, total, page, limit, orders });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/orders/:identifier/deliver   (admin only)
// @desc   Upload/deliver a final 3D model to a specific customer's Order ID or Request ID
const deliverOrder = async (req, res, next) => {
  try {
    const identifier = req.params.identifier || req.body.identifier;
    const rawExternalUrl = typeof req.body.externalUrl === "string" ? req.body.externalUrl.trim() : "";
    const deliveryNote = typeof req.body.deliveryNote === "string" ? req.body.deliveryNote.trim().slice(0, 1000) : "";

    if (!identifier) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Order ID or Request ID is required.",
      });
    }

    if (rawExternalUrl && !isValidHttpUrl(rawExternalUrl)) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "External delivery URL must start with http:// or https://",
      });
    }

    const { order, requestDoc } = await resolveOrderByIdentifier(identifier);
    if (!order) {
      return res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: `No order or request found for ID "${identifier}".`,
      });
    }

    if (!req.file && !rawExternalUrl && !order.delivery?.fileId) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: "Upload a 3D model file or provide a delivery download URL.",
      });
    }

    const nextDelivery = {
      fileId: order.delivery?.fileId || "",
      fileName: order.delivery?.fileName || "",
      fileSize: order.delivery?.fileSize || 0,
      mimeType: order.delivery?.mimeType || "",
      externalUrl: rawExternalUrl || order.delivery?.externalUrl || "",
      note: deliveryNote || order.delivery?.note || "",
      deliveredAt: new Date(),
      deliveredBy: req.user._id,
    };

    if (req.file) {
      if (order.delivery?.fileId) {
        await deleteDeliverableFile(order.delivery.fileId);
      }

      const bucket = getDeliverablesBucket();
      const baseName = path.basename(req.file.originalname).replace(/[^\w.\- ]/g, "_");
      const storedName = `${order.orderId}-${Date.now()}-${baseName}`;
      const mimeType = req.file.mimetype || "application/octet-stream";

      const fileId = await new Promise((resolve, reject) => {
        const uploadStream = bucket.openUploadStream(storedName, {
          metadata: {
            orderId: order.orderId,
            customerId: String(order.user),
            originalName: req.file.originalname,
            contentType: mimeType,
          },
        });
        uploadStream.on("error", reject);
        uploadStream.on("finish", () => resolve(uploadStream.id));
        Readable.from(req.file.buffer).pipe(uploadStream);
      });

      nextDelivery.fileId = String(fileId);
      nextDelivery.fileName = req.file.originalname;
      nextDelivery.fileSize = req.file.size;
      nextDelivery.mimeType = mimeType;
    }

    order.delivery = nextDelivery;
    order.status = "Delivered";
    if (deliveryNote) order.notes = deliveryNote;
    await order.save();

    if (requestDoc) {
      requestDoc.status = "Delivered";
      requestDoc.orderId = order.orderId;
      if (deliveryNote) requestDoc.adminNote = deliveryNote;
      requestDoc.delivery = {
        fileId: nextDelivery.fileId,
        fileName: nextDelivery.fileName,
        fileSize: nextDelivery.fileSize,
        mimeType: nextDelivery.mimeType,
        externalUrl: nextDelivery.externalUrl,
        note: nextDelivery.note,
        deliveredAt: nextDelivery.deliveredAt,
      };
      await requestDoc.save();
    }

    const populated = await Order.findById(order._id)
      .populate("user", "name email")
      .populate("request", "requestCode targetPlatform status");

    res.json({
      success: true,
      message: `Model delivered to ${populated.user?.name || "customer"} (${order.orderId}).`,
      order: populated,
      request: requestDoc || undefined,
    });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/orders/:identifier/delivery/download   (authenticated owner or admin)
const downloadDelivery = async (req, res, next) => {
  try {
    const { order } = await resolveOrderByIdentifier(req.params.identifier);
    if (!order) {
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Order not found" });
    }

    const isOwner = String(order.user) === String(req.user._id);
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN",
        message: "You do not have permission to download this delivery.",
      });
    }

    const fileId = order.delivery?.fileId;
    if (!fileId || !mongoose.Types.ObjectId.isValid(fileId)) {
      return res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "No delivered file attached to this order.",
      });
    }

    const bucket = getDeliverablesBucket();
    const objectId = new mongoose.Types.ObjectId(fileId);
    const files = await bucket.find({ _id: objectId }).toArray();
    if (!files || files.length === 0) {
      return res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "Delivered file could not be found in storage.",
      });
    }

    const file = files[0];
    const safeFileName = (order.delivery?.fileName || file.filename || `${order.orderId}.bin`).replace(/["\r\n]/g, "_");
    const contentType = order.delivery?.mimeType || file.metadata?.contentType || "application/octet-stream";

    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", file.length);
    res.setHeader("Content-Disposition", `attachment; filename="${safeFileName}"`);
    res.setHeader("Cache-Control", "private, no-store");

    const stream = bucket.openDownloadStream(objectId);
    stream.on("error", next);
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
};

// @route  PATCH /api/orders/:id/status   (admin only)
const updateOrderStatus = async (req, res, next) => {
  try {
    const { status, notes } = req.body;
    if (!VALID_ORDER_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_FAILED",
        message: `Status must be one of: ${VALID_ORDER_STATUSES.join(", ")}`,
      });
    }

    const update = { status };
    if (notes !== undefined) update.notes = String(notes).slice(0, 500);

    const order = await Order.findByIdAndUpdate(req.params.id, update, {
      returnDocument: "after",
      runValidators: true,
    })
      .populate("user", "name email")
      .populate("request", "requestCode targetPlatform status");

    if (!order) {
      return res.status(404).json({ success: false, code: "NOT_FOUND", message: "Order not found" });
    }

    res.json({ success: true, message: "Order status updated", order });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  generateCode,
  ensureOrderForRequest,
  createOrder,
  checkoutCart,
  getMyOrders,
  getOrders,
  deliverOrder,
  downloadDelivery,
  updateOrderStatus,
};
