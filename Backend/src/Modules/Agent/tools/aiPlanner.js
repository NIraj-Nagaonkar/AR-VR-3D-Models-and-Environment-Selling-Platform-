/**
 * aiPlanner.js
 * Turns a natural-language prompt into a 3D build manifest using ANY AI provider.
 *
 * Providers (pick per run from the Workspace, or set AGENT_DEFAULT_PROVIDER):
 *   gemini     GEMINI_API_KEY      model: GEMINI_AGENT_MODEL     (default gemini-flash-latest)
 *   openai     OPENAI_API_KEY      model: OPENAI_MODEL           (default gpt-4o-mini)
 *              OPENAI_BASE_URL lets you point this at ANY OpenAI-compatible API:
 *              OpenRouter, Groq, DeepSeek, Together, LM Studio, vLLM ...
 *   anthropic  ANTHROPIC_API_KEY   model: ANTHROPIC_MODEL        (default claude-sonnet-5-5)
 *   ollama     (local, no key)     model: OLLAMA_MODEL           (default llama3.1), OLLAMA_URL
 *   offline    keyword templates, always available (also the automatic fallback)
 *
 * Manifest coordinate rules (shared with Unity ModelBuilder.cs and proceduralGlb.js):
 *   - Unity space: meters, +Y up, +Z forward. Model rests on the ground (y = 0).
 *   - transform.position / rotation are WORLD space. rotation = Euler degrees.
 *   - transform.scale = full size of the part in meters (box w/h/d, cylinder diameter/height/diameter).
 *   - parent links parts into a hierarchy so animations on a parent move its children.
 */

const TIMEOUT_MS = parseInt(process.env.AGENT_AI_TIMEOUT_MS, 10) || 60000;

const SHAPES = ['box', 'sphere', 'cylinder', 'capsule'];
const SHAPE_ALIASES = { cube: 'box', rect: 'box', cuboid: 'box', plane: 'box', ball: 'sphere', tube: 'cylinder', cone: 'cylinder', disc: 'cylinder', disk: 'cylinder', pill: 'capsule' };
const PRESETS = ['spin', 'bob', 'swing', 'slide'];

const SYSTEM_PROMPT = `You are the Aether3D procedural modelling engine. You design 3D models out of simple primitives that a Unity Editor script will build.
Return ONLY one JSON object (no markdown, no comments) with exactly this shape:
{
  "schemaVersion": 3,
  "assetName": "CamelCaseName",
  "parts": [
    {
      "id": "snake_case_unique_id",
      "parent": null,
      "shape": "box" | "sphere" | "cylinder" | "capsule",
      "transform": { "position": [x, y, z], "rotation": [x, y, z], "scale": [w, h, d] },
      "material": { "color": "#RRGGBB", "metallic": 0.0, "roughness": 0.5, "emission": "#RRGGBB or null" }
    }
  ],
  "animations": [
    { "preset": "spin" | "bob" | "swing" | "slide", "targets": ["part_id"], "axis": "x" | "y" | "z", "secondsPerTurn": 1.5, "amplitude": 0.15 }
  ]
}
Rules:
- Units are meters. +Y is up, +Z is forward. The model stands on the ground: the lowest point is y = 0.
- position and rotation are WORLD space. rotation is Euler degrees (Unity order). scale is the full size of the part.
- A cylinder/capsule's long axis is Y; rotate it [0,0,90] to lie along X (wheels) or [90,0,0] to lie along Z.
- "parent" is null or the id of another part. Children move with their parent when it animates (e.g. rotor blades parented to a rotor hub).
- Use 6 to 30 parts. Make proportions realistic and recognisable. Use distinct, believable colors per material.
- animations is optional: add one only when the object naturally moves (wheels spin, rotors spin, flags swing, hovering things bob).
- An animation "axis" is in the part's OWN local frame (after its rotation). A cylinder wheel rotated [0,0,90] spins around its own "y" axis. amplitude is meters for bob/slide and degrees for swing.`;

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

function providerCatalogue() {
  return [
    { id: 'gemini',    label: 'Google Gemini',      model: process.env.GEMINI_AGENT_MODEL || 'gemini-flash-latest', configured: !!process.env.GEMINI_API_KEY },
    { id: 'openai',    label: process.env.OPENAI_BASE_URL ? 'OpenAI-compatible' : 'OpenAI', model: process.env.OPENAI_MODEL || 'gpt-4o-mini', configured: !!process.env.OPENAI_API_KEY },
    { id: 'anthropic', label: 'Anthropic Claude',   model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', configured: !!process.env.ANTHROPIC_API_KEY },
    { id: 'ollama',    label: 'Ollama (local)',     model: process.env.OLLAMA_MODEL || 'llama3.1', configured: process.env.OLLAMA_ENABLED === 'true' || !!process.env.OLLAMA_URL },
    { id: 'offline',   label: 'Offline templates',  model: 'keyword-templates', configured: true }
  ];
}

function defaultProvider() {
  const wanted = process.env.AGENT_DEFAULT_PROVIDER;
  const list = providerCatalogue();
  if (wanted && list.find(p => p.id === wanted && p.configured)) return wanted;
  const firstReal = list.find(p => p.configured && p.id !== 'offline');
  return firstReal ? firstReal.id : 'offline';
}

async function postJson(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text);
}

async function callGemini(prompt, model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const data = await postJson(url, { 'x-goog-api-key': process.env.GEMINI_API_KEY }, {
    system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: 'user', parts: [{ text: `Design a 3D model for: ${prompt}` }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.6 }
  });
  return (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
}

async function callOpenAI(prompt, model) {
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const data = await postJson(`${base}/chat/completions`, { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, {
    model,
    temperature: 0.6,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `Design a 3D model for: ${prompt}` }
    ]
  });
  return data.choices?.[0]?.message?.content || '';
}

async function callAnthropic(prompt, model) {
  const data = await postJson('https://api.anthropic.com/v1/messages', {
    'x-api-key': process.env.ANTHROPIC_API_KEY,
    'anthropic-version': '2023-06-01'
  }, {
    model,
    max_tokens: 8000,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: `Design a 3D model for: ${prompt}\nRespond with the JSON object only.` }]
  });
  return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
}

async function callOllama(prompt, model) {
  const base = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const data = await postJson(`${base}/api/chat`, {}, {
    model,
    stream: false,
    format: 'json',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `Design a 3D model for: ${prompt}` }
    ]
  });
  return data.message?.content || '';
}

const CALLERS = { gemini: callGemini, openai: callOpenAI, anthropic: callAnthropic, ollama: callOllama };

/** Pull the first JSON object out of a model reply (handles ```json fences and chatter). */
function extractJson(text) {
  if (!text) throw new Error('AI returned an empty response');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('AI response did not contain a JSON object');
  return JSON.parse(body.slice(start, end + 1));
}

// ---------------------------------------------------------------------------
// Manifest validation — never trust AI output blindly
// ---------------------------------------------------------------------------

function num(v, def, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

function vec3(v, def, min, max) {
  if (!Array.isArray(v)) return def.slice();
  return [0, 1, 2].map(i => num(v[i], def[i], min, max));
}

function hexColor(v, def) {
  if (typeof v !== 'string') return def;
  let c = v.trim();
  if (!c.startsWith('#')) c = '#' + c;
  if (/^#[0-9a-fA-F]{3}$/.test(c)) c = '#' + c.slice(1).split('').map(x => x + x).join('');
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : def;
}

function cleanId(v, fallback) {
  const s = String(v || '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return s || fallback;
}

function normalizeManifest(raw, prompt) {
  if (!raw || typeof raw !== 'object') throw new Error('Manifest is not an object');
  const srcParts = Array.isArray(raw.parts) ? raw.parts : [];
  if (srcParts.length === 0) throw new Error('Manifest has no parts');

  const parts = [];
  const seen = new Set();
  for (const [i, p] of srcParts.slice(0, 60).entries()) {
    if (!p || typeof p !== 'object') continue;
    let id = cleanId(p.id || p.name, `part_${i}`);
    while (seen.has(id)) id = `${id}_${i}`;
    seen.add(id);

    let shape = String(p.shape || p.primitive || 'box').toLowerCase();
    shape = SHAPE_ALIASES[shape] || shape;
    if (!SHAPES.includes(shape)) shape = 'box';

    const t = p.transform || {};
    const m = p.material || {};
    const emission = m.emission ? hexColor(m.emission, null) : null;
    parts.push({
      id,
      parent: p.parent ? cleanId(p.parent, null) : null,
      shape,
      transform: {
        position: vec3(t.position, [0, 0, 0], -500, 500),
        rotation: vec3(t.rotation, [0, 0, 0], -360, 360),
        scale: vec3(t.scale, [1, 1, 1], 0.005, 500)
      },
      material: {
        color: hexColor(m.color, '#9ca3af'),
        metallic: num(m.metallic, 0.2, 0, 1),
        roughness: num(m.roughness, 0.6, 0, 1),
        emission
      }
    });
  }
  if (parts.length === 0) throw new Error('Manifest has no valid parts');

  // Fix parent links: unknown / self / cyclic parents become null.
  const byId = new Map(parts.map(p => [p.id, p]));
  for (const p of parts) {
    if (!p.parent || !byId.has(p.parent) || p.parent === p.id) { p.parent = null; continue; }
    const visited = new Set([p.id]);
    let cur = byId.get(p.parent);
    while (cur) {
      if (visited.has(cur.id)) { p.parent = null; break; }
      visited.add(cur.id);
      cur = cur.parent ? byId.get(cur.parent) : null;
    }
  }

  // Animations: keep only valid presets/targets, one animation per (target, preset type).
  const animations = [];
  const animKeys = new Set();
  for (const a of (Array.isArray(raw.animations) ? raw.animations : []).slice(0, 20)) {
    if (!a || !PRESETS.includes(a.preset)) continue;
    const targets = (Array.isArray(a.targets) ? a.targets : [a.target])
      .map(t => (t === 'root' ? 'root' : cleanId(t, null)))
      .filter(t => t === 'root' || byId.has(t))
      .filter(t => {
        const kind = (a.preset === 'spin' || a.preset === 'swing') ? 'rot' : 'pos';
        const key = `${t}:${kind}`;
        if (animKeys.has(key)) return false;
        animKeys.add(key);
        return true;
      });
    if (targets.length === 0) continue;
    animations.push({
      preset: a.preset,
      targets,
      axis: ['x', 'y', 'z'].includes(a.axis) ? a.axis : (a.preset === 'bob' ? 'y' : a.preset === 'swing' ? 'z' : a.preset === 'slide' ? 'x' : 'y'),
      secondsPerTurn: num(a.secondsPerTurn ?? a.speed, 2, 0.1, 30),
      amplitude: num(a.amplitude, a.preset === 'swing' ? 15 : a.preset === 'slide' ? 0.3 : 0.15, 0, a.preset === 'swing' ? 90 : 10),
      loop: true
    });
  }

  const assetName = String(raw.assetName || '')
    .replace(/[^A-Za-z0-9 _]+/g, ' ')
    .split(/[\s_]+/).filter(Boolean)
    .map(w => w[0].toUpperCase() + w.slice(1)).join('')
    .slice(0, 48) || 'GeneratedModel';

  return { schemaVersion: 3, assetName, prompt: String(prompt || '').slice(0, 500), parts, animations };
}

// ---------------------------------------------------------------------------
// Offline keyword templates (fallback when no AI is configured or it fails)
// ---------------------------------------------------------------------------

function P(id, parent, shape, position, scale, color, metallic = 0.3, roughness = 0.6, rotation = [0, 0, 0], emission = null) {
  return { id, parent, shape, transform: { position, rotation, scale }, material: { color, metallic, roughness, emission } };
}

function offlineManifest(promptText) {
  const p = (promptText || '').toLowerCase();
  const has = (...words) => words.some(w => p.includes(w));

  if (has('rover', 'car', 'vehicle', 'truck', 'jeep')) {
    const wheel = (id, x, z) => P(id, 'chassis', 'cylinder', [x, 0.35, z], [0.7, 0.3, 0.7], '#1f2937', 0.1, 0.9, [0, 0, 90]);
    return {
      assetName: 'ScoutRover',
      parts: [
        P('chassis', null, 'box', [0, 0.6, 0], [1.8, 0.4, 3.0], '#0284c7', 0.7, 0.3),
        P('cabin', 'chassis', 'box', [0, 1.05, -0.2], [1.5, 0.5, 1.6], '#0f172a', 0.8, 0.2),
        P('windshield', 'cabin', 'box', [0, 1.1, 0.62], [1.4, 0.4, 0.05], '#7dd3fc', 0.1, 0.05, [-15, 0, 0]),
        P('headlight_l', 'chassis', 'sphere', [-0.6, 0.65, 1.5], [0.2, 0.2, 0.1], '#fef9c3', 0, 0.2, [0, 0, 0], '#fde68a'),
        P('headlight_r', 'chassis', 'sphere', [0.6, 0.65, 1.5], [0.2, 0.2, 0.1], '#fef9c3', 0, 0.2, [0, 0, 0], '#fde68a'),
        wheel('wheel_fl', -1.0, 1.0), wheel('wheel_fr', 1.0, 1.0), wheel('wheel_rl', -1.0, -1.0), wheel('wheel_rr', 1.0, -1.0)
      ],
      animations: [{ preset: 'spin', targets: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'], axis: 'y', secondsPerTurn: 1.2 }]
    };
  }
  if (has('drone', 'quadcopter', 'uav', 'helicopter')) {
    const arms = [[-0.7, 0.7, 'fl'], [0.7, 0.7, 'fr'], [-0.7, -0.7, 'rl'], [0.7, -0.7, 'rr']];
    const parts = [P('body', null, 'box', [0, 0.5, 0], [0.6, 0.2, 0.6], '#111827', 0.8, 0.3)];
    for (const [x, z, n] of arms) {
      parts.push(P(`arm_${n}`, 'body', 'box', [x / 2, 0.5, z / 2], [0.08, 0.05, 1.0], '#374151', 0.6, 0.4, [0, x * z > 0 ? 45 : -45, 0]));
      parts.push(P(`motor_${n}`, 'body', 'cylinder', [x, 0.56, z], [0.14, 0.12, 0.14], '#0284c7', 0.8, 0.3));
      parts.push(P(`rotor_${n}`, `motor_${n}`, 'box', [x, 0.64, z], [0.6, 0.01, 0.06], '#e5e7eb', 0.2, 0.5));
    }
    parts.push(P('camera', 'body', 'sphere', [0, 0.36, 0.25], [0.16, 0.16, 0.16], '#0f172a', 0.4, 0.1));
    return {
      assetName: 'QuadDrone', parts,
      animations: [
        { preset: 'spin', targets: ['rotor_fl', 'rotor_fr', 'rotor_rl', 'rotor_rr'], axis: 'y', secondsPerTurn: 0.25 },
        { preset: 'bob', targets: ['body'], axis: 'y', secondsPerTurn: 2.5, amplitude: 0.08 }
      ]
    };
  }
  if (has('tree', 'plant', 'foliage', 'forest')) {
    return {
      assetName: 'LowPolyTree',
      parts: [
        P('trunk', null, 'cylinder', [0, 1.0, 0], [0.35, 2.0, 0.35], '#78350f', 0.0, 0.9),
        P('foliage_low', 'trunk', 'sphere', [0, 2.2, 0], [1.8, 1.4, 1.8], '#15803d', 0.0, 0.8),
        P('foliage_mid', 'trunk', 'sphere', [0.1, 2.9, 0], [1.4, 1.2, 1.4], '#16a34a', 0.0, 0.8),
        P('foliage_top', 'foliage_mid', 'sphere', [0, 3.5, 0.05], [0.9, 0.9, 0.9], '#22c55e', 0.0, 0.8)
      ],
      animations: [{ preset: 'swing', targets: ['foliage_mid'], axis: 'z', secondsPerTurn: 3, amplitude: 4 }]
    };
  }
  if (has('sword', 'blade', 'katana')) {
    return {
      assetName: 'EnergyBlade',
      parts: [
        P('hilt', null, 'cylinder', [0, 0.15, 0], [0.06, 0.3, 0.06], '#1f2937', 0.6, 0.5),
        P('pommel', 'hilt', 'sphere', [0, 0.0, 0], [0.09, 0.09, 0.09], '#ca8a04', 1.0, 0.25),
        P('guard', 'hilt', 'box', [0, 0.32, 0], [0.32, 0.04, 0.07], '#ca8a04', 1.0, 0.25),
        P('blade', 'guard', 'box', [0, 0.92, 0], [0.06, 1.15, 0.012], '#e0f2fe', 1.0, 0.1, [0, 0, 0], '#38bdf8')
      ],
      animations: []
    };
  }
  if (has('robot', 'mech', 'character', 'android')) {
    return {
      assetName: 'ScoutRobot',
      parts: [
        P('torso', null, 'box', [0, 1.25, 0], [0.8, 0.9, 0.5], '#0284c7', 0.7, 0.35),
        P('head', 'torso', 'box', [0, 1.95, 0], [0.5, 0.42, 0.45], '#e5e7eb', 0.5, 0.4),
        P('visor', 'head', 'box', [0, 1.98, 0.23], [0.38, 0.12, 0.02], '#0f172a', 0.2, 0.1, [0, 0, 0], '#22d3ee'),
        P('arm_l', 'torso', 'capsule', [-0.55, 1.2, 0], [0.18, 0.8, 0.18], '#374151', 0.6, 0.4),
        P('arm_r', 'torso', 'capsule', [0.55, 1.2, 0], [0.18, 0.8, 0.18], '#374151', 0.6, 0.4),
        P('leg_l', 'torso', 'capsule', [-0.2, 0.4, 0], [0.22, 0.8, 0.22], '#374151', 0.6, 0.4),
        P('leg_r', 'torso', 'capsule', [0.2, 0.4, 0], [0.22, 0.8, 0.22], '#374151', 0.6, 0.4)
      ],
      animations: [{ preset: 'swing', targets: ['head'], axis: 'y', secondsPerTurn: 4, amplitude: 25 }]
    };
  }
  if (has('house', 'building', 'hut', 'cabin')) {
    return {
      assetName: 'SmallHouse',
      parts: [
        P('walls', null, 'box', [0, 1.25, 0], [4, 2.5, 3], '#f5f5f4', 0, 0.8),
        P('roof', 'walls', 'box', [0, 2.9, 0], [4.4, 0.25, 3.4], '#b91c1c', 0, 0.7, [0, 0, 0]),
        P('door', 'walls', 'box', [0, 0.9, 1.51], [0.9, 1.8, 0.05], '#78350f', 0, 0.7),
        P('window_l', 'walls', 'box', [-1.2, 1.5, 1.51], [0.8, 0.7, 0.05], '#7dd3fc', 0.1, 0.05),
        P('window_r', 'walls', 'box', [1.2, 1.5, 1.51], [0.8, 0.7, 0.05], '#7dd3fc', 0.1, 0.05),
        P('chimney', 'roof', 'box', [1.2, 3.4, -0.6], [0.4, 0.9, 0.4], '#57534e', 0, 0.9)
      ],
      animations: []
    };
  }
  return {
    assetName: 'BeaconProp',
    parts: [
      P('base', null, 'cylinder', [0, 0.1, 0], [1.2, 0.2, 1.2], '#1f2937', 0.7, 0.4),
      P('column', 'base', 'cylinder', [0, 0.8, 0], [0.3, 1.2, 0.3], '#0284c7', 0.8, 0.3),
      P('beacon', 'column', 'sphere', [0, 1.6, 0], [0.4, 0.4, 0.4], '#bae6fd', 0.1, 0.1, [0, 0, 0], '#38bdf8')
    ],
    animations: [{ preset: 'bob', targets: ['beacon'], axis: 'y', secondsPerTurn: 2, amplitude: 0.1 }]
  };
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * @returns {Promise<{manifest, provider, model, fallbackReason}>}
 */
async function planManifest(prompt, { provider, model } = {}) {
  const chosen = provider || defaultProvider();
  const info = providerCatalogue().find(p => p.id === chosen);

  if (chosen !== 'offline') {
    if (!info) {
      return { manifest: normalizeManifest(offlineManifest(prompt), prompt), provider: 'offline', model: 'keyword-templates', fallbackReason: `Unknown AI provider "${chosen}"` };
    }
    if (!info.configured) {
      return { manifest: normalizeManifest(offlineManifest(prompt), prompt), provider: 'offline', model: 'keyword-templates', fallbackReason: `${info.label} is not configured on the server (missing API key in .env)` };
    }
    const useModel = (typeof model === 'string' && /^[\w.:\/-]{1,80}$/.test(model)) ? model : info.model;
    try {
      const text = await CALLERS[chosen](prompt, useModel);
      const manifest = normalizeManifest(extractJson(text), prompt);
      return { manifest, provider: chosen, model: useModel, fallbackReason: null };
    } catch (err) {
      console.warn(`[Aether3D planner] ${chosen}/${useModel} failed: ${err.message}`);
      return {
        manifest: normalizeManifest(offlineManifest(prompt), prompt),
        provider: 'offline',
        model: 'keyword-templates',
        fallbackReason: `${info.label} (${useModel}) failed: ${err.message.slice(0, 200)}`
      };
    }
  }

  return { manifest: normalizeManifest(offlineManifest(prompt), prompt), provider: 'offline', model: 'keyword-templates', fallbackReason: null };
}

module.exports = { planManifest, providerCatalogue, defaultProvider, normalizeManifest, offlineManifest, extractJson };
