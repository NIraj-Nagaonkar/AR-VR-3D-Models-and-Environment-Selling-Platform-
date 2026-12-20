/**
 * workshop/effects.js
 * Universal live effects — the things a .glb cannot carry (Unity particle systems, scripted FX),
 * rebuilt in the browser so they play in the explorer, in VR and in live AR.
 *
 * Effects come from three places, merged together:
 *   1. The model's config  (admins add them in Explore → Live effects; saved with the model)
 *   2. Marker objects in the model — put an EMPTY object in Unity named e.g.
 *        FX_Fire, FX_Smoke_Chimney, FX_Sparks, FX_Sparkles, FX_Bubbles, FX_Dust, FX_Mist, FX_Snow, FX_Rain
 *      and the effect appears there automatically.
 *   3. Wind markers WindDir_From / WindDir_To (+ WindEmitter_*) → wind & blowing snow
 *      (the Ice Wind Mountains package uses these).
 *
 * Everything is simulated on the GPU: each system is one draw call, no per-frame CPU work.
 */

import * as THREE from 'three';
import { createOceanSurface, WATER_NAME } from './ocean.js?v=7';

// ── Catalogue (labels for the UI; `scope` = where it makes sense by default) ──
export const EFFECT_TYPES = {
  windSnow: { label: 'Wind & blowing snow', scope: 'scene', color: '#f7f9ff' },
  snow: { label: 'Falling snow', scope: 'scene', color: '#ffffff' },
  rain: { label: 'Rain', scope: 'scene', color: '#cbd5e1' },
  mist: { label: 'Mist / fog', scope: 'scene', color: '#e2e8f0' },
  dust: { label: 'Floating dust', scope: 'scene', color: '#d6c7a1' },
  fire: { label: 'Fire', scope: 'point', color: '#ffae42' },
  smoke: { label: 'Smoke', scope: 'point', color: '#9ca3af' },
  sparks: { label: 'Sparks', scope: 'point', color: '#ffd27a' },
  sparkles: { label: 'Sparkles / magic', scope: 'point', color: '#fde68a' },
  bubbles: { label: 'Bubbles', scope: 'point', color: '#e0f2fe' },
  ocean: { label: 'Ocean / water waves', scope: 'surface', color: '#1e6f9f' },
};

const MARKER_RE = /^FX_(Fire|Smoke|Sparks|Sparkles|Bubbles|Dust|Mist|Snow|Rain|Ocean)/i;

// ── GPU particle shader ──────────────────────────────────────────────────────
const VERT = /* glsl */ `
  attribute vec4 seed;
  uniform float uTime, uLife, uTurb, uSize, uGrow, uPixelScale, uWrap, uFlicker;
  uniform vec3 uOrigin, uSpread, uVel, uVelRand, uAccel;
  varying float vAlpha;
  varying float vAge;
  uniform float uFadeIn, uFadeOut;

  void main() {
    float t = uTime + seed.w * uLife;
    float age = fract(t / uLife);
    vec3 vel = uVel + (seed.zxy - 0.5) * 2.0 * uVelRand;
    vec3 p;
    if (uWrap > 0.0) {
      // Weather: particles fill a box around the origin and wrap around its edges
      vec3 local = (seed.xyz - 0.5) * 2.0 * uSpread + vel * t;
      local.xz += uTurb * vec2(sin(t * 0.9 + seed.y * 30.0), cos(t * 0.7 + seed.x * 30.0));
      p = uOrigin + mod(local + uSpread, 2.0 * uSpread) - uSpread;
      vAlpha = 1.0;
    } else {
      float l = age * uLife;
      p = uOrigin + (seed.xyz - 0.5) * 2.0 * uSpread + vel * l + 0.5 * uAccel * l * l;
      p += uTurb * vec3(sin(t * 1.7 + seed.y * 20.0), sin(t * 1.3 + seed.x * 17.0) * 0.6, cos(t * 1.1 + seed.z * 23.0)) * age;
      vAlpha = smoothstep(0.0, uFadeIn, age) * (1.0 - smoothstep(1.0 - uFadeOut, 1.0, age));
    }
    if (uFlicker > 0.0) vAlpha *= 0.55 + 0.45 * sin(t * 9.0 + seed.x * 40.0);
    vAge = age;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uSize * mix(1.0, uGrow, age) * (0.6 + seed.x * 0.8);
    gl_PointSize = clamp(size * uPixelScale / max(-mv.z, 0.0001), 0.0, 96.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor, uColorEnd;
  uniform float uOpacity, uStreak;
  varying float vAlpha;
  varying float vAge;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    // uStreak > 0 squeezes the sprite into a vertical line (rain)
    float d = uStreak > 0.0 ? (c.x * c.x * 60.0 + c.y * c.y * 3.5) : dot(c, c) * 4.0;
    float soft = exp(-d * 3.0);
    if (soft < 0.02) discard;
    gl_FragColor = vec4(mix(uColor, uColorEnd, vAge), soft * vAlpha * uOpacity);
  }
`;

function system(o) {
  const count = Math.max(1, Math.round(o.count));
  const geo = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const v3 = (v) => (v ? v.clone() : new THREE.Vector3());
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 }, uLife: { value: o.life || 2 },
      uOrigin: { value: v3(o.origin) }, uSpread: { value: v3(o.spread) },
      uVel: { value: v3(o.vel) }, uVelRand: { value: v3(o.velRand) }, uAccel: { value: v3(o.accel) },
      uTurb: { value: o.turb || 0 }, uSize: { value: o.size }, uGrow: { value: o.grow ?? 1 },
      uPixelScale: { value: 500 }, uWrap: { value: o.wrap ? 1 : 0 }, uFlicker: { value: o.flicker ? 1 : 0 },
      uFadeIn: { value: o.fadeIn ?? 0.12 }, uFadeOut: { value: o.fadeOut ?? 0.45 },
      uColor: { value: new THREE.Color(o.color) }, uColorEnd: { value: new THREE.Color(o.colorEnd || o.color) },
      uOpacity: { value: o.opacity ?? 0.8 }, uStreak: { value: o.streak ? 1 : 0 },
    },
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  return pts;
}

// ── Presets: build the particle systems for one effect ───────────────────────
// ctx: { origin, S (base size in model units), wind (unit vec), R (scene radius), unit (m per model unit), viewer }
const PRESETS = {
  fire({ origin, S, color }, k, a) {
    return [
      system({ count: 700 * a, origin, spread: new THREE.Vector3(0.12, 0.02, 0.12).multiplyScalar(S * k), vel: new THREE.Vector3(0, 0.9 * S * k, 0),
        velRand: new THREE.Vector3(0.08, 0.2, 0.08).multiplyScalar(S * k), turb: 0.06 * S * k, life: 1.0, size: 0.28 * S * k, grow: 0.25,
        color, colorEnd: '#ff3d00', additive: true, opacity: 0.85, fadeIn: 0.08, fadeOut: 0.6 }),
      system({ count: 90 * a, origin, spread: new THREE.Vector3(0.1, 0.02, 0.1).multiplyScalar(S * k), vel: new THREE.Vector3(0, 1.4 * S * k, 0),
        velRand: new THREE.Vector3(0.3, 0.4, 0.3).multiplyScalar(S * k), turb: 0.15 * S * k, life: 1.6, size: 0.03 * S * k,
        color: '#ffe08a', colorEnd: '#ff6a00', additive: true, opacity: 1, flicker: true }),
    ];
  },
  smoke({ origin, S, wind, color }, k, a) {
    return [system({ count: 260 * a, origin, spread: new THREE.Vector3(0.1, 0.03, 0.1).multiplyScalar(S * k),
      vel: new THREE.Vector3(0, 0.45 * S * k, 0).addScaledVector(wind, 0.15 * S * k), velRand: new THREE.Vector3(0.05, 0.08, 0.05).multiplyScalar(S * k),
      turb: 0.25 * S * k, life: 5, size: 0.35 * S * k, grow: 4, color, colorEnd: '#e5e7eb', opacity: 0.32, fadeIn: 0.1, fadeOut: 0.6 })];
  },
  sparks({ origin, S, color }, k, a) {
    return [system({ count: 260 * a, origin, spread: new THREE.Vector3(0.02, 0.02, 0.02).multiplyScalar(S * k), vel: new THREE.Vector3(0, 0.9 * S * k, 0),
      velRand: new THREE.Vector3(1.1, 0.6, 1.1).multiplyScalar(S * k), accel: new THREE.Vector3(0, -2.6 * S * k, 0), life: 1.2,
      size: 0.035 * S * k, color, colorEnd: '#ff7a00', additive: true, opacity: 1, fadeIn: 0.02, fadeOut: 0.5 })];
  },
  sparkles({ origin, S, color }, k, a) {
    return [system({ count: 160 * a, origin, spread: new THREE.Vector3(0.6, 0.5, 0.6).multiplyScalar(S * k), vel: new THREE.Vector3(0, 0.06 * S * k, 0),
      velRand: new THREE.Vector3(0.05, 0.05, 0.05).multiplyScalar(S * k), turb: 0.05 * S * k, life: 2.8, size: 0.06 * S * k,
      color, colorEnd: '#a78bfa', additive: true, opacity: 1, flicker: true, fadeIn: 0.25, fadeOut: 0.5 })];
  },
  bubbles({ origin, S, color }, k, a) {
    return [system({ count: 140 * a, origin, spread: new THREE.Vector3(0.25, 0.03, 0.25).multiplyScalar(S * k), vel: new THREE.Vector3(0, 0.5 * S * k, 0),
      velRand: new THREE.Vector3(0.04, 0.1, 0.04).multiplyScalar(S * k), turb: 0.06 * S * k, life: 4, size: 0.07 * S * k, grow: 1.4,
      color, opacity: 0.65, fadeIn: 0.1, fadeOut: 0.15 })];
  },
  snow({ origin, S, wind, color }, k, a) {
    return [system({ count: 4500 * a, origin, spread: new THREE.Vector3(1, 0.6, 1).multiplyScalar(S), wrap: true,
      vel: new THREE.Vector3(0, -0.1 * S, 0).addScaledVector(wind, 0.04 * S), velRand: new THREE.Vector3(0.015, 0.02, 0.015).multiplyScalar(S),
      turb: 0.01 * S, life: 10, size: 0.008 * S * k, color, opacity: 0.9 })];
  },
  rain({ origin, S, wind, color }, k, a) {
    return [system({ count: 6000 * a, origin, spread: new THREE.Vector3(1, 0.6, 1).multiplyScalar(S), wrap: true,
      vel: new THREE.Vector3(0, -0.7 * S, 0).addScaledVector(wind, 0.05 * S), velRand: new THREE.Vector3(0, 0.08 * S, 0),
      life: 10, size: 0.012 * S * k, color, opacity: 0.55, streak: true })];
  },
  mist({ origin, S, wind, color }, k, a) {
    return [system({ count: 380 * a, origin, spread: new THREE.Vector3(1, 0.07, 1).multiplyScalar(S), wrap: true,
      vel: wind.clone().multiplyScalar(0.02 * S), velRand: new THREE.Vector3(0.005, 0, 0.005).multiplyScalar(S),
      turb: 0.02 * S, life: 20, size: 0.3 * S * k, color, opacity: 0.12 })];
  },
  dust({ origin, S, wind, color }, k, a) {
    return [system({ count: 1500 * a, origin, spread: new THREE.Vector3(1, 0.4, 1).multiplyScalar(S), wrap: true,
      vel: wind.clone().multiplyScalar(0.02 * S), velRand: new THREE.Vector3(0.01, 0.006, 0.01).multiplyScalar(S),
      turb: 0.015 * S, life: 10, size: 0.006 * S * k, color, opacity: 0.55 })];
  },
};

/** A single effect instance (one entry of config.effects or one detected marker). */
class Effect {
  constructor(manager, def) {
    this.manager = manager;
    this.def = def;
    this.systems = [];
    this.group = new THREE.Group();
    this.group.name = `_FX_${def.type}`;
    manager.group.add(this.group);
    this.build();
  }

  build() {
    this.systems.forEach((s) => { s.geometry.dispose(); s.material.dispose(); });
    this.group.clear();
    this.systems = [];
    this.showOriginal();
    this.oceanPart = null;
    const m = this.manager, v = m.viewer, d = this.def;
    const color = d.color || EFFECT_TYPES[d.type]?.color || '#ffffff';
    const k = d.size ?? 1, a = d.amount ?? 1;

    if (d.type === 'ocean') {
      this.systems = [this.buildOcean(color, k, a)];
    } else if (d.type === 'windSnow') {
      this.systems = buildWindSnow(v, m, color, k, a);
    } else if (PRESETS[d.type]) {
      // Where: a node in the model, or the whole scene
      const node = d.attachTo && d.attachTo !== 'scene' ? v.model.getObjectByName(d.attachTo) : null;
      let origin, S;
      if (node) {
        origin = m.toStage(node.getWorldPosition(new THREE.Vector3()));
        const b = new THREE.Box3().setFromObject(node);
        const size = b.isEmpty() ? 0 : b.getSize(new THREE.Vector3()).length();
        // Empty markers have no size: use a sensible fraction of the model
        S = size > v.radius * 0.02 ? size * 0.5 : v.radius * 0.12;
        // Point effects on a real part (e.g. fire on a log, smoke on a chimney) start at its top
        if (!b.isEmpty() && EFFECT_TYPES[d.type].scope === 'point') {
          const c = b.getCenter(new THREE.Vector3());
          origin = m.toStage(new THREE.Vector3(c.x, b.max.y, c.z));
        }
      } else {
        S = v.radius;
        const c = v.center.clone();
        origin = EFFECT_TYPES[d.type].scope === 'scene'
          ? new THREE.Vector3(c.x, d.type === 'mist' ? v.box.min.y + v.size.y * 0.08 : c.y, c.z)
          : new THREE.Vector3(c.x, v.box.max.y, c.z);
        if (EFFECT_TYPES[d.type].scope === 'point') S = v.radius * 0.4;
      }
      this.systems = PRESETS[d.type]({ origin, S, wind: m.wind, color, R: v.radius, viewer: v }, k, a);
    }
    this.systems.forEach((s) => this.group.add(s));
    this.group.visible = d.enabled !== false;
    this.t = this.t || 0;
  }

  setEnabled(on) {
    this.def.enabled = on;
    this.group.visible = on;
    if (on) this.hideOriginal(); else this.showOriginal(); // ocean: show the plain water mesh when off
  }

  /** Animated water over the water part (or a sea around the model when attached to the scene / a marker). */
  buildOcean(color, waveHeight, foam) {
    const m = this.manager, v = m.viewer, d = this.def;
    const node = d.attachTo && d.attachTo !== 'scene' ? v.model.getObjectByName(d.attachTo) : null;
    let box = node ? new THREE.Box3().setFromObject(node) : new THREE.Box3();
    if (!box.isEmpty()) {
      box.applyMatrix4(m._inv);
      // The real water mesh stays (position, clicks, AR file) but its flat surface is hidden
      this.hidden = [];
      node.traverse((o) => {
        if (!o.isMesh) return;
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((mt) => this.hidden.push(mt));
      });
      this.oceanPart = v.parts.find((p) => p.node === node || p.meshes.some((ms) => ms === node || ms.parent === node)) || null;
    } else {
      // Scene-wide sea (or an empty FX_Ocean marker): a wide surface around the model's footprint
      const base = node ? m.toStage(node.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(v.center.x, v.box.min.y, v.center.z);
      const half = Math.max(v.size.x, v.size.z) * 1.4;
      box = new THREE.Box3(new THREE.Vector3(base.x - half, base.y, base.z - half), new THREE.Vector3(base.x + half, base.y, base.z + half));
    }
    const lowDetail = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const mesh = createOceanSurface({ box, waveHeight, foam, color, lowDetail, wind: m.wind });
    if (this.def.enabled !== false) this.hideOriginal();
    return mesh;
  }

  hideOriginal() { (this.hidden || []).forEach((mt) => { mt.visible = false; }); }
  showOriginal() { (this.hidden || []).forEach((mt) => { mt.visible = true; }); }

  dispose() {
    this.systems.forEach((s) => { s.geometry.dispose(); s.material.dispose(); });
    this.showOriginal();
    this.group.removeFromParent();
  }
}

/** Recreates IceWindController.cs: summit plumes, ledge drift, grains around the VR viewer. */
function buildWindSnow(v, m, color, k, a) {
  const model = v.model;
  const R = v.radius;
  const dir = m.wind;
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  const box = (along, up, across) => new THREE.Vector3(
    Math.abs(dir.x) * along + Math.abs(side.x) * across, up, Math.abs(dir.z) * along + Math.abs(side.z) * across);
  const from = model.getObjectByName('WindDir_From'), to = model.getObjectByName('WindDir_To');
  const L = from && to
    ? Math.max(m.toStage(from.getWorldPosition(new THREE.Vector3())).distanceTo(m.toStage(to.getWorldPosition(new THREE.Vector3()))), R * 0.01)
    : R * 0.05;
  const out = [];

  let peaks = [];
  model.traverse((o) => { if (/^WindEmitter_Peak/i.test(o.name)) peaks.push(m.toStage(o.getWorldPosition(new THREE.Vector3()))); });
  if (!peaks.length) {
    // No markers: use the highest points of the model
    peaks = [new THREE.Vector3(v.center.x, v.box.max.y, v.center.z)];
  }
  peaks.forEach((p) => out.push(system({
    count: 2400 * a, origin: p, spread: box(R * 0.012, R * 0.012, R * 0.025).multiplyScalar(k),
    vel: dir.clone().multiplyScalar(R * 0.045), life: 7, accel: new THREE.Vector3(0, R * 0.0025, 0), turb: R * 0.035 * k,
    size: R * 0.012 * k, opacity: 0.6, color, fadeIn: 0.12, fadeOut: 0.45,
  })));

  const ground = model.getObjectByName('WindEmitter_Ground');
  if (ground) {
    const g = m.toStage(ground.getWorldPosition(new THREE.Vector3())).addScaledVector(dir, -L * 0.4);
    g.y += L * 0.02;
    out.push(system({
      count: 3000 * a, origin: g, spread: box(L * 0.2, L * 0.015, L * 0.35),
      vel: dir.clone().multiplyScalar(L * 0.22), life: 4, accel: new THREE.Vector3(0, L * 0.0012, 0), turb: L * 0.012,
      size: L * 0.006 * k, opacity: 0.8, color,
    }));
  }

  // Grains around the viewer (only visible while standing inside the scene in VR)
  const grains = system({
    count: 2200 * a, origin: new THREE.Vector3(), spread: new THREE.Vector3(6, 3, 6).divideScalar(v.unitScale),
    vel: dir.clone().multiplyScalar(9 / v.unitScale), life: 1, size: (0.012 / v.unitScale) * k, opacity: 0.9, wrap: true, color,
  });
  grains.userData.followViewer = true;
  out.push(grains);
  return out;
}

// ── Manager: owns every effect on the current model ──────────────────────────
export class EffectsManager {
  constructor(viewer, configEffects = []) {
    this.viewer = viewer;
    this.strength = 1;
    this.time = 0;
    this.group = new THREE.Group();
    this.group.name = '_Effects';
    viewer.stage.add(this.group);

    const stage = viewer.stage;
    stage.updateMatrixWorld(true);
    this._inv = new THREE.Matrix4().copy(stage.matrixWorld).invert();

    // Wind direction (used by weather, smoke and wind-snow)
    const model = viewer.model;
    const from = model.getObjectByName('WindDir_From'), to = model.getObjectByName('WindDir_To');
    this.wind = new THREE.Vector3(1, 0, 0);
    if (from && to) {
      const d = this.toStage(to.getWorldPosition(new THREE.Vector3())).sub(this.toStage(from.getWorldPosition(new THREE.Vector3())));
      d.y = 0;
      if (d.lengthSq() > 1e-10) this.wind.copy(d.normalize());
    }

    // Merge: config entries first, then markers not already covered by config
    const defs = (configEffects || []).map((e) => ({ ...e, auto: false }));
    const has = (type, attachTo) => defs.some((e) => e.type === type && (e.attachTo || 'scene') === attachTo);
    if (from && to && !has('windSnow', 'scene')) defs.push({ type: 'windSnow', attachTo: 'scene', auto: true, enabled: true });
    model.traverse((o) => {
      // Water surfaces (meshes named Ocean / Sea / Water / Lake / River / Pond) get moving waves
      if (o.isMesh && WATER_NAME.test(o.name || '') && !has('ocean', o.name) && !defs.some((e) => e.type === 'ocean' && e.attachTo === o.parent?.name)) {
        defs.push({ type: 'ocean', attachTo: o.name, auto: true, enabled: true });
        return;
      }
      const mm = MARKER_RE.exec(o.name || '');
      if (!mm) return;
      const type = mm[1].toLowerCase();
      if (!has(type, o.name)) defs.push({ type, attachTo: o.name, auto: true, enabled: true });
    });

    this.items = defs.map((d) => new Effect(this, d));
  }

  toStage(worldPos) { return worldPos.applyMatrix4(this._inv); }

  get count() { return this.items.length; }

  /** Node names that effects can be attached to: markers (empties) first, then parts. */
  attachTargets() {
    const markers = [], parts = [];
    this.viewer.model.traverse((o) => {
      if (!o.name || o === this.viewer.model) return;
      if (o.isMesh) parts.push(o.name);
      else if (!o.children.length) markers.push(o.name);
    });
    return { markers, parts: [...new Set(parts)] };
  }

  add(def) {
    const e = new Effect(this, { size: 1, amount: 1, speed: 1, enabled: true, attachTo: 'scene', ...def, auto: false });
    this.items.push(e);
    return e;
  }

  update(index, def) {
    const e = this.items[index];
    if (!e) return;
    e.def = { ...e.def, ...def, auto: false };
    e.build();
  }

  remove(index) {
    const [e] = this.items.splice(index, 1);
    e?.dispose();
  }

  /** What gets saved into the model's config.effects. */
  toConfig() {
    return this.items.map(({ def }) => ({
      type: def.type, attachTo: def.attachTo || 'scene', color: def.color,
      size: def.size ?? 1, amount: def.amount ?? 1, speed: def.speed ?? 1, enabled: def.enabled !== false,
    }));
  }

  setStrength(s) { this.strength = Math.max(0, s); }

  tick(dt, camera, renderer) {
    if (!this.items.length) return;
    this.time += dt;
    const xr = renderer.xr.isPresenting;
    const cam = xr ? renderer.xr.getCamera() : camera;
    const h = xr ? (cam.cameras?.[0]?.viewport?.w || 1600) : renderer.domElement.height;
    const pixelScale = (cam.projectionMatrix.elements[5] || 2) * h * 0.5 * this.viewer.stage.scale.x;
    let head = null;

    this.items.forEach((e) => {
      if (!e.group.visible) return;
      // Each effect keeps its own clock so speed changes and wind gusts never make it jump
      const gust = e.def.type === 'windSnow' ? 1 + 0.27 * Math.sin(this.time / 6 * Math.PI * 2) + 0.1 * Math.sin(this.time * 2.3) : 1;
      e.t += dt * this.strength * (e.def.speed ?? 1) * gust;
      e.systems.forEach((s) => {
        const u = s.material.uniforms || s.userData.uniforms;
        u.uTime.value = e.t;
        if (u.uPixelScale) u.uPixelScale.value = pixelScale;
        if (s.userData.isOcean && e.oceanPart) {
          // Follow the client's choices for the water part: hidden, or recoloured in Customize
          s.visible = !e.oceanPart.hidden;
          u.uWater.value.set(e.oceanPart.color || e.def.color || EFFECT_TYPES.ocean.color);
        }
        if (s.userData.followViewer) {
          s.visible = !!this.viewer.vrWalk;
          if (s.visible) {
            head = head || this.viewer.stage.worldToLocal(cam.getWorldPosition(new THREE.Vector3()));
            u.uOrigin.value.copy(head);
          }
        }
      });
    });
  }

  dispose() {
    this.items.forEach((e) => e.dispose());
    this.items = [];
    this.group.removeFromParent();
  }
}
