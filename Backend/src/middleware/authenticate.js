const jwt = require("jsonwebtoken");
const User = require("../Modules/User/user.model");
const { AUTH_COOKIE_NAME } = require("./csrf");

/**
 * authenticate — verifies JWT from Authorization: Bearer header OR httpOnly cookie
 * and loads req.user. Never accepts tokens from URL query parameters.
 * Also enforces user.tokenVersion so logout/password-reset revokes tokens server-side.
 */
const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  let token = null;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.split(" ")[1];
  } else if (req.cookies && req.cookies[AUTH_COOKIE_NAME]) {
    token = req.cookies[AUTH_COOKIE_NAME];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      code: "AUTH_REQUIRED",
      message: "Authentication token required",
    });
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select("-password");
    if (!user) {
      return res.status(401).json({
        success: false,
        code: "AUTH_REQUIRED",
        message: "User no longer exists",
      });
    }
    const tokenTv = typeof decoded.tv === "number" ? decoded.tv : 0;
    const userTv = typeof user.tokenVersion === "number" ? user.tokenVersion : 0;
    if (tokenTv !== userTv) {
      return res.status(401).json({
        success: false,
        code: "AUTH_REQUIRED",
        message: "Session has been revoked. Please log in again.",
      });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      code: "AUTH_REQUIRED",
      message: "Invalid or expired token",
    });
  }
};

/**
 * requireRole(...roles) — must come after authenticate.
 * Usage: router.patch("/:id/status", authenticate, requireRole("admin"), handler)
 */
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      code: "FORBIDDEN",
      message: "You do not have permission to perform this action",
    });
  }
  next();
};

module.exports = { authenticate, requireRole };
