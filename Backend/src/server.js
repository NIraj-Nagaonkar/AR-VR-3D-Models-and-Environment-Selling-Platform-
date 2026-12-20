const path    = require("path");
const express = require("express");
const dotenv  = require("dotenv");
const cors    = require("cors");
const helmet  = require("helmet");
const rateLimit = require("express-rate-limit");
const connectDB    = require("./config/db");
const { initMySQL, isMySQLConnected } = require("./config/mysql");
const errorHandler = require("./middleware/errorHandler");

// ── Environment ───────────────────────────────────────────────────────────────
// Load Backend/.env first, then the project-root .env. dotenv never overrides a
// value that is already set, so Backend/.env wins on conflicts. Previously only
// Backend/.env was loaded, which silently dropped UNITY_EDITOR_PATH /
// UNITY_PROJECT_PATH (they live in the root .env) and Unity never ran.
dotenv.config({ path: path.join(__dirname, "..", ".env") });
dotenv.config({ path: path.join(__dirname, "..", "..", ".env") });

// Fail fast if secrets are missing — never fall back to insecure defaults
if (!process.env.JWT_SECRET) {
  console.error("FATAL: JWT_SECRET is not set in .env. Refusing to start.");
  process.exit(1);
}
if (!process.env.MONGO_URI) {
  console.error("FATAL: MONGO_URI is not set in .env. Refusing to start.");
  process.exit(1);
}

// ── Database ──────────────────────────────────────────────────────────────────
connectDB();
initMySQL();

const app = express();

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }, // allow front-end to load images
  contentSecurityPolicy: {
    directives: {
      defaultSrc:  ["'self'"],
      scriptSrc:   [
        "'self'",
        "'unsafe-inline'",                // allow inline onclick handlers in HTML pages
        "https://cdnjs.cloudflare.com",   // Three.js CDN
        "https://cdn.jsdelivr.net",       // OrbitControls & Three.js addons
        "https://fonts.googleapis.com",
      ],
      styleSrc:    [
        "'self'",
        "'unsafe-inline'",          // allow inline styles
        "https://cdnjs.cloudflare.com",   // FontAwesome
        "https://fonts.googleapis.com",
      ],
      fontSrc:     [
        "'self'",
        "https://cdnjs.cloudflare.com",
        "https://fonts.gstatic.com",
      ],
      imgSrc:      ["'self'", "data:", "blob:", "https:"],
      // Workshop: Three.js / model-viewer modules and their Draco/Basis decoders load from these CDNs
      connectSrc:  ["'self'", "blob:", "data:", "https://cdn.jsdelivr.net", "https://www.gstatic.com"],
      mediaSrc:    [
        "'self'",
        "blob:",
        "https://storage.cdn-luma.com",
        "https://cdn.lumalabs.ai",
        "https://assets.lumalabs.ai",
        "https://*.lumalabs.ai",
        "https:"
      ],
      objectSrc:   ["'none'"],
      frameSrc:    ["'self'"],   // Workshop shows Needle Engine scenes in a same-site iframe
      workerSrc:   ["'self'", "blob:"],
      scriptSrcAttr: ["'unsafe-inline'"], // allow onclick="..." event attributes
    },
  },
}));

// ── CORS — restrict to known origins ─────────────────────────────────────────
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "http://localhost:5000").split(",").map(s => s.trim());
// Same-origin requests are always allowed. This matters for the Workshop's AR/VR mode:
// phones must open the site over HTTPS (e.g. through a cloudflared/ngrok tunnel), and the
// tunnel's address would otherwise be rejected here and break login on the phone.
app.use(cors((req, cb) => {
  const origin = req.headers.origin;
  let sameOrigin = false;
  try { sameOrigin = !!origin && new URL(origin).host === req.headers.host; } catch { /* bad header */ }
  // Allow requests with no origin (mobile apps, curl, Postman)
  if (!origin || sameOrigin || ALLOWED_ORIGINS.includes(origin)) return cb(null, { origin: true, credentials: true });
  cb(new Error("Not allowed by CORS"));
}));

// ── Body parsing ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// ── API rate limiter (never block static HTML/CSS/JS/media streams) ───────────
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000,
  skip: (req) => req.path.startsWith("/media/"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: "RATE_LIMIT", message: "Too many requests, please try again later." },
});
app.use("/api", globalLimiter);

// Stricter limiter for auth endpoints (skip GET /me checks)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  skip: (req) => req.method === "GET",
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: "RATE_LIMIT", message: "Too many login attempts. Please wait 15 minutes." },
});

// ── Routes ────────────────────────────────────────────────────────────────────
const userRoutes     = require("./Modules/User/user.routes");
const productRoutes  = require("./Modules/Product/product.routes");
const requestRoutes  = require("./Modules/Request/request.routes");
const chatRoutes     = require("./Modules/Chat/chat.routes");
const lumaRoutes     = require("./Modules/Luma/luma.routes");
const agentRoutes    = require("./Modules/Agent/agent.routes");
const mediaRoutes    = require("./Modules/Media/media.routes");
const orderRoutes    = require("./Modules/Order/order.routes");
const paymentRoutes  = require("./Modules/Payment/payment.routes");
const workshopRoutes = require("./Modules/Workshop/workshop.routes");

app.use("/api/users",    authLimiter, userRoutes);
app.use("/api/products", productRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/chat",     chatRoutes);
app.use("/api/luma",     lumaRoutes);
app.use("/api/agent",    agentRoutes);
app.use("/api/media",    mediaRoutes);
app.use("/api/orders",   orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/workshop", workshopRoutes);

// ── Static files ──────────────────────────────────────────────────────────────
const frontendDir = path.join(__dirname, "..", "..", "Front-end");
const assetsDir   = path.join(__dirname, "..", "..", "Assets");

// Workshop Needle Engine player: needs WebAssembly + workers, so it gets its own (looser) CSP.
// Everything else keeps the strict policy above.
app.get(["/Customer/workshop/needle.html", "/Front-end/Customer/workshop/needle.html"], (req, res) => {
  res.setHeader("Content-Security-Policy", require("./Modules/Workshop/needle").NEEDLE_CSP);
  res.setHeader("Permissions-Policy", "xr-spatial-tracking=(self), camera=(self), gyroscope=(self), accelerometer=(self)");
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(frontendDir, "Customer", "workshop", "needle.html"));
});

app.use(express.static(frontendDir));
app.use("/Front-end", express.static(frontendDir));
app.use("/Assets",    express.static(assetsDir));

// NOTE: /uploads is intentionally NOT served statically.
// Blueprint files are private — serve via signed URLs in Phase 3.

// ── Page routes ───────────────────────────────────────────────────────────────
app.get("/",          (req, res) => res.redirect("/Login/login.html"));
app.get("/login",     (req, res) => res.redirect("/Login/login.html"));
app.get("/signup",    (req, res) => res.redirect("/Login/sign-up.html"));
app.get("/admin",     (req, res) => res.redirect("/Admin/Admin.html"));
app.get("/ai-agent",  (req, res) => res.redirect("/Admin/AiAgent.html"));
app.get("/workspace", (req, res) => res.redirect("/Customer/Workspace.html"));
app.get("/customer",  (req, res) => res.redirect("/Customer/Customer.html"));
app.get("/cart",      (req, res) => res.redirect("/Customer/Cart.html"));
app.get("/orders",    (req, res) => res.redirect("/Customer/Orders.html"));

// ── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Ather3D API is running",
    mysql: isMySQLConnected(),
    timestamp: new Date().toISOString(),
  });
});

// ── 404 for unhandled API requests ──────────────────────────────────────────
app.all("/api/*", (req, res) => {
  res.status(404).json({ success: false, code: "NOT_FOUND", message: `API route ${req.method} ${req.originalUrl} not found` });
});

// ── Global error handler (must be last) ──────────────────────────────────────
app.use(errorHandler);

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
