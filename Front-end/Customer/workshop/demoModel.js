/**
 * workshop/demoModel.js
 * A built-in sample model (a camera drone) so the Workshop always has something to explore,
 * even before any .glb has been uploaded. It is built the same way a real model is used:
 * named parts + a config object + glTF-style animation clips.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const mat = (color, roughness = 0.5, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function mesh(name, geometry, material, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  m.position.set(...pos);
  m.rotation.set(...rot);
  return m;
}

function spinClip(name, nodes, seconds) {
  const times = [0, seconds / 4, seconds / 2, (3 * seconds) / 4, seconds];
  const tracks = nodes.map(({ node, dir }) => {
    const values = [];
    times.forEach((_, i) => {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dir * i * (Math.PI / 2));
      values.push(q.x, q.y, q.z, q.w);
    });
    return new THREE.QuaternionKeyframeTrack(`${node}.quaternion`, times, values);
  });
  return new THREE.AnimationClip(name, seconds, tracks);
}

export const DEMO_ID = 'demo-drone';

export function buildDemoModel() {
  const root = new THREE.Group();
  root.name = 'Workshop_Drone';

  const shell = mat('#f8fafc', 0.35);
  const dark = mat('#1f2937', 0.6);
  const accent = mat('#0ea5e9', 0.4);
  const metal = mat('#9ca3af', 0.3, 1);

  const H = 0.16; // body height above the ground
  root.add(mesh('Body', new RoundedBoxGeometry(0.2, 0.06, 0.26, 4, 0.025), shell, [0, H, 0]));
  root.add(mesh('Canopy', new THREE.SphereGeometry(0.075, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), accent, [0, H + 0.03, 0.02]));
  root.add(mesh('Battery', new RoundedBoxGeometry(0.09, 0.035, 0.14, 3, 0.01), dark, [0, H + 0.03, -0.07]));
  root.add(mesh('Status_LED', new THREE.SphereGeometry(0.008, 16, 8), new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 1.5 }), [0, H + 0.05, -0.145]));

  // Arms, motors and propellers at the four corners
  const corners = { FL: [-1, 1], FR: [1, 1], BL: [-1, -1], BR: [1, -1] };
  const bladeA = new THREE.BoxGeometry(0.2, 0.004, 0.022);
  const bladeB = bladeA.clone().rotateY(Math.PI / 2);
  const propGeo = mergeGeometries([bladeA, bladeB]);
  Object.entries(corners).forEach(([k, [sx, sz]]) => {
    const ax = sx * 0.17, az = sz * 0.17;
    const len = Math.hypot(ax, az) - 0.07;
    const ang = Math.atan2(ax, az);
    const arm = mesh(`Arm_${k}`, new THREE.CylinderGeometry(0.011, 0.011, len, 16), dark,
      [Math.sin(ang) * (0.07 + len / 2), H, Math.cos(ang) * (0.07 + len / 2)]);
    arm.rotation.set(Math.PI / 2, ang, 0, 'YXZ'); // lay the cylinder flat, then point it at the corner
    root.add(arm);
    root.add(mesh(`Motor_${k}`, new THREE.CylinderGeometry(0.022, 0.024, 0.035, 24), metal, [ax, H + 0.012, az]));
    root.add(mesh(`Prop_${k}`, propGeo, mat('#334155', 0.45), [ax, H + 0.034, az]));
  });

  // Landing gear
  [-1, 1].forEach((s, i) => {
    const skid = new THREE.Group();
    skid.name = `Landing_Gear_${i ? 'R' : 'L'}`;
    const legGeo = new THREE.CylinderGeometry(0.006, 0.006, H - 0.03, 12);
    const legs = mergeGeometries([
      legGeo.clone().translate(0, (H - 0.03) / 2, 0.07),
      legGeo.clone().translate(0, (H - 0.03) / 2, -0.07),
      new THREE.CylinderGeometry(0.007, 0.007, 0.24, 12).rotateX(Math.PI / 2),
    ]);
    root.add(mesh(skid.name, legs, dark, [s * 0.075, 0.004, 0]));
  });

  // Camera gimbal under the nose (tilts in the "Camera sweep" animation)
  const gimbal = mesh('Gimbal', new THREE.SphereGeometry(0.032, 32, 16), dark, [0, H - 0.055, 0.1]);
  gimbal.add(mesh('Camera_Lens', new THREE.CylinderGeometry(0.014, 0.016, 0.02, 24), mat('#0f172a', 0.1, 0.2), [0, 0, 0.03], [Math.PI / 2, 0, 0]));
  root.add(gimbal);

  const props = Object.keys(corners).map((k, i) => ({ node: `Prop_${k}`, dir: i % 3 === 0 ? 1 : -1 }));
  const tiltTimes = [0, 1.5, 3, 4.5, 6];
  const tiltValues = [];
  [0, -0.5, 0, 0.4, 0].forEach((a) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(a, a * 0.6, 0));
    tiltValues.push(q.x, q.y, q.z, q.w);
  });
  const animations = [
    spinClip('Propellers spin', props, 0.4),
    new THREE.AnimationClip('Camera sweep', 6, [new THREE.QuaternionKeyframeTrack('Gimbal.quaternion', tiltTimes, tiltValues)]),
  ];

  const C = (nodeName, displayName, description, specs, colorPresets = []) => ({ nodeName, displayName, description, specs, colorPresets, hideable: true });
  const propPresets = ['#334155', '#f97316', '#e11d48', '#f8fafc'];
  const config = {
    units: 'm',
    globalPresets: ['#f8fafc', '#111827', '#0ea5e9', '#16a34a', '#f59e0b', '#e11d48'],
    components: [
      C('Body', 'Main body', 'Carbon-reinforced shell that houses the flight controller and wiring.', { Material: 'PC + carbon fibre', Weight: '310 g' }, ['#f8fafc', '#111827', '#64748b']),
      C('Canopy', 'Sensor canopy', 'Transparent-look dome covering GPS and obstacle sensors.', { Sensors: 'GPS, IMU, barometer' }, ['#0ea5e9', '#a855f7', '#14b8a6']),
      C('Battery', 'Battery pack', 'Hot-swappable smart battery with charge indicator.', { Capacity: '5000 mAh', 'Flight time': '≈ 34 min' }),
      C('Status_LED', 'Status LED', 'Shows flight mode and battery status.', { Colours: 'Green / amber / red' }),
      ...Object.keys(corners).map((k) => C(`Prop_${k}`, `Propeller ${k}`, 'Quick-release twin-blade propeller.', { Diameter: '200 mm' }, propPresets)),
      ...Object.keys(corners).map((k) => C(`Motor_${k}`, `Motor ${k}`, 'Brushless outrunner motor.', { Type: 'Brushless 2306', 'Max speed': '12 000 rpm' })),
      ...Object.keys(corners).map((k) => C(`Arm_${k}`, `Arm ${k}`, 'Folding carbon arm.', { Length: '170 mm' })),
      C('Landing_Gear_L', 'Landing gear (left)', 'Shock-absorbing skid.', {}),
      C('Landing_Gear_R', 'Landing gear (right)', 'Shock-absorbing skid.', {}),
      C('Gimbal', 'Camera gimbal', '3-axis stabilised gimbal.', { Axes: '3', 'Tilt range': '-90° to +30°' }),
      C('Camera_Lens', 'Camera lens', '4K camera with wide-angle lens.', { Resolution: '4K 60 fps', FOV: '84°' }),
    ],
    steps: [
      { title: 'Meet the drone', text: 'Drag to orbit, scroll to zoom and click any part to learn about it.', highlight: [], explode: 0, camera: [1, 0.6, 1.2] },
      { title: 'Power system', text: 'Four brushless motors spin the propellers. The smart battery slides out from the back.', highlight: ['Battery', 'Motor_FL', 'Motor_FR', 'Motor_BL', 'Motor_BR'], explode: 0.35, camera: [0.6, 1, -1] },
      { title: 'Camera', text: 'The gimbal keeps the 4K camera steady while flying.', highlight: ['Gimbal', 'Camera_Lens'], explode: 0, camera: [0.2, 0.1, 1] },
      { title: 'Everything apart', text: 'The exploded view shows how every part fits together.', highlight: [], explode: 1, camera: [1, 0.8, 1.1] },
    ],
  };

  return {
    scene: root,
    animations,
    config,
    meta: {
      _id: DEMO_ID,
      title: 'Sample: Camera Drone',
      description: 'A built-in sample model that shows every Workshop feature: part selection, colours, finishes, exploded view, animations, guided tour, AR and VR.',
      status: 'published',
      demo: true,
    },
  };
}
