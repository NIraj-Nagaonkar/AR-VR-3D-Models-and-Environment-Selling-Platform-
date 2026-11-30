/**
 * proceduralGlb.js
 * Builds a binary glTF 2.0 (.glb) preview of a build manifest for the Workspace viewer.
 *
 * It mirrors exactly what Unity's Aether3D ModelBuilder.cs produces, so what you see in the
 * browser is what lands in Unity:
 *
 *   Root (assetName)
 *     └─ <part id>            pivot: position + rotation (relative to parent part)
 *          └─ <id>_motion     animated node (spin / bob / swing / slide), identity at rest
 *               ├─ <id>_mesh  primitive mesh, carries the part's scale
 *               └─ <child part pivots ...>
 *
 * Manifest values are in Unity space (left-handed, +Z forward). glTF is right-handed, so
 * positions are written as (x, y, -z) and rotations as quaternion (-x, -y, z, w).
 *
 * Fixes vs. the old generator: per-part nodes & materials, real spheres/cylinders/capsules,
 * vertex normals (the old file had none, so lighting was wrong), rotations, hierarchy and
 * baked animations that the Three.js viewer can play.
 */

// ----------------------------------------------------------------------------- math

const DEG = Math.PI / 180;

function qMul(a, b) {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz
  ];
}
const qConj = q => [-q[0], -q[1], -q[2], q[3]];
function qAxis(axis, deg) {
  const h = (deg * DEG) / 2, s = Math.sin(h);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)];
}
/** Same as Unity's Quaternion.Euler(x, y, z): rotates Z, then X, then Y. */
function qEulerUnity([x, y, z]) {
  return qMul(qMul(qAxis([0, 1, 0], y), qAxis([1, 0, 0], x)), qAxis([0, 0, 1], z));
}
function qRotate(q, v) {
  const p = qMul(qMul(q, [v[0], v[1], v[2], 0]), qConj(q));
  return [p[0], p[1], p[2]];
}
const toGltfPos = p => [p[0], p[1], -p[2]];
const toGltfQuat = q => [-q[0], -q[1], q[2], q[3]];
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function hexToLinear(hex) {
  const n = parseInt(String(hex || '#9ca3af').replace('#', ''), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => srgbToLinear(v / 255));
}

// ----------------------------------------------------------------------------- unit meshes (glTF space)

function finishMesh(pos, nrm, idx) {
  // Make every triangle face outward (agree with its vertex normals) – robust to winding mistakes.
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    const A = pos.slice(a * 3, a * 3 + 3), B = pos.slice(b * 3, b * 3 + 3), C = pos.slice(c * 3, c * 3 + 3);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const n = [0, 1, 2].map(k => nrm[a * 3 + k] + nrm[b * 3 + k] + nrm[c * 3 + k]);
    if (f[0] * n[0] + f[1] * n[1] + f[2] * n[2] < 0) { idx[i + 1] = c; idx[i + 2] = b; }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), indices: new Uint16Array(idx) };
}

function boxMesh() {
  const pos = [], nrm = [], idx = [];
  const faces = [
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]
  ];
  for (const [n, u, v] of faces) {
    const base = pos.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) pos.push(0.5 * (n[k] + su * u[k] + sv * v[k]));
      nrm.push(...n);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return finishMesh(pos, nrm, idx);
}

/** Lathe a profile [{r, y, nr, ny}] around the Y axis. */
function latheMesh(profile, segments = 24) {
  const pos = [], nrm = [], idx = [];
  const ring = segments + 1;
  for (const pt of profile) {
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2, c = Math.cos(a), si = Math.sin(a);
      pos.push(pt.r * c, pt.y, pt.r * si);
      nrm.push(pt.nr * c, pt.ny, pt.nr * si);
    }
  }
  for (let i = 0; i < profile.length - 1; i++) {
    for (let s = 0; s < segments; s++) {
      const a = i * ring + s, b = a + 1, c = a + ring, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return { pos, nrm, idx };
}

function sphereProfile(cy, r, from, to, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = from + (to - from) * (i / steps); // latitude angle, -90..90
    const cr = Math.cos(t * DEG), sr = Math.sin(t * DEG);
    out.push({ r: r * cr, y: cy + r * sr, nr: cr, ny: sr });
  }
  return out;
}

function sphereMesh() {
  const { pos, nrm, idx } = latheMesh(sphereProfile(0, 0.5, -90, 90, 16));
  return finishMesh(pos, nrm, idx);
}

function capsuleMesh() {
  // Unity capsule: radius 0.5, total height 2 (hemisphere centres at y = ±0.5).
  const prof = [...sphereProfile(-0.5, 0.5, -90, 0, 8), ...sphereProfile(0.5, 0.5, 0, 90, 8)];
  const { pos, nrm, idx } = latheMesh(prof);
  return finishMesh(pos, nrm, idx);
}

function cylinderMesh() {
  // Unity cylinder: radius 0.5, height 2 (y = -1..1).
  const side = latheMesh([{ r: 0.5, y: -1, nr: 1, ny: 0 }, { r: 0.5, y: 1, nr: 1, ny: 0 }]);
  const pos = side.pos, nrm = side.nrm, idx = side.idx;
  for (const y of [-1, 1]) {
    const centre = pos.length / 3;
    pos.push(0, y, 0); nrm.push(0, y, 0);
    const first = pos.length / 3;
    for (let s = 0; s <= 24; s++) {
      const a = (s / 24) * Math.PI * 2;
      pos.push(0.5 * Math.cos(a), y, 0.5 * Math.sin(a));
      nrm.push(0, y, 0);
    }
    for (let s = 0; s < 24; s++) idx.push(centre, first + s, first + s + 1);
  }
  return finishMesh(pos, nrm, idx);
}

const MESH_BUILDERS = { box: boxMesh, sphere: sphereMesh, cylinder: cylinderMesh, capsule: capsuleMesh };

/** Unity primitives: cylinder & capsule are 2 units tall, so scale Y by half. */
function meshScale(shape, s) {
  return (shape === 'cylinder' || shape === 'capsule') ? [s[0], s[1] / 2, s[2]] : [s[0], s[1], s[2]];
}

// ----------------------------------------------------------------------------- GLB writer

function generateProceduralGlb(manifest) {
  const parts = (manifest.parts && manifest.parts.length)
    ? manifest.parts
    : [{ id: 'root_part', shape: 'box', transform: { position: [0, 0.5, 0], scale: [1, 1, 1] }, material: { color: '#0284c7' } }];

  const chunks = [];
  let byteLength = 0;
  const bufferViews = [], accessors = [];

  function addView(typedArray, target) {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); byteLength += pad; }
    const buf = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    chunks.push(buf);
    const view = { buffer: 0, byteOffset: byteLength, byteLength: buf.length };
    if (target) view.target = target;
    byteLength += buf.length;
    bufferViews.push(view);
    return bufferViews.length - 1;
  }
  function addAccessor(typedArray, type, componentType, target, withMinMax) {
    const bufferView = addView(typedArray, target);
    const size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
    const acc = { bufferView, componentType, count: typedArray.length / size, type };
    if (withMinMax) {
      const min = Array(size).fill(Infinity), max = Array(size).fill(-Infinity);
      for (let i = 0; i < typedArray.length; i++) {
        const k = i % size;
        min[k] = Math.min(min[k], typedArray[i]);
        max[k] = Math.max(max[k], typedArray[i]);
      }
      acc.min = min; acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  }

  // Shared geometry per shape
  const shapeAccessors = {};
  function shapeGeometry(shape) {
    if (!shapeAccessors[shape]) {
      const m = (MESH_BUILDERS[shape] || boxMesh)();
      shapeAccessors[shape] = {
        POSITION: addAccessor(m.positions, 'VEC3', 5126, 34962, true),
        NORMAL: addAccessor(m.normals, 'VEC3', 5126, 34962, false),
        indices: addAccessor(m.indices, 'SCALAR', 5123, 34963, false)
      };
    }
    return shapeAccessors[shape];
  }

  const nodes = [{ name: manifest.assetName || 'GeneratedModel', children: [] }];
  const meshes = [], materials = [];
  const byId = new Map(parts.map(p => [p.id, p]));
  const motionNodeOf = new Map();

  // World rigid transforms (Unity space)
  const world = new Map();
  for (const p of parts) {
    const t = p.transform || {};
    world.set(p.id, { pos: t.position || [0, 0, 0], rot: qEulerUnity(t.rotation || [0, 0, 0]) });
  }

  // Create pivots in parent-first order
  const created = new Set();
  function createPart(p, depth = 0) {
    if (created.has(p.id) || depth > 64) return;
    const parent = p.parent && byId.get(p.parent);
    if (parent) createPart(parent, depth + 1);
    created.add(p.id);

    const w = world.get(p.id);
    let localPos = w.pos, localRot = w.rot;
    if (parent) {
      const pw = world.get(parent.id);
      const inv = qConj(pw.rot);
      localPos = qRotate(inv, [w.pos[0] - pw.pos[0], w.pos[1] - pw.pos[1], w.pos[2] - pw.pos[2]]);
      localRot = qMul(inv, w.rot);
    }

    const m = p.material || {};
    const mat = {
      name: `${p.id}_mat`,
      pbrMetallicRoughness: {
        baseColorFactor: [...hexToLinear(m.color), 1],
        metallicFactor: m.metallic ?? 0.2,
        roughnessFactor: m.roughness ?? 0.6
      }
    };
    if (m.emission) mat.emissiveFactor = hexToLinear(m.emission);
    materials.push(mat);

    meshes.push({ name: `${p.id}_mesh`, primitives: [{ attributes: { POSITION: shapeGeometry(p.shape).POSITION, NORMAL: shapeGeometry(p.shape).NORMAL }, indices: shapeGeometry(p.shape).indices, material: materials.length - 1 }] });
    const meshNode = nodes.push({ name: `${p.id}_mesh`, mesh: meshes.length - 1, scale: meshScale(p.shape, (p.transform && p.transform.scale) || [1, 1, 1]) }) - 1;
    const motionNode = nodes.push({ name: `${p.id}_motion`, children: [meshNode] }) - 1;
    const pivotNode = nodes.push({ name: p.id, translation: toGltfPos(localPos), rotation: toGltfQuat(localRot), children: [motionNode] }) - 1;
    motionNodeOf.set(p.id, motionNode);

    const holder = parent ? nodes[motionNodeOf.get(parent.id)] : nodes[0];
    holder.children.push(pivotNode);
  }
  parts.forEach(p => createPart(p));

  // Animations -> one glTF animation clip
  const channels = [], samplers = [];
  for (const a of manifest.animations || []) {
    const T = a.secondsPerTurn || 2;
    const axis = AXES[a.axis] || AXES.y;
    for (const target of a.targets || []) {
      const node = target === 'root' ? 0 : motionNodeOf.get(target);
      if (node === undefined) continue;
      const keys = a.preset === 'spin' ? 9 : 25;
      const times = new Float32Array(keys);
      const isRot = a.preset === 'spin' || a.preset === 'swing';
      const values = new Float32Array(keys * (isRot ? 4 : 3));
      for (let i = 0; i < keys; i++) {
        const f = i / (keys - 1);
        times[i] = f * T;
        if (a.preset === 'spin') {
          values.set(toGltfQuat(qAxis(axis, 360 * f)), i * 4);
        } else if (a.preset === 'swing') {
          values.set(toGltfQuat(qAxis(axis, (a.amplitude ?? 15) * Math.sin(2 * Math.PI * f))), i * 4);
        } else {
          const d = (a.amplitude ?? (a.preset === 'bob' ? 0.15 : 0.3)) * Math.sin(2 * Math.PI * f);
          values.set(toGltfPos([axis[0] * d, axis[1] * d, axis[2] * d]), i * 3);
        }
      }
      const input = addAccessor(times, 'SCALAR', 5126, undefined, true);
      const output = addAccessor(values, isRot ? 'VEC4' : 'VEC3', 5126, undefined, false);
      samplers.push({ input, output, interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node, path: isRot ? 'rotation' : 'translation' } });
    }
  }

  const gltf = {
    asset: { version: '2.0', generator: 'Aether3D procedural GLB v3' },
    scene: 0,
    scenes: [{ name: manifest.assetName || 'Scene', nodes: [0] }],
    nodes, meshes, materials, accessors, bufferViews,
    buffers: [{ byteLength: 0 }]
  };
  if (channels.length) gltf.animations = [{ name: `${manifest.assetName || 'Model'}_Idle`, channels, samplers }];

  // Assemble GLB
  const binPad = (4 - (byteLength % 4)) % 4;
  if (binPad) chunks.push(Buffer.alloc(binPad));
  const bin = Buffer.concat(chunks);
  gltf.buffers[0].byteLength = bin.length;

  let json = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (json.length % 4)) % 4;
  if (jsonPad) json = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)]);

  const total = 12 + 8 + json.length + 8 + bin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(json.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bin.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  return Buffer.concat([header, jsonHeader, json, binHeader, bin]);
}

module.exports = { generateProceduralGlb, qEulerUnity };
