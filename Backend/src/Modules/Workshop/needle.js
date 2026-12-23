/**
 * Workshop ↔ Needle Engine support.
 *
 * Needle Engine (https://needle.tools) exports Unity scenes to the web: animations, Animator, Timeline,
 * particle systems, lightmaps, skybox, Shader Graph materials and TypeScript components, with
 * WebXR (VR on Quest / Vision Pro, AR on Android, AR on iPhone via Quick Look / App Clip).
 *
 * The Workshop accepts two kinds of Needle output:
 *   1. "needle-glb"   — the scene .glb Needle writes to the web project's assets/ folder.
 *                       Played by Front-end/Customer/workshop/needle.html with the <needle-engine>
 *                       web component. Built-in Needle components work; custom TypeScript scripts don't.
 *   2. "needle-build" — the whole production web build (dist folder) zipped.
 *                       Served as-is, so custom TypeScript scripts (e.g. an ocean simulation) also run.
 *
 * Both are private: the browser gets a short-lived "view ticket" (signed token in the URL path)
 * because <needle-engine> and iframes cannot send the login header.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const BUILDS_ROOT = path.resolve(
  process.env.WORKSHOP_BUILDS_DIR || path.join(__dirname, "..", "..", "..", "uploads", "workshop-builds")
);
const MAX_BUILD_MB = Number(process.env.WORKSHOP_MAX_BUILD_MB) || 500; // uncompressed
const MAX_BUILD_FILES = 8000;
const TICKET_HOURS = Number(process.env.WORKSHOP_TICKET_HOURS) || 4;

// Content Security Policy for Needle pages and builds only (the rest of the site keeps the strict one).
// Needle needs WebAssembly (Draco/KTX2/physics), web workers and its own CDN for decoders.
const NEEDLE_CSP = [
  "default-src 'self' https: data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net https://unpkg.com https://cdn.needle.tools https://www.gstatic.com",
  "worker-src 'self' blob:",
  "connect-src 'self' https: wss: data: blob:",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: data: blob:",
  "style-src 'self' 'unsafe-inline' https:",
  "font-src 'self' https: data:",
  "frame-ancestors 'self'",
].join("; ");

function fail(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  e.code = status === 400 ? "VALIDATION_FAILED" : "ERROR";
  return e;
}

/** Read the JSON chunk of a .glb (returns null if it is not a valid glb). */
function glbJson(buffer) {
  try {
    if (buffer.toString("ascii", 0, 4) !== "glTF") return null;
    const len = buffer.readUInt32LE(12);
    if (buffer.toString("ascii", 16, 20) !== "JSON") return null;
    return JSON.parse(buffer.toString("utf8", 20, 20 + len));
  } catch { return null; }
}

/** True if the glb was exported by Needle Engine (it carries NEEDLE_* glTF extensions). */
function isNeedleGlb(buffer) {
  const j = glbJson(buffer);
  const used = (j && j.extensionsUsed) || [];
  return used.some((e) => /^NEEDLE_/i.test(e));
}

const isZip = (b) => b && b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05);

function buildDir(id) {
  return path.join(BUILDS_ROOT, String(id));
}

/**
 * Unzip a Needle production build into uploads/workshop-builds/<id>/.
 * Finds the folder that holds index.html (e.g. "dist/") and keeps only that folder.
 * Rejects unsafe paths ("zip slip"), too many files and oversized archives.
 */
async function extractBuild(buffer, id) {
  let AdmZip;
  try { AdmZip = require("adm-zip"); } catch {
    throw fail('The Workshop needs the "adm-zip" package for Needle builds. Run: npm install', 500);
  }
  if (!isZip(buffer)) throw fail("That file is not a .zip archive.");

  const zip = new AdmZip(buffer);
  const entries = zip.getEntries().filter((e) => !e.isDirectory);
  if (!entries.length) throw fail("The .zip is empty.");
  if (entries.length > MAX_BUILD_FILES) throw fail(`The build has too many files (max ${MAX_BUILD_FILES}).`);

  let total = 0;
  for (const e of entries) {
    const name = e.entryName.replace(/\\/g, "/");
    if (name.startsWith("/") || name.split("/").includes("..") || /^[a-zA-Z]:/.test(name)) {
      throw fail(`Unsafe path inside the .zip: ${name}`);
    }
    total += e.header.size;
    if (total > MAX_BUILD_MB * 1024 * 1024) throw fail(`The build is bigger than ${MAX_BUILD_MB} MB when unzipped.`);
  }

  // The web build's root = the shallowest folder that contains index.html (ignore macOS junk)
  const indexes = entries
    .map((e) => e.entryName.replace(/\\/g, "/"))
    .filter((n) => /(^|\/)index\.html$/i.test(n) && !n.startsWith("__MACOSX/"))
    .sort((a, b) => a.split("/").length - b.split("/").length);
  if (!indexes.length) {
    throw fail("No index.html found. Zip the Needle production build folder (usually 'dist'), not the Unity project.");
  }
  const rootPrefix = indexes[0].slice(0, indexes[0].length - "index.html".length);

  // Extract into a temp folder, then swap it in (so a failed upload never breaks a working model)
  const finalDir = buildDir(id);
  const tmpDir = `${finalDir}.tmp-${crypto.randomBytes(4).toString("hex")}`;
  await fs.promises.mkdir(tmpDir, { recursive: true });
  let files = 0, size = 0;
  try {
    for (const e of entries) {
      const name = e.entryName.replace(/\\/g, "/");
      if (!name.startsWith(rootPrefix) || name.startsWith("__MACOSX/")) continue;
      const rel = name.slice(rootPrefix.length);
      const target = path.resolve(tmpDir, rel);
      if (!target.startsWith(tmpDir + path.sep)) continue; // belt and braces
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      const data = e.getData();
      size += data.length;
      if (size > MAX_BUILD_MB * 1024 * 1024) {
        throw fail(`The build exceeds ${MAX_BUILD_MB} MB when unzipped.`);
      }
      await fs.promises.writeFile(target, data);
      files++;
    }
    await fs.promises.rm(finalDir, { recursive: true, force: true });
    await fs.promises.rename(tmpDir, finalDir);
  } catch (err) {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  const notes = [`Needle web build installed (${files} files, ${(size / 1048576).toFixed(1)} MB).`];
  const html = await fs.promises.readFile(path.join(finalDir, "index.html"), "utf8").catch(() => "");
  if (/(src|href)="\/(?!\/)/i.test(html)) {
    notes.push("index.html uses root paths (\"/assets/...\"). They are rewritten when served, but set base: './' in the Needle project's vite.config to be safe.");
  }
  if (!/needle/i.test(html)) notes.push("This build does not look like a Needle Engine build — it will still be shown as a web page.");
  return { entry: "index.html", files, size, notes };
}

async function removeBuild(id) {
  await fs.promises.rm(buildDir(id), { recursive: true, force: true }).catch(() => {});
}

/** Resolve a requested build file safely inside the model's build folder. */
function resolveBuildFile(id, relPath) {
  const root = buildDir(id);
  let decoded;
  try { decoded = decodeURIComponent(relPath || "index.html"); } catch { return null; }
  const target = path.resolve(root, decoded);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

// ── View tickets ────────────────────────────────────────────────────────────
function issueTicket(modelId) {
  return jwt.sign({ mid: String(modelId), typ: "ws-view" }, process.env.JWT_SECRET, { expiresIn: `${TICKET_HOURS}h` });
}

function verifyTicket(ticket, modelId) {
  try {
    const p = jwt.verify(ticket, process.env.JWT_SECRET);
    return p && p.typ === "ws-view" && p.mid === String(modelId);
  } catch { return false; }
}

module.exports = {
  NEEDLE_CSP, BUILDS_ROOT, isNeedleGlb, isZip, extractBuild, removeBuild, resolveBuildFile,
  issueTicket, verifyTicket, TICKET_HOURS,
};
