/**
 * Workshop converter — turns whatever an admin uploads into a web-ready, optimised .glb.
 *
 *   .unitypackage → unpacked into its original Assets/ folders → best model inside is picked
 *   .fbx          → converted with FBX2glTF (keeps hierarchy, names, embedded textures, animations)
 *   .glb          → kept as-is
 *   then every model is optimised for phones/headsets:
 *     - FBX "Phong" materials (which come out metallic/grey) are made matte
 *     - textures resized to max 2048 px and compressed to WebP (keeps transparency)
 *     - vertex data quantised, duplicates removed
 *     - empty marker objects (VR_Start, FX_*, WindDir_*) are KEPT — the viewer uses them
 *
 * What cannot be converted (C# scripts, particle systems, custom shaders) is reported back
 * in `notes` so the admin knows to add those as Workshop effects instead.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const MAX_TEXTURE = Number(process.env.WORKSHOP_MAX_TEXTURE) || 2048;

// Heavy libraries are loaded lazily so the server still starts if one is missing
function lib(name) {
  try { return require(name); } catch (err) {
    const e = new Error(`The Workshop converter needs the "${name}" package. Run: npm install`);
    e.status = 500;
    e.code = "CONVERTER_MISSING";
    throw e;
  }
}

const isGlb = (b) => b && b.length > 12 && b.toString("ascii", 0, 4) === "glTF" && b.readUInt32LE(4) === 2;
const isGzip = (b) => b && b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
const isFbx = (b) => b && b.length > 20 && b.toString("ascii", 0, 18) === "Kaydara FBX Binary";

async function tmpDir() {
  const dir = path.join(os.tmpdir(), `ather-ws-${crypto.randomBytes(6).toString("hex")}`);
  await fs.promises.mkdir(dir, { recursive: true });
  return dir;
}

/** Unpack a .unitypackage (gzip tar of GUID folders) back into Assets/... paths. */
async function unpackUnityPackage(buffer, workDir) {
  const tar = lib("tar");
  const rawDir = path.join(workDir, "raw");
  const outDir = path.join(workDir, "project");
  await fs.promises.mkdir(rawDir, { recursive: true });
  const pkgFile = path.join(workDir, "package.tgz");
  await fs.promises.writeFile(pkgFile, buffer);
  // node-tar refuses absolute paths and ".." entries by default
  await tar.x({ file: pkgFile, cwd: rawDir, strict: false });

  const files = [];
  for (const guid of await fs.promises.readdir(rawDir)) {
    const dir = path.join(rawDir, guid);
    const nameFile = path.join(dir, "pathname");
    const assetFile = path.join(dir, "asset");
    if (!fs.existsSync(nameFile) || !fs.existsSync(assetFile)) continue;
    const rel = (await fs.promises.readFile(nameFile, "utf8")).split("\n")[0].trim();
    // Keep only safe relative paths inside the project folder
    const target = path.resolve(outDir, rel);
    if (!rel || !target.startsWith(outDir + path.sep)) continue;
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.rename(assetFile, target);
    files.push({ rel, abs: target, size: (await fs.promises.stat(target)).size });
  }
  return files;
}

/** Choose the model to show from a package: a .glb if there is one, else the biggest .fbx. */
function pickModel(files) {
  const by = (ext) => files.filter((f) => f.rel.toLowerCase().endsWith(ext)).sort((a, b) => b.size - a.size);
  return by(".glb")[0] || by(".fbx")[0] || null;
}

function describeLeftovers(files) {
  const count = (re) => files.filter((f) => re.test(f.rel)).length;
  const notes = [];
  const scripts = count(/\.cs$/i), shaders = count(/\.(shader|shadergraph|hlsl)$/i), prefabs = count(/\.prefab$/i);
  const vfx = count(/\.(vfx|asset)$/i), scenes = count(/\.unity$/i);
  if (scripts) notes.push(`${scripts} C# script(s) were not converted (scripts can't run on the web). Add their visual effects in the Workshop under Explore → Live effects.`);
  if (shaders) notes.push(`${shaders} custom shader(s) were not converted; those surfaces use standard materials.`);
  if (prefabs || scenes) notes.push("Particle systems and scene setup inside prefabs/scenes are not part of the model. Recreate particles with Workshop effects, or put empty objects named FX_Fire, FX_Smoke, etc. in Unity.");
  if (vfx && !scripts) notes.push("Some Unity data assets were skipped.");
  return notes;
}

async function fbxToGlb(fbxPath, workDir) {
  const fbx2gltf = lib("fbx2gltf");
  // Make sure the bundled converter is executable (npm can drop the flag on Linux/macOS)
  try {
    const dir = path.dirname(require.resolve("fbx2gltf"));
    const bin = path.join(dir, "bin", os.type(), os.type() === "Windows_NT" ? "FBX2glTF.exe" : "FBX2glTF");
    if (os.type() !== "Windows_NT" && fs.existsSync(bin)) fs.chmodSync(bin, 0o755);
  } catch { /* best effort */ }
  const out = path.join(workDir, "converted.glb");
  await fbx2gltf(fbxPath, out, []);
  return fs.promises.readFile(out);
}

/** Optimise any glb buffer for the web. Returns the original buffer if optimisation fails. */
async function optimizeGlb(buffer, notes) {
  try {
    const { NodeIO, Logger } = lib("@gltf-transform/core");
    const { ALL_EXTENSIONS } = lib("@gltf-transform/extensions");
    const { dedup, prune, textureCompress, quantize } = lib("@gltf-transform/functions");
    const sharp = lib("sharp");

    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const doc = await io.readBinary(new Uint8Array(buffer));
    doc.setLogger(new Logger(Logger.Verbosity.ERROR));

    // FBX Phong materials are converted as 40% metallic → snow, rock, plastic look like grey metal
    let fixed = 0;
    for (const m of doc.getRoot().listMaterials()) {
      const fromFbx = m.getExtras() && m.getExtras().fromFBX;
      if (fromFbx && fromFbx.isTruePBR === false) {
        m.setMetallicFactor(0);
        m.setRoughnessFactor(Math.max(m.getRoughnessFactor(), 0.6));
        fixed++;
      }
      m.setExtras({});
    }
    if (fixed) notes.push(`Made ${fixed} material(s) matte (FBX materials convert as metallic).`);

    await doc.transform(
      dedup(),
      prune({ keepLeaves: true }), // keep empty marker objects: VR_Start, FX_*, WindDir_*
      textureCompress({ encoder: sharp, targetFormat: "webp", quality: 86, resize: [MAX_TEXTURE, MAX_TEXTURE] }),
      quantize(),
    );
    const out = Buffer.from(await io.writeBinary(doc));
    return isGlb(out) ? out : buffer;
  } catch (err) {
    if (err.code === "CONVERTER_MISSING") throw err;
    notes.push(`Optimisation was skipped (${err.message}); the model was kept as uploaded.`);
    return buffer;
  }
}

/**
 * @param {Buffer} buffer uploaded bytes
 * @param {string} fileName original file name
 * @param {{optimize?: boolean}} opts
 * @returns {Promise<{ glb: Buffer, notes: string[], source: string, originalSize: number }>}
 */
async function toWebGlb(buffer, fileName, { optimize = true } = {}) {
  const notes = [];
  const ext = path.extname(fileName || "").toLowerCase();
  let glb;
  let source = ext.replace(".", "") || "file";
  let workDir = null;

  try {
    if (isGlb(buffer)) {
      glb = buffer;
      source = "glb";
    } else if (isFbx(buffer) || ext === ".fbx") {
      workDir = await tmpDir();
      const fbxPath = path.join(workDir, "model.fbx");
      await fs.promises.writeFile(fbxPath, buffer);
      glb = await fbxToGlb(fbxPath, workDir);
      source = "fbx";
    } else if (isGzip(buffer) || ext === ".unitypackage") {
      workDir = await tmpDir();
      const files = await unpackUnityPackage(buffer, workDir);
      const model = pickModel(files);
      if (!model) {
        const count = (re) => files.filter((f) => re.test(f.rel)).length;
        const cs = count(/\.cs$/i);
        const scenes = count(/\.unity$/i);
        const prefabs = count(/\.prefab$/i);
        const other3d = count(/\.(obj|gltf|dae|stl|ply|blend)$/i);
        const found = [
          cs ? `${cs} C# script(s)` : "",
          scenes ? `${scenes} scene(s)` : "",
          prefabs ? `${prefabs} prefab(s)` : "",
          other3d ? `${other3d} other 3D file(s)` : "",
        ].filter(Boolean).join(", ");
        const detail = found ? `Found ${found} (${files.length} files total)` : `Found ${files.length} file(s)`;
        const e = new Error(
          `No .fbx or .glb 3D model was found inside this Unity package. ${detail}. ` +
          `Re-export the package from Unity with the 3D model/scene selected and "Include dependencies" checked, ` +
          `or export the scene directly as .glb (using glTFast, UnityGLTF, or Needle Engine).`
        );
        e.status = 400; e.code = "VALIDATION_FAILED";
        throw e;
      }
      notes.push(`Used ${model.rel} from the package.`);
      // Convert in place so textures referenced by relative path inside the package are found
      glb = model.rel.toLowerCase().endsWith(".glb") ? await fs.promises.readFile(model.abs) : await fbxToGlb(model.abs, workDir);
      notes.push(...describeLeftovers(files));
      source = "unitypackage";
    } else {
      const e = new Error("Unsupported file. Upload a .glb, .fbx or .unitypackage.");
      e.status = 400; e.code = "VALIDATION_FAILED";
      throw e;
    }

    if (!isGlb(glb)) {
      const e = new Error("The model could not be converted to glTF.");
      e.status = 400; e.code = "VALIDATION_FAILED";
      throw e;
    }
    const originalSize = glb.length;
    if (optimize) glb = await optimizeGlb(glb, notes);
    if (originalSize - glb.length > 100 * 1024) {
      notes.push(`Optimised from ${(originalSize / 1048576).toFixed(1)} MB to ${(glb.length / 1048576).toFixed(1)} MB.`);
    }
    return { glb, notes, source, originalSize };
  } catch (err) {
    if (!err.status && /Converter output/.test(err.message)) {
      err.status = 400;
      err.code = "VALIDATION_FAILED";
      err.message = "The FBX file could not be converted. Re-export it from Unity/Blender as binary FBX and try again.";
    }
    throw err;
  } finally {
    if (workDir) fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { toWebGlb, isGlb };
