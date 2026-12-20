const crypto = require("crypto");
const money = require("../src/Modules/Payment/money");
const secretHelper = require("../src/Modules/Payment/payment.secret");

let mockPool = null;
jest.mock("../src/config/mysql", () => ({
  getMySQLPool: () => mockPool,
  isMySQLConnected: () => Boolean(mockPool),
  initMySQL: jest.fn(),
}));

const Order = require("../src/Modules/Order/order.model");
const Product = require("../src/Modules/Product/product.model");
const paymentCtrl = require("../src/Modules/Payment/payment.controller");

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
}

describe("Integer paise arithmetic (4.10)", () => {
  test("avoids IEEE-754 floating-point drift", () => {
    const totalPaise = money.sumPaise([money.rupeesToPaise(0.1), money.rupeesToPaise(0.2)]);
    expect(totalPaise).toBe(30);
    expect(money.paiseToRupees(totalPaise)).toBe(0.3);
    expect(money.rupeesToPaise(12.5)).toBe(1250);
    expect(money.multiplyPaise(1999, 3)).toBe(5997);
    expect(money.formatPaiseINR(1250)).toBe("₹12.50");
  });

  test("rejects negative, NaN, and non-integer paise", () => {
    expect(() => money.rupeesToPaise(-1)).toThrow();
    expect(() => money.rupeesToPaise(NaN)).toThrow();
    expect(() => money.assertIntegerPaise(12.5)).toThrow();
    expect(() => money.assertIntegerPaise(-10)).toThrow();
  });
});

describe("Payment secret helper (4.3)", () => {
  const origHmac = process.env.PAYMENT_HMAC_SECRET;
  const origWebhook = process.env.PAYMENT_WEBHOOK_SECRET;

  afterEach(() => {
    process.env.PAYMENT_HMAC_SECRET = origHmac;
    process.env.PAYMENT_WEBHOOK_SECRET = origWebhook;
  });

  test("throws when secrets are missing or shorter than 16 chars", () => {
    delete process.env.PAYMENT_HMAC_SECRET;
    delete process.env.PAYMENT_WEBHOOK_SECRET;
    expect(() => secretHelper.getHmacSecret()).toThrow(/16 characters/);
    expect(() => secretHelper.getWebhookSecret()).toThrow(/16 characters/);

    process.env.PAYMENT_HMAC_SECRET = "too-short";
    process.env.PAYMENT_WEBHOOK_SECRET = "too-short";
    expect(() => secretHelper.getHmacSecret()).toThrow(/16 characters/);
    expect(() => secretHelper.getWebhookSecret()).toThrow(/16 characters/);
  });
});

describe("Payment webhook, idempotency, refunds, and ledger sync", () => {
  let state;
  let fakeConn;

  beforeEach(() => {
    state = {
      queries: [],
      committed: false,
      rolledBack: false,
      existingEvents: [],
      intent: {
        payment_id: "PAY-2026-TEST",
        user_id: "user1",
        status: "PENDING",
        amount: 100.0,
        amount_paise: 10000,
        amount_captured: 0,
        amount_captured_paise: 0,
        amount_refunded: 0,
        amount_refunded_paise: 0,
        currency: "INR",
        attempt_count: 0,
        max_attempts: 3,
        expires_at: new Date(Date.now() + 10 * 60 * 1000),
        signature_token: secretHelper.signIntent({ paymentId: "PAY-2026-TEST", userId: "user1", amount: 100 }),
        order_refs_json: JSON.stringify({ mode: "orders", existingOrders: [] }),
      },
      txns: [
        {
          transaction_id: "TXN-1",
          payment_id: "PAY-2026-TEST",
          order_id: "ORD-1",
          amount: 100,
          amount_paise: 10000,
          refunded_amount: 0,
          refunded_amount_paise: 0,
          status: "CAPTURED",
        },
      ],
    };

    fakeConn = {
      beginTransaction: async () => {},
      commit: async () => { state.committed = true; },
      rollback: async () => { state.rolledBack = true; },
      release: () => {},
      query: async (sql, params = []) => {
        state.queries.push({ sql, params });
        if (sql.includes("FROM payment_gateway_events")) return [state.existingEvents];
        if (sql.includes("FROM payment_intents WHERE payment_id")) return [[state.intent]];
        if (sql.includes("FROM payment_attempts WHERE idempotency_key")) return [[]];
        if (sql.includes("FROM payment_transactions WHERE idempotency_key")) return [[]];
        if (sql.includes("FROM payment_transactions WHERE payment_id")) return [state.txns];
        if (sql.includes("UPDATE payment_intents SET amount_refunded")) {
          state.intent.amount_refunded = params[0];
          state.intent.amount_refunded_paise = params[1];
          state.intent.status = params[2];
        }
        if (sql.includes("UPDATE payment_transactions SET refunded_amount = ?, refunded_amount_paise = ?")) {
          state.txns[0].refunded_amount = params[0];
          state.txns[0].refunded_amount_paise = params[1];
          state.txns[0].status = params[2];
        }
        return [{ affectedRows: 1 }];
      },
    };

    mockPool = { getConnection: async () => fakeConn };
    jest.spyOn(Order, "updateMany").mockResolvedValue({ modifiedCount: 1 });
    jest.spyOn(Order, "updateOne").mockResolvedValue({ modifiedCount: 1 });
  });

  afterEach(() => {
    mockPool = null;
    jest.restoreAllMocks();
  });

  test("verifyAndCapturePayment requires idempotencyKey >= 8 chars (4.6)", async () => {
    const resMissing = mockRes();
    await paymentCtrl.verifyAndCapturePayment(
      { body: { paymentId: "PAY-2026-TEST", signatureToken: "abc", method: "upi" }, user: { _id: "user1", role: "customer" }, ip: "127.0.0.1" },
      resMissing,
      (e) => { throw e; }
    );
    expect(resMissing.statusCode).toBe(400);
    expect(resMissing.body.code).toBe("VALIDATION_FAILED");

    const resShort = mockRes();
    await paymentCtrl.verifyAndCapturePayment(
      { body: { paymentId: "PAY-2026-TEST", signatureToken: "abc", method: "upi", idempotencyKey: "1234567" }, user: { _id: "user1", role: "customer" }, ip: "127.0.0.1" },
      resShort,
      (e) => { throw e; }
    );
    expect(resShort.statusCode).toBe(400);
    expect(state.queries).toHaveLength(0);
  });

  test("gatewayWebhook enforces raw-body HMAC with 401 before DB writes and deduplicates (4.2)", async () => {
    const raw = Buffer.from('{  "eventId": "evt_100", "eventType": "payment.captured", "paymentId": "PAY-2026-TEST" }');

    const resNoSig = mockRes();
    await paymentCtrl.gatewayWebhook({ body: raw, headers: {}, ip: "127.0.0.1" }, resNoSig, (e) => { throw e; });
    expect(resNoSig.statusCode).toBe(401);
    expect(state.queries).toHaveLength(0);

    const reserialized = JSON.stringify(JSON.parse(raw.toString("utf8")));
    const wrongSig = secretHelper.computeHmacHex(reserialized, process.env.PAYMENT_WEBHOOK_SECRET);
    const resWrongSig = mockRes();
    await paymentCtrl.gatewayWebhook(
      { body: raw, headers: { "x-webhook-signature": wrongSig }, ip: "127.0.0.1" },
      resWrongSig,
      (e) => { throw e; }
    );
    expect(resWrongSig.statusCode).toBe(401);
    expect(state.queries).toHaveLength(0);

    const goodSig = secretHelper.computeHmacHex(raw, process.env.PAYMENT_WEBHOOK_SECRET);
    const resOk = mockRes();
    await paymentCtrl.gatewayWebhook(
      { body: raw, headers: { "x-webhook-signature": goodSig }, ip: "127.0.0.1" },
      resOk,
      (e) => { throw e; }
    );
    expect(resOk.statusCode).toBe(200);
    expect(resOk.body.updatedStatus).toBe("CAPTURED");
    expect(state.committed).toBe(true);

    state.existingEvents = [{ id: 1 }];
    state.committed = false;
    state.rolledBack = false;
    const resDup = mockRes();
    await paymentCtrl.gatewayWebhook(
      { body: raw, headers: { "x-webhook-signature": goodSig }, ip: "127.0.0.1" },
      resDup,
      (e) => { throw e; }
    );
    expect(resDup.statusCode).toBe(200);
    expect(resDup.body.deduplicated).toBe(true);
    expect(state.rolledBack).toBe(true);
  });

  test("reconciliation: cumulative partial refunds never exceed captured paise (4.10)", async () => {
    state.intent.status = "CAPTURED";
    state.intent.amount_captured = 100;
    state.intent.amount_captured_paise = 10000;

    // Refund ₹33.33 + ₹33.33 + ₹33.34 = ₹100.00 (10000 paise exactly)
    const parts = [33.33, 33.33, 33.34];
    for (let i = 0; i < parts.length; i++) {
      const res = mockRes();
      await paymentCtrl.refundPayment(
        { params: { paymentId: "PAY-2026-TEST" }, body: { amount: parts[i], reason: "partial" }, user: { _id: "admin1", role: "admin" }, ip: "127.0.0.1" },
        res,
        (e) => { throw e; }
      );
      expect(res.statusCode).toBe(200);
    }

    expect(state.intent.amount_refunded_paise).toBe(10000);
    expect(state.intent.amount_refunded_paise).toBeLessThanOrEqual(state.intent.amount_captured_paise);
    expect(state.intent.status).toBe("REFUNDED");

    // Any further refund must be rejected
    const resOver = mockRes();
    await paymentCtrl.refundPayment(
      { params: { paymentId: "PAY-2026-TEST" }, body: { amount: 0.01, reason: "over" }, user: { _id: "admin1", role: "admin" }, ip: "127.0.0.1" },
      resOver,
      (e) => { throw e; }
    );
    expect(resOver.statusCode).toBe(400);
    expect(state.intent.amount_refunded_paise).toBe(10000);
  });

  test("direct order fails loudly if MySQL ledger is unavailable (4.7)", async () => {
    mockPool = null;
    jest.spyOn(Product, "findOne").mockResolvedValue({
      _id: crypto.randomBytes(12).toString("hex"),
      title: "Test Model",
      category: "3D Model",
      price: 50,
      status: "published",
    });
    const orderCtrl = require("../src/Modules/Order/order.controller");

    let errCaught = null;
    await orderCtrl.createOrder(
      { body: { productId: "507f1f77bcf86cd799439012" }, user: { _id: "507f1f77bcf86cd799439011", email: "t@e.com", role: "customer" }, ip: "127.0.0.1" },
      mockRes(),
      (e) => { errCaught = e; }
    );
    expect(errCaught).toBeTruthy();
    expect(errCaught.status).toBe(503);
    expect(errCaught.code).toBe("PAYMENT_DB_UNAVAILABLE");
  });
});
