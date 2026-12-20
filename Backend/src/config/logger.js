const crypto = require("crypto");
const pino = require("pino");

const REDACT_PATHS = [
  "password",
  "token",
  "authorization",
  "cookie",
  "cardNumber",
  "cvv",
  "signatureToken",
  "secret",
  "apiKey",
  "*.password",
  "*.token",
  "*.authorization",
  "*.cookie",
  "*.cardNumber",
  "*.cvv",
  "*.signatureToken",
  "req.headers.authorization",
  "req.headers.cookie",
  "req.body.password",
  "req.body.token",
  "req.body.cardNumber",
  "req.body.cvv",
  "req.body.details.cardNumber",
  "req.body.details.cvv",
  "req.body.signatureToken",
];

const logger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === "test" ? "silent" : "info"),
  base: { service: "ather3d-api" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: REDACT_PATHS,
    censor: "[REDACTED]",
  },
});

const SAFE_REQ_ID = /^[a-zA-Z0-9._-]{1,64}$/;

/**
 * Attach a correlation ID (req.id) and child logger (req.log) to every request,
 * echo X-Request-Id in the response, and emit a structured completion log.
 */
function requestIdMiddleware(req, res, next) {
  const incoming = typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"].trim() : "";
  const reqId = SAFE_REQ_ID.test(incoming) ? incoming : crypto.randomUUID();
  const startedAt = Date.now();

  req.id = reqId;
  req.log = logger.child({ reqId });
  res.setHeader("X-Request-Id", reqId);

  res.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
    req.log[level](
      {
        method: req.method,
        path: req.originalUrl ? req.originalUrl.split("?")[0] : req.path,
        statusCode: res.statusCode,
        durationMs,
        userId: req.user ? String(req.user._id) : undefined,
      },
      "request completed"
    );
  });

  next();
}

module.exports = { logger, requestIdMiddleware };
