/**
 * workshop/viewer.js
 * The reusable Three.js engine behind the Workshop explorer.
 *
 * One viewer loads any .glb and turns its meshes into "parts" that can be selected,
 * hidden, isolated, recoloured, given a finish, exploded, animated and viewed in VR.
 * Model-specific knowledge (names, descriptions, presets, explode offsets) comes from the
 * model's config object, never from code.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { EffectsManager } from './effects.js?v=7';

export const FINISHES = {
  matte: { roughness: 0.92, metalness: 0.0, envMapIntensity: 0.35, label: 'Matte' },
  satin: { roughness: 0.5, metalness: 0.0, envMapIntensity: 0.85, label: 'Satin' },
  gloss: { roughness: 0.1, metalness: 0.0, envMapIntensity: 1.5, label: 'Gloss' },
  metal: { roughness: 0.25, metalness: 1.0, envMapIntensity: 1.8, label: 'Metal' },
};

const UNIT_TO_M = { m: 1, cm: 0.01, mm: 0.001 };
const SELECT_COLOR = new THREE.Color(0x0ea5e9);
const tmpV = new THREE.Vector3();

/** Turn "Prop_FL_mesh" / "wheel.001" into "Prop FL" / "Wheel". */
export function prettyName(name) {
  let n = String(name || '').replace(/(_mesh|_motion|_geo|_geometry)$/i, '').replace(/\.\d+$/, '');
  n = n.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : 'Part';
}

export class WorkshopViewer {
  constructor(container, { onSelect, onHover, onChange } = {}) {
    this.container = container;
    this.onSelect = onSelect || (() => {});
    this.onHover = onHover || (() => {});
    this.onChange = onChange || (() => {});

    this.parts = [];
    this.partByMesh = new Map();
    this.selected = null;
    this.hovered = null;
    this.explode = 0;
    this.clips = [];
    this.mixer = null;
    this.action = null;
    this.speed = 1;
    this.autoRotate = false;
    this.unitScale = 1;
    this.camTween = null;
    this.explodeTween = null;

    // Renderer
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.xr.enabled = true;
    r.domElement.className = 'ws-canvas';
    container.appendChild(r.domElement);

    // Scene + lighting (image-based light so metals and gloss look right)
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 0.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(3, 5, 4);
    this.scene.add(key);

    // Everything model-related lives in `stage`, which is what we move for VR
    this.stage = new THREE.Group();
    this.scene.add(this.stage);
    this.ground = this._makeGround();
    this.stage.add(this.ground);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
    this.camera.position.set(2, 1.5, 3);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;

    // Selection outline (a box around the selected part, so its real colour stays visible)
    this.outline = new THREE.Box3Helper(new THREE.Box3(), SELECT_COLOR);
    this.outline.material.depthTest = false;
    this.outline.material.transparent = true;
    this.outline.renderOrder = 998;
    this.outline.visible = false;
    this.scene.add(this.outline);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this._bindPointer();
    this._setupXR();

    this.timer = new THREE.Timer();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
    r.setAnimationLoop(() => this._tick());
  }

  // ── Loading ────────────────────────────────────────────────────────────────

  /** Load a .glb from a URL. headers are sent with the request (e.g. Authorization). */
  async loadUrl(url, { headers = {}, config = {}, onProgress } = {}) {
    const loader = new GLTFLoader();
    loader.setRequestHeader(headers);
    const draco = new DRACOLoader();
    draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    loader.setDRACOLoader(draco);
    const gltf = await loader.loadAsync(url, (e) => {
      if (onProgress && e.total) onProgress(e.loaded / e.total);
    });
    this.setModel(gltf.scene, gltf.animations || [], config);
  }

  /** Remove the current model and show a new one. */
  setModel(source, animations = [], config = {}) {
    this.clear();
    this.config = config || {};
    this.unitScale = UNIT_TO_M[this.config.units] || 1;

    // Admin "Setup" fixes (rotation / scale) go on a wrapper so the file itself is untouched
    const object = new THREE.Group();
    object.name = '_ModelRoot';
    object.add(source);
    const t = this.config.transform || {};
    if (Array.isArray(t.rotation)) {
      object.rotation.set(...t.rotation.map((d) => THREE.MathUtils.degToRad(Number(d) || 0)), 'XYZ');
    }
    object.scale.setScalar(Number(t.scale) > 0 ? Number(t.scale) : 1);
    this.model = object;
    this.stage.add(object);
    this.setSceneOptions(this.config.scene || {});

    // Sit the model on the ground, centred on the origin
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const c = box.getCenter(new THREE.Vector3());
    object.position.x -= c.x;
    object.position.z -= c.z;
    object.position.y -= box.min.y;
    object.updateMatrixWorld(true);

    this.box = new THREE.Box3().setFromObject(object);
    this.size = this.box.getSize(new THREE.Vector3());
    this.center = this.box.getCenter(new THREE.Vector3());
    this.radius = Math.max(this.size.length() / 2, 1e-3);
    this.ground.scale.setScalar(this.radius * 2.4);

    this._buildParts();

    // Live effects a .glb cannot carry (Unity particles/scripts): from config + FX_/wind markers
    this.effects = new EffectsManager(this, this.config.effects);

    // Animations
    this.clips = animations;
    if (animations.length) this.mixer = new THREE.AnimationMixer(object);

    this.camera.near = this.radius / 1000;
    this.camera.far = this.radius * 50;
    this.camera.updateProjectionMatrix();
    this.controls.minDistance = this.radius * 0.02; // lets you zoom in on small details of big scenes
    this.controls.maxDistance = this.radius * 12;
    this.view('iso', false);
    this.onChange('model');
  }

  clear() {
    if (this.model) {
      this.stage.remove(this.model);
      this.model.traverse((o) => {
        if (o.isMesh) {
          o.geometry?.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m?.dispose());
        }
      });
    }
    this.mixer?.stopAllAction();
    this.effects?.dispose();
    this.effects = null;
    this.model = null;
    this.mixer = null;
    this.action = null;
    this.clips = [];
    this.parts = [];
    this.partByMesh.clear();
    this.selected = this.hovered = null;
    this.explode = 0;
  }

  // ── Parts ──────────────────────────────────────────────────────────────────

  _buildParts() {
    const comps = Array.isArray(this.config.components) ? this.config.components : [];
    const compByName = new Map(comps.map((c) => [c.nodeName, c]));
    const groups = new Map(); // owner node -> part

    this.model.traverse((o) => {
      if (!o.isMesh) return;
      // Each mesh gets its own materials so recolouring one part never leaks to another
      const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
        const c = m.clone();
        c.userData.orig = {
          color: c.color ? c.color.clone() : null,
          roughness: c.roughness,
          metalness: c.metalness,
          roughnessMap: c.roughnessMap || null,
          metalnessMap: c.metalnessMap || null,
          envMapIntensity: c.envMapIntensity,
          emissive: c.emissive ? c.emissive.clone() : null,
          emissiveIntensity: c.emissiveIntensity,
        };
        return c;
      });
      o.material = Array.isArray(o.material) ? mats : mats[0];

      // Owner = nearest ancestor (or self) listed in config; otherwise the mesh itself
      let owner = null;
      for (let n = o; n && n !== this.model.parent; n = n.parent) {
        if (compByName.has(n.name)) { owner = n; break; }
      }
      owner = owner || o;
      let part = groups.get(owner);
      if (!part) {
        const comp = compByName.get(owner.name) || null;
        const rawName = owner.name || (o.parent && o.parent !== this.model ? o.parent.name : '') || `Part ${groups.size + 1}`;
        part = {
          id: owner.uuid,
          key: owner.name || owner.uuid, // stable key used in saved configs
          node: owner,
          meshes: [],
          comp,
          name: comp?.displayName || prettyName(rawName),
          hidden: false,
          color: null,
          finish: null,
        };
        groups.set(owner, part);
      }
      part.meshes.push(o);
      this.partByMesh.set(o, part);
    });

    this.parts = [...groups.values()];

    // Keys must be unique for saving configs
    const seen = new Map();
    this.parts.forEach((p) => {
      const n = seen.get(p.key) || 0;
      seen.set(p.key, n + 1);
      if (n) p.key = `${p.key}#${n}`;
    });

    // Exploded-view offsets (stored in the node's parent space so they survive stage moves)
    const mc = this.center;
    this.parts.forEach((p) => {
      p.basePos = p.node.position.clone();
      const pb = new THREE.Box3();
      p.meshes.forEach((m) => pb.expandByObject(m));
      p.box = pb;
      const pc = pb.getCenter(new THREE.Vector3());
      let worldOffset;
      if (Array.isArray(p.comp?.explodeOffset)) {
        worldOffset = new THREE.Vector3(...p.comp.explodeOffset);
      } else {
        const dir = pc.clone().sub(mc);
        if (dir.lengthSq() < 1e-8) dir.set(0, 1, 0).multiplyScalar(this.radius * 0.01);
        worldOffset = dir.multiplyScalar(0.55).add(dir.clone().normalize().multiplyScalar(this.radius * 0.12));
      }
      const parent = p.node.parent;
      const worldBase = p.node.getWorldPosition(new THREE.Vector3());
      const a = parent.worldToLocal(worldBase.clone());
      const b = parent.worldToLocal(worldBase.clone().add(worldOffset));
      p.localOffset = b.sub(a);
    });
  }

  getPart(key) {
    return this.parts.find((p) => p.key === key) || null;
  }

  stats() {
    let tris = 0;
    this.model?.traverse((o) => {
      if (o.isMesh && o.geometry) {
        const g = o.geometry;
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      }
    });
    return { parts: this.parts.length, triangles: Math.round(tris), clips: this.clips.length };
  }

  /** Size in metres [x, y, z] for the whole model or one part. */
  dimensions(part = null) {
    const s = part ? new THREE.Box3().setFromObject(part.node).getSize(new THREE.Vector3()) : this.size;
    return s ? [s.x, s.y, s.z].map((v) => v * this.unitScale) : [0, 0, 0];
  }

  _applyLook(part) {
    const sel = part === this.selected;
    const hov = part === this.hovered && !sel;
    const hasCustomLook = Boolean(part.color || part.finish);
    part.meshes.forEach((m) => {
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => {
        const o = mat.userData.orig || {};
        if (mat.color && o.color) mat.color.copy(part.color ? new THREE.Color(part.color) : o.color);
        const f = part.finish && FINISHES[part.finish];
        if ('roughness' in mat) mat.roughness = f ? f.roughness : o.roughness;
        if ('metalness' in mat) mat.metalness = f ? f.metalness : o.metalness;
        if ('envMapIntensity' in mat && o.envMapIntensity !== undefined) {
          mat.envMapIntensity = f ? f.envMapIntensity : o.envMapIntensity;
        }
        if ('roughnessMap' in mat) {
          const nextRMap = f ? null : (o.roughnessMap || null);
          if (mat.roughnessMap !== nextRMap) {
            mat.roughnessMap = nextRMap;
            mat.needsUpdate = true;
          }
        }
        if ('metalnessMap' in mat) {
          const nextMMap = f ? null : (o.metalnessMap || null);
          if (mat.metalnessMap !== nextMMap) {
            mat.metalnessMap = nextMMap;
            mat.needsUpdate = true;
          }
        }
        if (mat.emissive && o.emissive) {
          // Skip the blue selection tint once customized so the user sees the true chosen colour/finish
          if ((sel || hov) && !hasCustomLook) {
            mat.emissive.copy(SELECT_COLOR);
            mat.emissiveIntensity = sel ? 0.12 : 0.08;
          } else {
            mat.emissive.copy(o.emissive);
            mat.emissiveIntensity = o.emissiveIntensity ?? 1;
          }
        }
      });
    });
  }

  select(part, { focus = false } = {}) {
    const prev = this.selected;
    this.selected = part || null;
    if (prev) this._applyLook(prev);
    if (part) this._applyLook(part);
    this._updateOutline();
    this._updateVrLabel();
    if (focus && part) this.focusPart(part);
    this.onSelect(this.selected);
  }

  setHover(part) {
    if (part === this.hovered) return;
    const prev = this.hovered;
    this.hovered = part || null;
    if (prev) this._applyLook(prev);
    if (part) this._applyLook(part);
    this.renderer.domElement.style.cursor = part ? 'pointer' : '';
    this.onHover(this.hovered);
  }

  setColor(parts, hex) { parts.forEach((p) => { p.color = hex; this._applyLook(p); }); this.onChange('look'); }
  setFinish(parts, finish) { parts.forEach((p) => { p.finish = finish; this._applyLook(p); }); this.onChange('look'); }
  resetLook(parts) { parts.forEach((p) => { p.color = null; p.finish = null; this._applyLook(p); }); this.onChange('look'); }

  setHidden(part, hidden) {
    if (part.comp && part.comp.hideable === false && hidden) return;
    part.hidden = hidden;
    part.node.visible = !hidden;
    if (hidden && this.selected === part) this.select(null);
    this.onChange('visibility');
  }

  isolate(part) {
    this.parts.forEach((p) => { p.hidden = p !== part; p.node.visible = !p.hidden; });
    // A part nested inside a hidden part must keep its ancestors visible
    for (let n = part.node.parent; n && n !== this.model; n = n.parent) n.visible = true;
    this.onChange('visibility');
  }

  showAll() {
    this.parts.forEach((p) => { p.hidden = false; p.node.visible = true; });
    this.onChange('visibility');
  }

  // ── Exploded view ──────────────────────────────────────────────────────────

  setExplode(t) {
    this.explode = Math.min(1, Math.max(0, t));
    const e = this.explode * this.explode * (3 - 2 * this.explode); // smoothstep
    this.parts.forEach((p) => p.node.position.copy(p.basePos).addScaledVector(p.localOffset, e));
    this.onChange('explode');
  }

  animateExplode(target, ms = 700, { reframe = true } = {}) {
    this.explodeTween = { from: this.explode, to: target, t0: performance.now(), ms };
    // Pull the camera back so an exploded model still fits on screen
    if (reframe && !this.renderer.xr.isPresenting && this.model) {
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      this._flyTo(this.center, dir, this.radius * (1 + 0.6 * target), true);
    }
  }

  // ── Camera ─────────────────────────────────────────────────────────────────

  view(name, animate = true) {
    const dirs = {
      iso: [1, 0.65, 1.2], front: [0, 0.15, 1], back: [0, 0.15, -1],
      left: [-1, 0.15, 0], right: [1, 0.15, 0], top: [0, 1, 0.001],
    };
    // "iso" (the home button) uses the admin's saved start view when there is one
    const cam = this.config?.camera;
    const useStart = name === 'iso' && Array.isArray(cam?.dir);
    const d = new THREE.Vector3(...(Array.isArray(name) ? name : useStart ? cam.dir : dirs[name] || dirs.iso)).normalize();
    const ex = this.explodeTween ? this.explodeTween.to : this.explode;
    const zoom = useStart ? (Number(cam.zoom) || 1) : 1;
    this._flyTo(this.center, d, this.radius * zoom * (1 + 0.6 * ex), animate);
  }

  /** Current camera as a saveable start view: direction from the centre + zoom (1 = fit). */
  getCameraSetup() {
    const off = this.camera.position.clone().sub(this.center);
    const fov = (this.camera.fov * Math.PI) / 180;
    const fitDist = (this.radius / Math.sin(fov / 2)) * 1.15;
    const r = (v) => Math.round(v * 1000) / 1000;
    const dir = off.clone().normalize();
    return { dir: [r(dir.x), r(dir.y), r(dir.z)], zoom: r(Math.max(0.1, Math.min(10, off.length() / fitDist))) };
  }

  /** Brightness and ground shadow (background colour is handled by the page). */
  setSceneOptions({ exposure = 1, ground = true } = {}) {
    this.renderer.toneMappingExposure = Number(exposure) || 1;
    this.groundEnabled = ground !== false;
    if (this.ground && !this.renderer.xr.isPresenting) this.ground.visible = this.groundEnabled;
  }

  focusPart(part) {
    const b = new THREE.Box3().setFromObject(part.node);
    const c = b.getCenter(new THREE.Vector3());
    const r = Math.max(b.getSize(new THREE.Vector3()).length() / 2, this.radius * 0.15);
    const d = this.camera.position.clone().sub(this.controls.target).normalize();
    this._flyTo(c, d, r, true);
  }

  _flyTo(target, dir, radius, animate) {
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = (radius / Math.sin(fov / 2)) * 1.15;
    const pos = target.clone().add(dir.clone().multiplyScalar(dist));
    if (!animate) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      return;
    }
    this.camTween = {
      p0: this.camera.position.clone(), p1: pos,
      t0v: this.controls.target.clone(), t1v: target.clone(),
      start: performance.now(), ms: 650,
    };
  }

  setAutoRotate(on) {
    this.autoRotate = on;
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 1.6;
  }

  // ── Animation ──────────────────────────────────────────────────────────────

  play(index = 0) {
    if (!this.mixer || !this.clips[index]) return;
    if (this.action && this.action.getClip() !== this.clips[index]) this.action.stop();
    this.action = this.mixer.clipAction(this.clips[index]);
    this.action.paused = false;
    this.action.play();
    this.mixer.timeScale = this.speed;
  }
  pause() { if (this.action) this.action.paused = true; }
  stopAnimation() { if (this.action) { this.action.stop(); this.action = null; } }
  isPlaying() { return !!(this.action && this.action.isRunning()); }
  setSpeed(s) { this.speed = s; if (this.mixer) this.mixer.timeScale = s; }
  seek(fraction) {
    if (!this.action) return;
    const d = this.action.getClip().duration;
    this.action.time = d * fraction;
    this.mixer.update(0);
  }
  progress() {
    if (!this.action) return 0;
    const d = this.action.getClip().duration || 1;
    return (this.action.time % d) / d;
  }

  // ── Interaction ────────────────────────────────────────────────────────────

  _bindPointer() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 6) return; // that was an orbit drag, not a click
      const part = this._pick(e);
      this.select(part === this.selected ? null : part);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      this.setHover(this._pick(e));
    });
    el.addEventListener('pointerleave', () => this.setHover(null));
    el.addEventListener('dblclick', (e) => {
      const part = this._pick(e);
      if (part) this.focusPart(part); else this.view('iso');
    });
  }

  _pick(e) {
    if (!this.model) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this._firstPart(this.raycaster.intersectObject(this.model, true));
  }

  _firstPart(hits) {
    for (const h of hits) {
      if (!this._isShown(h.object)) continue;
      const p = this.partByMesh.get(h.object);
      if (p) return p;
    }
    return null;
  }

  _isShown(o) {
    for (let n = o; n; n = n.parent) if (!n.visible) return false;
    return true;
  }

  /** PNG data URL of the current view. */
  screenshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  /** Real-world size (m) of the largest side of the model. */
  realMaxSize() {
    return this.size ? Math.max(this.size.x, this.size.y, this.size.z) * this.unitScale : 0;
  }

  /**
   * Scale used for AR. Objects up to 5 m keep their real size; anything bigger
   * (buildings, landscapes) becomes a ~1.5 m table-top model, since nobody can place 3 km in a room.
   */
  arScale() {
    const m = this.realMaxSize();
    return m > 5 ? 1.5 / m : 1;
  }

  /** Export what the visitor currently sees (colours, finishes, hidden parts, explode) as a .glb in metres. */
  async exportGLB({ forAR = false } = {}) {
    const sel = this.selected, hov = this.hovered;
    this.selected = this.hovered = null;
    if (sel) this._applyLook(sel);
    if (hov) this._applyLook(hov);
    const pos = this.model.position.clone(), scl = this.model.scale.clone();
    const k = this.unitScale * (forAR ? this.arScale() : 1);
    this.model.position.multiplyScalar(k);
    this.model.scale.multiplyScalar(k);
    this.model.updateMatrixWorld(true);
    try {
      const exporter = new GLTFExporter();
      // Export a wrapper so the model's own transform (centering + unit scale) is kept
      const wrap = new THREE.Group();
      const parent = this.model.parent;
      wrap.add(this.model);
      const out = await exporter.parseAsync(wrap, { binary: true, onlyVisible: true, animations: this.clips });
      parent.add(this.model);
      return out;
    } finally {
      this.model.position.copy(pos);
      this.model.scale.copy(scl);
      if (this.model.parent !== this.stage) this.stage.add(this.model);
      this.selected = sel; this.hovered = hov;
      if (sel) this._applyLook(sel);
    }
  }

  // ── State (for saving / sharing) ───────────────────────────────────────────

  getState() {
    const colors = {}, finishes = {}, hidden = [];
    this.parts.forEach((p) => {
      if (p.color) colors[p.key] = p.color;
      if (p.finish) finishes[p.key] = p.finish;
      if (p.hidden) hidden.push(p.key);
    });
    return { colors, finishes, hidden, explode: Math.round(this.explode * 100) / 100 };
  }

  setState(s = {}) {
    // The server stores "." and "$" in names as "_" (MongoDB keys), so match both spellings
    const alt = (k) => k.replace(/[.$]/g, '_');
    const pick = (map, k) => (map ? map[k] ?? map[alt(k)] : undefined);
    const hidden = new Set(s.hidden || []);
    this.parts.forEach((p) => {
      p.color = pick(s.colors, p.key) || null;
      p.finish = pick(s.finishes, p.key) || null;
      p.hidden = hidden.has(p.key) || hidden.has(alt(p.key));
      p.node.visible = !p.hidden;
      this._applyLook(p);
    });
    this.setExplode(Number(s.explode) || 0);
    this.onChange('state');
  }

  // ── VR (WebXR) ─────────────────────────────────────────────────────────────

  static async vrSupported() {
    try { return !!(navigator.xr && (await navigator.xr.isSessionSupported('immersive-vr'))); } catch { return false; }
  }

  async enterVR() {
    const session = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });
    this.xrMode = 'vr';
    this.renderer.xr.setReferenceSpaceType('local-floor');
    await this.renderer.xr.setSession(session);
    return session;
  }

  // ── Live AR (WebXR immersive-ar: Android Chrome) ───────────────────────────
  // Unlike the model-viewer AR, this renders the explorer's own scene in the camera view,
  // so animations, live effects (snow/wind) and part selection all keep working.

  static async arSupported() {
    try { return !!(navigator.xr && (await navigator.xr.isSessionSupported('immersive-ar'))); } catch { return false; }
  }

  /** @param {HTMLElement} overlay  element shown on top of the camera view (buttons/hints) */
  async enterAR(overlay) {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay', 'local-floor'],
      ...(overlay ? { domOverlay: { root: overlay } } : {}),
    });
    this.xrMode = 'ar';
    this.renderer.xr.setReferenceSpaceType('local');
    await this.renderer.xr.setSession(session);
    const viewerSpace = await session.requestReferenceSpace('viewer');
    this.hitSource = await session.requestHitTestSource({ space: viewerSpace });
    session.addEventListener('end', () => { this.hitSource = null; });
    return session;
  }

  exitXR() { this.renderer.xr.getSession()?.end(); }

  /** Let the user tap the floor again to move the model. */
  arReplace() {
    if (this.xrMode !== 'ar') return;
    this.arPlaced = false;
    this.stage.visible = false;
    this.onChange('ar-placing');
  }

  _arHitTest() {
    const frame = this.renderer.xr.getFrame();
    if (!frame || !this.hitSource || this.arPlaced) { this.reticle.visible = false; return; }
    const hits = frame.getHitTestResults(this.hitSource);
    const pose = hits.length ? hits[0].getPose(this.renderer.xr.getReferenceSpace()) : null;
    this.reticle.visible = !!pose;
    if (pose) this.reticle.matrix.fromArray(pose.transform.matrix);
  }

  _arPlace() {
    if (!this.reticle.visible) return;
    const p = new THREE.Vector3().setFromMatrixPosition(this.reticle.matrix);
    this.stage.position.copy(p);
    const cam = this.renderer.xr.getCamera().getWorldPosition(new THREE.Vector3());
    this.stage.rotation.set(0, Math.atan2(cam.x - p.x, cam.z - p.z), 0); // front faces the user
    this.stage.visible = true;
    this.arPlaced = true;
    this.reticle.visible = false;
    this.onChange('ar-placed');
  }

  _setupXR() {
    const r = this.renderer;
    const factory = new XRControllerModelFactory();
    const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
    this.controllers = [0, 1].map((i) => {
      const c = r.xr.getController(i);
      const ray = new THREE.Line(rayGeo, new THREE.LineBasicMaterial({ color: 0x38bdf8 }));
      ray.scale.z = 4;
      c.add(ray);
      c.addEventListener('selectstart', () => {
        if (this.xrMode === 'ar' && !this.arPlaced) { this._arPlace(); return; }
        const part = this._xrPick(c);
        this.select(part === this.selected ? null : part);
      });
      c.addEventListener('squeezestart', () => this.animateExplode(this.explode > 0.5 ? 0 : 1));
      c.addEventListener('connected', (e) => { c.userData.inputSource = e.data; });
      this.scene.add(c);
      const grip = r.xr.getControllerGrip(i);
      grip.add(factory.createControllerModel(grip));
      this.scene.add(grip);
      return c;
    });

    // VR room: soft floor grid + a label that floats over the selected part
    this.vrRoom = new THREE.Group();
    const grid = new THREE.GridHelper(10, 20, 0x38bdf8, 0x334155);
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    this.vrRoom.add(grid);
    this.vrRoom.visible = false;
    this.scene.add(this.vrRoom);
    this.vrLabel = this._makeLabel();
    this.vrLabel.visible = false;
    this.scene.add(this.vrLabel);

    // AR placement ring
    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.08, 0.1, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    this.reticle.matrixAutoUpdate = false;
    this.reticle.visible = false;
    this.scene.add(this.reticle);

    r.xr.addEventListener('sessionstart', () => {
      this._preVR = {
        pos: this.stage.position.clone(), scale: this.stage.scale.clone(), rot: this.stage.rotation.y,
        bg: this.scene.background, near: this.camera.near, far: this.camera.far,
      };
      const maxDim = this.realMaxSize();
      if (this.xrMode === 'ar') {
        // Same size rule as the AR viewer: real size up to 5 m, bigger scenes become table-top
        this.stage.scale.setScalar(this.unitScale * this.arScale());
        this.stage.visible = false;      // shown once the user taps a surface
        this.arPlaced = false;
        this.scene.background = null;    // camera feed shows through
        this.vrRoom.visible = false;
        this.ground.visible = true;      // soft contact shadow
        this.camera.near = 0.01;
        this.camera.far = 100;
        this.camera.updateProjectionMatrix();
        this.controllers.forEach((c) => c.children.forEach((ch) => { ch.visible = false; })); // no laser rays on a phone
        if (this.clips.length && !this.isPlaying()) this.play(0);
        this.onChange('ar-start');
        return;
      }
      // A big scene with a "VR_Start" marker (e.g. exported from Unity) = stand inside it at real size
      const start = maxDim > 4 ? this.model.getObjectByName('VR_Start') : null;
      this.vrWalk = !!start;
      if (start) {
        this.stage.position.set(0, 0, 0);
        this.stage.rotation.set(0, 0, 0);
        this.stage.scale.setScalar(this.unitScale);
        this.stage.updateMatrixWorld(true);
        const p = start.getWorldPosition(new THREE.Vector3());
        // Face the middle of the scene
        const d = this.center.clone().multiplyScalar(this.unitScale).sub(p);
        const yaw = Math.PI - Math.atan2(d.x, d.z);
        this.stage.rotation.y = yaw;
        this.stage.position.copy(p.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).negate());
        this.scene.background = new THREE.Color(0x8fb8e0); // daylight sky (blue enough for white snow to show)
        this.vrRoom.visible = false;
        this.camera.near = 0.05;
        this.camera.far = Math.max(100, maxDim * 4);
      } else {
        // Objects: real size when it makes sense, otherwise fit to ~1.2 m
        let scale = this.unitScale;
        if (maxDim > 4 || maxDim < 0.15) scale *= 1.2 / maxDim;
        const realMax = maxDim * (scale / this.unitScale);
        this.stage.scale.setScalar(scale);
        const onTable = realMax < 1.2;
        this.stage.position.set(0, onTable ? 0.8 : 0, -Math.max(1.1, realMax * 1.1));
        this.scene.background = new THREE.Color(0x0b1220);
        this.vrRoom.visible = true;
        this.camera.near = 0.02;
        this.camera.far = 200;
      }
      this.camera.updateProjectionMatrix();
      this.ground.visible = false;
      // There are no buttons inside the headset, so start the first animation automatically
      if (this.clips.length && !this.isPlaying()) this.play(0);
      this.onChange(this.vrWalk ? 'xr-start-walk' : 'xr-start');
    });
    r.xr.addEventListener('sessionend', () => {
      const p = this._preVR;
      if (p) {
        this.stage.position.copy(p.pos);
        this.stage.scale.copy(p.scale);
        this.stage.rotation.y = p.rot;
        this.scene.background = p.bg;
        this.camera.near = p.near;
        this.camera.far = p.far;
        this.camera.updateProjectionMatrix();
      }
      this.vrWalk = false;
      this.xrMode = null;
      this.arPlaced = false;
      this.controllers.forEach((c) => c.children.forEach((ch) => { ch.visible = true; }));
      this.stage.visible = true;
      this.reticle.visible = false;
      this.vrRoom.visible = false;
      this.vrLabel.visible = false;
      this.ground.visible = this.groundEnabled !== false;
      this.resize();
      this.onChange('xr-end');
    });
  }

  _xrPick(controller) {
    if (!this.model) return null;
    const m = new THREE.Matrix4().identity().extractRotation(controller.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(m);
    return this._firstPart(this.raycaster.intersectObject(this.model, true));
  }

  _xrThumbsticks(dt) {
    // Left/right on either thumbstick spins the model; up/down scales it
    this.controllers.forEach((c) => {
      const gp = c.userData.inputSource?.gamepad;
      if (!gp || gp.axes.length < 4) return;
      const x = gp.axes[2], y = gp.axes[3];
      if (this.vrWalk) {
        // Standing inside a scene: turn the world around the viewer (no scaling)
        if (Math.abs(x) > 0.15) {
          const a = -x * dt * 1.2;
          this.stage.rotation.y += a;
          this.stage.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
        }
        return;
      }
      if (Math.abs(x) > 0.15) this.stage.rotation.y += x * dt * 1.8;
      if (Math.abs(y) > 0.3) this.stage.scale.multiplyScalar(1 - y * dt * 0.8);
    });
  }

  _updateOutline() {
    const p = this.selected;
    this.outline.visible = !!(p && this._isShown(p.node));
    if (this.outline.visible) {
      this.outline.box.setFromObject(p.node);
      this.outline.box.expandByScalar(this.radius * 0.01);
    }
  }

  _makeLabel() {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 128;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sprite.scale.set(0.4, 0.1, 1);
    sprite.renderOrder = 999;
    sprite.userData = { canvas, tex };
    return sprite;
  }

  _updateVrLabel() {
    const l = this.vrLabel;
    if (!l) return;
    const p = this.selected;
    if (!p || !this.renderer.xr.isPresenting) { l.visible = false; return; }
    const k = this.xrMode === 'ar' ? 0.4 : 1; // smaller labels on a phone
    l.scale.set(0.4 * k, 0.1 * k, 1);
    const { canvas, tex } = l.userData;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(15,23,42,0.88)';
    ctx.beginPath();
    ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 28);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '600 48px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.name.slice(0, 22), canvas.width / 2, canvas.height / 2);
    tex.needsUpdate = true;
    l.visible = true;
  }

  // ── Internals ──────────────────────────────────────────────────────────────

  _makeGround() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(15,23,42,0.32)');
    grad.addColorStop(0.55, 'rgba(15,23,42,0.10)');
    grad.addColorStop(1, 'rgba(15,23,42,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.0005;
    mesh.renderOrder = -1;
    return mesh;
  }

  resize() {
    if (this.renderer.xr.isPresenting) return;
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _tick() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const now = performance.now();

    if (this.camTween) {
      const t = Math.min(1, (now - this.camTween.start) / this.camTween.ms);
      const e = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.camTween.p0, this.camTween.p1, e);
      this.controls.target.lerpVectors(this.camTween.t0v, this.camTween.t1v, e);
      if (t >= 1) this.camTween = null;
    }
    if (this.explodeTween) {
      const k = this.explodeTween;
      const t = Math.min(1, (now - k.t0) / k.ms);
      this.setExplode(k.from + (k.to - k.from) * t);
      if (t >= 1) this.explodeTween = null;
    }

    this.mixer?.update(dt);
    this.effects?.tick(dt, this.camera, this.renderer);
    if (this.xrMode === 'ar') this._arHitTest();
    if (this.selected || this.outline.visible) this._updateOutline();

    if (this.renderer.xr.isPresenting) {
      this._xrThumbsticks(dt);
      if (this.selected && this.vrLabel.visible) {
        const b = new THREE.Box3().setFromObject(this.selected.node);
        this.vrLabel.position.set((b.min.x + b.max.x) / 2, b.max.y + 0.08, (b.min.z + b.max.z) / 2);
      }
    } else {
      this.controls.update();
    }
    this.renderer.render(this.scene, this.camera);
  }
}

export { THREE };
