/**
 * workshop/effects.js
 * Live effects that a .glb file cannot carry (Unity particle systems / scripts),
 * rebuilt in the browser so they also play in VR and live AR.
 *
 * WindSnowEffect — recreates IceWindController.cs from the Unity package:
 *   - snow plumes streaming off each summit   (markers named "WindEmitter_Peak_*")
 *   - low drifting snow across the ledge      (marker "WindEmitter_Ground")
 *   - fine snow grains blowing past the viewer (VR, when standing at "VR_Start")
 *   - wind direction from "WindDir_From" → "WindDir_To"
 *
 * Any model exported from Unity with these empty marker objects gets the effect
 * automatically — no per-model code. Everything runs on the GPU (one draw call per system).
 */

import * as THREE from 'three';

const VERT = /* glsl */ `
  attribute vec4 seed;            // xyz = random offset, w = random phase
  uniform float uTime;
  uniform float uLife;            // seconds a particle lives
  uniform vec3  uOrigin;          // emitter position (stage space)
  uniform vec3  uSpread;          // random start box half-size
  uniform vec3  uWind;            // travel per second
  uniform float uRise;            // vertical lift over a lifetime
  uniform float uTurb;            // turbulence amplitude
  uniform float uSize;            // particle size in model units
  uniform float uPixelScale;      // projection * viewport factor
  uniform float uWrap;            // >0: particles wrap inside a box around uOrigin (viewer grains)
  varying float vAlpha;

  void main() {
    float t = uTime + seed.w * uLife;
    float age = fract(t / uLife);
    vec3 p;
    if (uWrap > 0.0) {
      vec3 local = (seed.xyz - 0.5) * 2.0 * uSpread + uWind * t;
      p = uOrigin + mod(local + uSpread, 2.0 * uSpread) - uSpread;
      vAlpha = 0.85;
    } else {
      vec3 start = uOrigin + (seed.xyz - 0.5) * 2.0 * uSpread;
      float life = age * uLife;
      p = start + uWind * life + vec3(0.0, uRise * age * age, 0.0);
      // swirl so the stream does not look like straight lines
      p += uTurb * vec3(sin(t * 1.7 + seed.y * 20.0), sin(t * 1.3 + seed.x * 17.0) * 0.6, cos(t * 1.1 + seed.z * 23.0)) * age;
      vAlpha = smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.55, 1.0, age));
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uSize * (0.6 + seed.x) * uPixelScale / max(-mv.z, 0.001), 0.0, 64.0);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c) * 4.0;
    float soft = exp(-d * 3.0);
    if (soft < 0.02) discard;
    gl_FragColor = vec4(uColor, soft * vAlpha * uOpacity);
  }
`;

function makeSystem({ count, origin, spread, wind, life, rise = 0, turb = 0, size, opacity = 0.8, wrap = false, color }) {
  const geo = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  // Positions are computed in the shader; a dummy attribute keeps three.js happy
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uLife: { value: life },
      uOrigin: { value: origin.clone() },
      uSpread: { value: spread.clone() },
      uWind: { value: wind.clone() },
      uRise: { value: rise },
      uTurb: { value: turb },
      uSize: { value: size },
      uPixelScale: { value: 500 },
      uWrap: { value: wrap ? 1 : 0 },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  pts.userData.baseWind = wind.clone();
  return pts;
}

export class WindSnowEffect {
  /** True if the model has the Unity wind markers. */
  static detect(model) {
    return !!(model && model.getObjectByName('WindDir_From') && model.getObjectByName('WindDir_To'));
  }

  constructor(viewer, { strength = 1, gustiness = 0.45, gustPeriod = 6, color = '#f7f9ff' } = {}) {
    this.viewer = viewer;
    this.strength = strength;
    this.gustiness = gustiness;
    this.gustPeriod = gustPeriod;
    this.enabled = true;
    this.time = 0;
    this.group = new THREE.Group();
    this.group.name = '_WindSnow';
    viewer.stage.add(this.group);

    const stage = viewer.stage;
    const model = viewer.model;
    stage.updateMatrixWorld(true);
    // Marker positions in stage space (the stage is what moves/scales for VR and AR)
    const inv = new THREE.Matrix4().copy(stage.matrixWorld).invert();
    const pos = (o) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);

    const from = pos(model.getObjectByName('WindDir_From'));
    const to = pos(model.getObjectByName('WindDir_To'));
    const dir = to.clone().sub(from);
    dir.y = 0;
    if (dir.lengthSq() < 1e-10) dir.set(1, 0, 0);
    dir.normalize();
    this.dir = dir;

    const R = viewer.radius;                       // whole scene
    const L = Math.max(from.distanceTo(to), R * 0.01); // ledge-scale distance from the markers
    const side = new THREE.Vector3(-dir.z, 0, dir.x); // horizontal, across the wind
    const box = (along, up, across) => new THREE.Vector3(
      Math.abs(dir.x) * along + Math.abs(side.x) * across, up, Math.abs(dir.z) * along + Math.abs(side.z) * across);

    this.systems = [];
    const peaks = [];
    model.traverse((o) => { if (/^WindEmitter_Peak/i.test(o.name)) peaks.push(o); });

    // 1) Summit plumes: long, wide streams leaving each peak
    peaks.forEach((p) => {
      this.systems.push(makeSystem({
        count: 2400, origin: pos(p), spread: box(R * 0.012, R * 0.012, R * 0.025),
        wind: dir.clone().multiplyScalar(R * 0.045), life: 7, rise: R * 0.06, turb: R * 0.035,
        size: R * 0.012, opacity: 0.6, color,
      }));
    });

    // 2) Ground drift sweeping across the ledge
    const ground = model.getObjectByName('WindEmitter_Ground');
    if (ground) {
      const g = pos(ground).addScaledVector(dir, -L * 0.4);
      g.y += L * 0.02;
      this.systems.push(makeSystem({
        count: 3000, origin: g, spread: box(L * 0.2, L * 0.015, L * 0.35),
        wind: dir.clone().multiplyScalar(L * 0.22), life: 4, rise: L * 0.01, turb: L * 0.012,
        size: L * 0.006, opacity: 0.8, color,
      }));
    }

    // 3) Grains around the viewer (VR only; follows the headset)
    this.grains = makeSystem({
      count: 2200, origin: new THREE.Vector3(), spread: new THREE.Vector3(6, 3, 6).divideScalar(viewer.unitScale),
      wind: dir.clone().multiplyScalar(9 / viewer.unitScale), life: 1, size: 0.012 / viewer.unitScale, opacity: 0.9,
      wrap: true, color,
    });
    this.grains.visible = false;
    this.systems.push(this.grains);

    this.systems.forEach((s) => this.group.add(s));
  }

  setEnabled(on) { this.enabled = on; this.group.visible = on; }
  setStrength(s) { this.strength = Math.max(0, s); }

  update(dt, camera, renderer) {
    if (!this.enabled) return;
    const gust = 1 + this.gustiness * Math.sin((this.time / this.gustPeriod) * Math.PI * 2) * 0.6
      + this.gustiness * 0.25 * Math.sin(this.time * 2.3);
    this.time += dt * this.strength * gust;

    // Pixel size factor: projection[1][1] * half viewport height * stage scale
    const xr = renderer.xr.isPresenting;
    const h = xr ? (renderer.xr.getCamera().cameras[0]?.viewport?.w || 1600) : renderer.domElement.height;
    const cam = xr ? renderer.xr.getCamera() : camera;
    const proj = cam.projectionMatrix.elements[5] || 2;
    const pixelScale = proj * h * 0.5 * this.viewer.stage.scale.x;

    // Grains only while standing inside the scene in VR
    this.grains.visible = !!this.viewer.vrWalk;
    if (this.grains.visible) {
      const headWorld = cam.getWorldPosition(new THREE.Vector3());
      this.grains.material.uniforms.uOrigin.value.copy(this.viewer.stage.worldToLocal(headWorld));
    }

    this.systems.forEach((s) => {
      const u = s.material.uniforms;
      u.uTime.value = this.time;
      u.uPixelScale.value = pixelScale;
    });
  }

  dispose() {
    this.systems.forEach((s) => { s.geometry.dispose(); s.material.dispose(); });
    this.group.removeFromParent();
  }
}
