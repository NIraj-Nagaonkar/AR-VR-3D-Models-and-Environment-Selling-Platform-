/**
 * workshop/ocean.js
 * Live ocean / water surface for the Workshop — the moving waves that a Unity water shader or
 * simulation script produces, rebuilt in the browser so they play in the explorer, VR and live AR.
 *
 * How it works
 *   - The water part from the model (e.g. "Ocean", "Water", "Sea") keeps its place, size and
 *     click-to-select behaviour, but its flat surface is hidden.
 *   - A finely divided surface is laid over the same area and animated on the GPU with
 *     Gerstner waves (the standard real-time ocean model: rolling crests, troughs, sideways motion).
 *   - Colour shifts from deep to light water with height, and white foam forms on the crests.
 *
 * Settings (from the effect): color = water colour, size = wave height, amount = foam, speed = wave speed.
 */

import * as THREE from 'three';

// Six waves of decreasing size, in different directions: [dirX, dirZ, steepness, wavelength (fraction of the largest)]
const WAVES = [
  [1.0, 0.25, 0.26, 1.0],
  [0.7, -0.7, 0.2, 0.62],
  [-0.35, 1.0, 0.16, 0.41],
  [0.95, 0.55, 0.13, 0.27],
  [0.2, -1.0, 0.1, 0.17],
  [-0.8, -0.45, 0.08, 0.11],
];
const PERIOD = 6.5; // seconds for the largest wave — keeps motion believable at any model scale

/**
 * @param {object} o
 * @param {THREE.Box3} o.box       area of the water in stage space
 * @param {number} o.waveHeight    1 = normal
 * @param {number} o.foam          1 = normal
 * @param {string} o.color         water colour
 * @param {boolean} o.lowDetail    fewer triangles (phones)
 */
export function createOceanSurface({ box, waveHeight = 1, foam = 1, color = '#1e6f9f', lowDetail = false, wind = new THREE.Vector3(1, 0, 0) }) {
  const size = box.getSize(new THREE.Vector3());
  const L = Math.max(size.x, size.z, 1e-6);
  const segs = lowDetail ? 128 : 220;
  const sx = Math.max(8, Math.round((segs * size.x) / L));
  const sz = Math.max(8, Math.round((segs * size.z) / L));
  const geo = new THREE.PlaneGeometry(Math.max(size.x, 1e-6), Math.max(size.z, 1e-6), sx, sz).rotateX(-Math.PI / 2);

  // Largest wavelength ~ a third of the water area, so several crests are always visible
  const lambdaMax = L * 0.33;
  const g = (2 * Math.PI * lambdaMax) / (PERIOD * PERIOD); // "gravity" scaled to the model
  const angle = Math.atan2(wind.z, wind.x);
  const waves = WAVES.map(([dx, dz, steep, f]) => {
    // Rotate the wave set so the main swell follows the scene's wind direction
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const d = new THREE.Vector2(dx * ca - dz * sa, dx * sa + dz * ca).normalize();
    return new THREE.Vector4(d.x, d.y, steep, lambdaMax * f);
  });
  const ampTotal = waves.reduce((s, w) => s + (w.z / ((2 * Math.PI) / w.w)), 0) * waveHeight;

  const uniforms = {
    uTime: { value: 0 },
    uWaves: { value: waves },
    uHeight: { value: waveHeight },
    uG: { value: g },
    uAmp: { value: Math.max(ampTotal, 1e-6) },
    uFoam: { value: foam },
    uWater: { value: new THREE.Color(color) },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.07,
    metalness: 0,
    clearcoat: 0.25,
    clearcoatRoughness: 0.2,
    envMapIntensity: 0.8,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uHeight, uG, uAmp;
        uniform vec4 uWaves[6];
        varying float vWaveH;
        vec3 gPos;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 p0 = position;
        gPos = p0;
        vec3 tng = vec3(1.0, 0.0, 0.0);
        vec3 bin = vec3(0.0, 0.0, 1.0);
        for (int i = 0; i < 6; i++) {
          vec4 w = uWaves[i];
          float k = 6.28318530718 / w.w;
          float c = sqrt(uG / k);
          vec2 d = w.xy;
          float steep = w.z * uHeight;
          float f = k * (dot(d, p0.xz) - c * uTime);
          float a = steep / k;
          float cf = cos(f), sf = sin(f);
          gPos += vec3(d.x * a * cf, a * sf, d.y * a * cf);
          tng += vec3(-d.x * d.x * steep * sf, d.x * steep * cf, -d.x * d.y * steep * sf);
          bin += vec3(-d.x * d.y * steep * sf, d.y * steep * cf, -d.y * d.y * steep * sf);
        }
        vWaveH = (gPos.y - p0.y) / uAmp;
        vec3 objectNormal = normalize(cross(bin, tng));
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3( tangent.xyz );
        #endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = gPos;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uFoam;
        uniform vec3 uWater;
        varying float vWaveH;`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
        vec3 deep = uWater * 0.32;
        vec3 shallow = mix(uWater, vec3(0.35, 0.75, 0.8), 0.25);
        vec3 col = mix(deep, shallow, smoothstep(-0.8, 0.9, vWaveH));
        float foam = smoothstep(0.72, 1.05, vWaveH) * clamp(uFoam, 0.0, 3.0) * 0.6;
        col = mix(col, vec3(0.96, 0.98, 1.0), clamp(foam, 0.0, 1.0));
        vec4 diffuseColor = vec4( col, opacity );`);
  };
  // Separate shader program per ocean (uniforms are per surface)
  mat.customProgramCacheKey = () => 'workshop-ocean';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = '_OceanSurface';
  const c = box.getCenter(new THREE.Vector3());
  mesh.position.set(c.x, box.max.y, c.z);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.userData.uniforms = uniforms;
  mesh.userData.isOcean = true;
  return mesh;
}

/** Name looks like a water surface: Ocean, Sea, Water, Lake, River, Pond (as a separate word). */
export const WATER_NAME = /(^|[^a-z])(ocean|sea|water|lake|river|pond)([^a-z]|$)/i;
