const crypto = require("crypto");

const AUTH_COOKIE_NAME = "ather_token";
const CSRF_COOKIE_NAME = "ather_csrf";
const CSRF_HEADER_NAME = "x-csrf-token";
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8 hours

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function isSecureRequest(req) {
  if (process.env.NODE_ENV === "production") return true;
  if (req && req.secure) return true;
  const proto = req?.headers?.["x-forwarded-proto"];
  if (typeof proto === "string" && proto.split(",")[0].trim().toLowerCase() === "https") return true;
  return false;
}

function generateCsrfToken() {
  return crypto.randomBytes(24).toString("hex");
}

function baseCookieOptions(req, httpOnly) {
  return {
    httpOnly,
    sameSite: "strict",
    secure: isSecureRequest(req),
    path: "/",
  };
}

function issueAuthCookies(res, req, token) {
  const csrfToken = generateCsrfToken();
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...baseCookieOptions(req, true),
    maxAge: SESSION_MAX_AGE_MS,
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...baseCookieOptions(req, false),
    maxAge: SESSION_MAX_AGE_MS,
  });
  return csrfToken;
}

function ensureCsrfCookie(res, req) {
  if (req.cookies && req.cookies[CSRF_COOKIE_NAME]) {
    return req.cookies[CSRF_COOKIE_NAME];
  }
  const csrfToken = generateCsrfToken();
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...baseCookieOptions(req, false),
    maxAge: SESSION_MAX_AGE_MS,
  });
  return csrfToken;
}

function clearAuthCookies(res, req) {
  res.clearCookie(AUTH_COOKIE_NAME, baseCookieOptions(req, true));
  res.clearCookie(CSRF_COOKIE_NAME, baseCookieOptions(req, false));
}

function safeEqual(aStr, bStr) {
  if (typeof aStr !== "string" || typeof bStr !== "string") return false;
  const a = Buffer.from(aStr, "utf8");
  const b = Buffer.from(bStr, "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const CSRF_EXEMPT_PREFIXES = [
  "/api/users/login",
  "/api/users/signup",
  "/api/users/forgot-password",
  "/api/users/reset-password",
  "/api/payments/webhook",
];

/**
 * Double-submit cookie CSRF protection for cookie-authenticated state-changing requests.
 * Requests authenticating purely via Authorization: Bearer are exempt (browsers cannot
 * attach custom Authorization headers cross-site without CORS approval).
 */
function csrfProtect(req, res, next) {
  if (!UNSAFE_METHODS.has(req.method)) return next();

  const fullPath = (req.originalUrl || req.path || "").split("?")[0].replace(/\/+$/, "").toLowerCase();
  if (CSRF_EXEMPT_PREFIXES.some((p) => fullPath === p || fullPath.startsWith(`${p}/`))) {
    return next();
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) return next();

  const hasAuthCookie = Boolean(req.cookies && req.cookies[AUTH_COOKIE_NAME]);
  if (!hasAuthCookie) return next();

  const cookieToken = req.cookies[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME];
  if (!safeEqual(cookieToken, typeof headerToken === "string" ? headerToken.trim() : "")) {
    return res.status(403).json({
      success: false,
      code: "CSRF_INVALID",
      message: "Invalid or missing CSRF token.",
    });
  }

  return next();
}

module.exports = {
  AUTH_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  isSecureRequest,
  issueAuthCookies,
  ensureCsrfCookie,
  clearAuthCookies,
  csrfProtect,
};
