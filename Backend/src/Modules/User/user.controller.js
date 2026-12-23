const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const User = require("./user.model");
const { logger } = require("../../config/logger");
const { issueAuthCookies, ensureCsrfCookie, clearAuthCookies } = require("../../middleware/csrf");

async function sendPasswordResetEmail({ to, name, resetUrl }) {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const host = process.env.SMTP_HOST;
  if (!user || !pass) return { sent: false, reason: "SMTP_NOT_CONFIGURED" };

  const port = Number(process.env.SMTP_PORT) || 587;
  const transportConfig = host
    ? { host, port, secure: port === 465, auth: { user, pass } }
    : { service: "gmail", auth: { user, pass } };

  const transporter = nodemailer.createTransport(transportConfig);
  const from = process.env.SMTP_FROM || `"Aether3D" <${user}>`;
  const rawName = name || "there";
  const safeHtmlName = String(rawName)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  await transporter.sendMail({
    from,
    to,
    subject: "Reset your Aether3D password",
    text: `Hi ${rawName},\n\nClick the link below to reset your Aether3D password (valid for 1 hour):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#0f172a;color:#e2e8f0;border-radius:10px;">
        <h2 style="margin:0 0 12px;color:#38bdf8;">Aether3D Password Reset</h2>
        <p style="margin:0 0 16px;line-height:1.5;">Hi ${safeHtmlName},</p>
        <p style="margin:0 0 20px;line-height:1.5;">Click the button below to set a new password. This link expires in 1 hour.</p>
        <a href="${resetUrl}" style="display:inline-block;padding:12px 22px;background:#0284c7;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Reset Password</a>
        <p style="margin:20px 0 0;font-size:12px;color:#94a3b8;word-break:break-all;">Or copy this link: ${resetUrl}</p>
      </div>
    `,
  });

  logger.info({ to }, "Password reset email sent");
  return { sent: true };
}

const generateToken = (user) =>
  jwt.sign(
    {
      id: user._id,
      role: user.role,
      email: user.email,
      tv: typeof user.tokenVersion === "number" ? user.tokenVersion : 0,
    },
    process.env.JWT_SECRET,
    { expiresIn: "8h" }  // 8-hour session; revocable via tokenVersion on logout/reset
  );

// ── Signup ────────────────────────────────────────────────────────────────────
// @route  POST /api/users/signup
const signup = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "All fields are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Password must be at least 6 characters" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ success: false, code: "DUPLICATE_KEY", message: "Email already registered. Please log in." });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    // Role is always "customer" at signup.
    // Admin accounts are seeded via scripts/seedAdmin.js — not by email matching.
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: "customer",
    });

    const token = generateToken(user);
    issueAuthCookies(res, req, token);
    res.status(201).json({
      success: true,
      message: "Account created successfully",
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    next(err);
  }
};

// ── Login ─────────────────────────────────────────────────────────────────────
// @route  POST /api/users/login
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    // Explicitly select password since it has select:false on the model
    const user = await User.findOne({ email: normalizedEmail }).select("+password");
    if (!user) {
      return res.status(401).json({ success: false, code: "AUTH_REQUIRED", message: "Invalid email or password" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, code: "AUTH_REQUIRED", message: "Invalid email or password" });
    }

    const token = generateToken(user);
    issueAuthCookies(res, req, token);
    res.json({
      success: true,
      message: "Login successful",
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    next(err);
  }
};

// ── Logout (server-side revocation via tokenVersion) ─────────────────────────
// @route  POST /api/users/logout   (protected)
const logout = async (req, res, next) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
    clearAuthCookies(res, req);
    res.json({ success: true, message: "Logged out successfully" });
  } catch (err) {
    next(err);
  }
};

// ── Get current user ──────────────────────────────────────────────────────────
// @route  GET /api/users/me   (protected by authenticate middleware)
const getMe = async (req, res) => {
  ensureCsrfCookie(res, req);
  res.json({ success: true, user: req.user });
};

// ── Forgot Password ───────────────────────────────────────────────────────────
// @route  POST /api/users/forgot-password
const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Email is required" });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });

    // Always respond generically — don't leak whether the email is registered
    if (!user) {
      return res.json({ success: true, message: "If that email is registered you will receive a reset link." });
    }

    // Generate a raw token and store its SHA-256 hash (never store plain token)
    const rawToken = crypto.randomBytes(32).toString("hex");
    const hashedToken = crypto.createHash("sha256").update(rawToken).digest("hex");

    user.passwordResetToken   = hashedToken;
    user.passwordResetExpires = Date.now() + 60 * 60 * 1000; // 1 hour
    await user.save({ validateBeforeSave: false });

    // Build reset URL using fixed APP_URL / RENDER_EXTERNAL_URL instead of request's Host header
    const baseUrl  = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:5000").replace(/\/+$/, "");
    const resetUrl = `${baseUrl}/Login/reset-password.html?token=${rawToken}`;

    // Send email if SMTP is configured
    let emailSent = false;
    try {
      const mailRes = await sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl });
      emailSent = mailRes.sent;
      if (!mailRes.sent && process.env.NODE_ENV !== "development") {
        (req.log || logger).warn({ email: user.email }, "Password reset requested, but SMTP_USER/SMTP_PASS are not configured");
      }
    } catch (mailErr) {
      (req.log || logger).error({ err: mailErr }, "Failed to send password reset email");
    }

    // Log to server logger in development when no email service is configured
    if (!emailSent && process.env.NODE_ENV === "development") {
      (req.log || logger).info({ email: user.email }, "Password reset link generated in development (SMTP not configured)");
    }

    const responsePayload = { success: true, message: "If that email is registered you will receive a reset link." };

    // ONLY return devResetUrl when NODE_ENV is explicitly 'development'
    if (process.env.NODE_ENV === "development") {
      responsePayload.devResetUrl = resetUrl;
    }

    res.json(responsePayload);
  } catch (err) {
    next(err);
  }
};

// ── Reset Password ────────────────────────────────────────────────────────────
// @route  POST /api/users/reset-password/:token
const resetPassword = async (req, res, next) => {
  try {
    const { token } = req.params;
    const { password } = req.body;

    if (!token || !password) {
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Token and new password are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Password must be at least 6 characters" });
    }

    // Hash the incoming raw token and look it up
    const hashedToken = crypto.createHash("sha256").update(token).digest("hex");

    const user = await User.findOne({
      passwordResetToken:   hashedToken,
      passwordResetExpires: { $gt: Date.now() },
    }).select("+passwordResetToken +passwordResetExpires");

    if (!user) {
      return res.status(400).json({ success: false, code: "VALIDATION_FAILED", message: "Reset link is invalid or has expired." });
    }

    user.password             = await bcrypt.hash(password, 12);
    user.passwordResetToken   = undefined;
    user.passwordResetExpires = undefined;
    user.tokenVersion         = (user.tokenVersion || 0) + 1;
    await user.save();

    res.json({ success: true, message: "Password reset successful. You can now log in." });
  } catch (err) {
    next(err);
  }
};

module.exports = { signup, login, logout, getMe, forgotPassword, resetPassword };
