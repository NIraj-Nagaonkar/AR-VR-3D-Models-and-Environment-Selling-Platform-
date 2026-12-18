/**
 * workshop/workshop.js
 * Page controller for the Workshop: model library, inspector panels, saving/sharing,
 * admin tools, and the AR / VR buttons. All 3D work is done by WorkshopViewer.
 */

import { requireLogin } from '../../shared/guard.js';
import { isAdmin, isLoggedIn, getToken } from '../../shared/auth.js';
import { api } from '../../shared/api.js';
import { showToast } from '../../shared/ui/toast.js';
import { WorkshopViewer, FINISHES, prettyName } from './viewer.js?v=4';
import { buildDemoModel, DEMO_ID } from './demoModel.js';
import { openARDialog, isMobile } from './ar.js?v=4';

requireLogin();

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const DEFAULT_SWATCHES = ['#f8fafc', '#94a3b8', '#111827', '#dc2626', '#f97316', '#facc15', '#16a34a', '#0ea5e9', '#4f46e5', '#db2777'];
const LOCAL_SAVES_KEY = 'ather_workshop_local_configs';

const admin = isAdmin();
let viewer;
let library = [];          // [{ _id, title, description, status, fileUrl, config, demo? }]
let current = null;        // entry currently open
let styleTarget = 'selected';
let stepIndex = 0;
let scrubbing = false;
let explodeDragging = false;

// ── Small DOM helper (text is always set with textContent — never HTML) ───────
function h(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => c != null && e.append(c.nodeType ? c : document.createTextNode(String(c))));
  return e;
}
const icon = (name) => h('i', { class: `fa-solid ${name}` });

function fmtLen(m) {
  if (!Number.isFinite(m)) return '–';
  if (m >= 1000) return `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km`;
  if (m >= 100) return `${Math.round(m)} m`;
  if (m >= 1) return `${m.toFixed(2)} m`;
  if (m >= 0.01) return `${(m * 100).toFixed(1)} cm`;
  return `${(m * 1000).toFixed(1)} mm`;
}
const fmtDims = ([x, y, z]) => `${fmtLen(x)} × ${fmtLen(y)} × ${fmtLen(z)}`;
function fmtBytes(b) {
  if (!b) return '–';
  return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
}

// ── URL state (share links) ───────────────────────────────────────────────────
function encodeState(s) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(s)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeState(str) {
  try {
    const b = str.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(b))));
  } catch { return null; }
}
function shareUrl({ ar = false } = {}) {
  const u = new URL('/Customer/Workspace.html', location.origin);
  u.searchParams.set('model', current._id);
  if (ar) u.searchParams.set('ar', '1');
  const st = viewer.getState();
  if (Object.keys(st.colors).length || Object.keys(st.finishes).length || st.hidden.length || st.explode) {
    u.hash = `cfg=${encodeState(st)}`;
  }
  return u.toString();
}

// ── Boot ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);

async function init() {
  if (!isLoggedIn()) return;

  const home = '/Customer/Customer.html';
  $('#wsBrandLink').href = home;
  const back = $('#wsBackNavLink');
  back.href = home;
  back.textContent = 'Home';
  $$('.admin-only').forEach((e) => { e.hidden = !admin; });

  viewer = new WorkshopViewer($('#wsViewport'), {
    onSelect: onSelect,
    onHover: onHover,
    onChange: onViewerChange,
  });
  window.__workshop = { viewer }; // handy for debugging in the browser console

  bindToolbar();
  bindTabs();
  bindParts();
  bindStyle();
  bindExplore();
  bindSaved();
  bindDialogs();
  bindXR();
  if (admin) bindAdmin();

  await loadLibrary();
  const params = new URLSearchParams(location.search);
  const wanted = params.get('model');
  const entry = library.find((m) => m._id === wanted) || library.find((m) => !m.demo) || library[0];
  const hashState = location.hash.startsWith('#cfg=') ? decodeState(location.hash.slice(5)) : null;
  await openModel(entry, { state: hashState, offerAR: params.get('ar') === '1' });
}

// ── Library ───────────────────────────────────────────────────────────────────
async function loadLibrary() {
  const demo = buildDemoModel().meta;
  let models = [];
  try {
    const res = await api.get('/workshop');
    models = res.models || [];
  } catch (err) {
    if (err.status !== 401) showToast(`Could not load Workshop models: ${err.message}`, 'warning');
  }
  library = [...models, demo];
  renderLibrary();
}

function renderLibrary() {
  const q = $('#wsLibSearch').value.trim().toLowerCase();
  const list = $('#wsLibList');
  list.replaceChildren();
  const items = library.filter((m) => !q || m.title.toLowerCase().includes(q) || (m.description || '').toLowerCase().includes(q));
  if (!items.length) {
    list.append(h('li', { class: 'ws-lib-empty', text: 'No models match your search.' }));
    return;
  }
  items.forEach((m) => {
    const thumb = h('div', { class: 'ws-lib-thumb' }, m.thumbnailUrl ? h('img', { src: m.thumbnailUrl, alt: '' }) : icon(m.demo ? 'fa-helicopter' : 'fa-cube'));
    const sub = h('div', { class: 'ws-lib-sub' });
    if (m.demo) sub.append(h('span', { class: 'ws-badge demo', text: 'Sample' }));
    else if (m.status !== 'published') sub.append(h('span', { class: 'ws-badge', text: 'Draft' }));
    if (!m.demo) sub.append(fmtBytes(m.fileSize));
    list.append(h('li', {
      class: `ws-lib-item${current && current._id === m._id ? ' active' : ''}`,
      tabindex: '0',
      onclick: () => openModel(m),
      onkeydown: (e) => { if (e.key === 'Enter') openModel(m); },
    }, thumb, h('div', { class: 'ws-lib-meta' }, h('div', { class: 'ws-lib-title', text: m.title }), sub)));
  });
}

async function openModel(entry, { state = null, offerAR = false } = {}) {
  if (!entry) return;
  current = entry;
  stepIndex = 0;
  renderLibrary();
  $('#wsModelTitle').textContent = entry.title;
  document.title = `${entry.title} · Aether3D Workshop`;

  const loading = $('#wsLoading');
  const bar = $('#wsProgressBar');
  $('#wsLoadingText').textContent = 'Loading model…';
  bar.style.width = '0%';
  loading.hidden = false;

  try {
    if (entry.demo) {
      const d = buildDemoModel();
      entry.config = d.config;
      viewer.setModel(d.scene, d.animations, d.config);
    } else {
      await viewer.loadUrl(entry.fileUrl, {
        headers: { Authorization: `Bearer ${getToken()}` },
        config: entry.config || {},
        onProgress: (f) => { bar.style.width = `${Math.round(f * 100)}%`; },
      });
    }
    loading.hidden = true;
  } catch (err) {
    console.error(err);
    $('#wsLoadingText').textContent = 'This model could not be loaded. It may be missing or not a valid .glb file.';
    bar.style.width = '0%';
    return;
  }

  // Big outdoor scenes (landscapes) get a sky behind them so white snow/mist is visible
  $('#wsStage').classList.toggle('ws-stage--sky', viewer.realMaxSize() > 50 || !!viewer.effect);
  if (state) viewer.setState(state);
  const url = new URL(location.href);
  url.searchParams.set('model', entry._id);
  url.searchParams.delete('ar');
  url.hash = '';
  history.replaceState(null, '', url);

  renderAll();
  loadSaved();
  if (offerAR && isMobile()) $('#wsArBanner').hidden = false;
}

function renderAll() {
  $('#wsIsolate').disabled = !viewer.selected;
  $('#wsHideSel').disabled = !viewer.selected;
  renderParts();
  renderStyle();
  renderExplore();
  renderInfo();
  renderDims();
  if (admin) renderAdminBox();
}

// ── Viewer callbacks ──────────────────────────────────────────────────────────
function onSelect(part) {
  renderParts();
  renderStyle();
  renderInfo();
  renderDims();
  $('#wsIsolate').disabled = !part;
  $('#wsHideSel').disabled = !part || part.comp?.hideable === false;
  if (part) {
    $('#wsPartList .ws-part.active')?.scrollIntoView({ block: 'nearest' });
    fadeHint();
  }
}

let lastPointer = { x: 0, y: 0 };
function onHover(part) {
  const tag = $('#wsHoverTag');
  if (!part) { tag.hidden = true; return; }
  tag.textContent = part.name;
  tag.style.left = `${lastPointer.x}px`;
  tag.style.top = `${lastPointer.y}px`;
  tag.hidden = false;
}

function onViewerChange(kind) {
  if (kind === 'explode' && !explodeDragging) $('#wsExplode').value = Math.round(viewer.explode * 100);
  if (kind === 'visibility' || kind === 'state') renderParts();
  if (kind === 'look' || kind === 'state') { renderParts(); renderStyle(); }
  if (kind === 'ar-start' || kind === 'ar-placing') $('#wsArHint').textContent = 'Move your phone slowly over the floor or a table, then tap the blue ring to place the model.';
  if (kind === 'ar-placed') $('#wsArHint').textContent = 'Walk around it. Tap a part to see its name, or press Move to place it again.';
  if (kind === 'xr-end') $('#wsArOverlay').hidden = true;
  if (kind === 'xr-start-walk') showToast('VR started — you are standing at the scene\'s VR_Start point. Thumbstick left/right turns you around.', 'info', 7000);
  if (kind === 'xr-start') showToast('VR started — trigger selects a part, grip toggles the exploded view, thumbstick rotates/scales.', 'info', 7000);
}

function fadeHint() {
  const hint = $('#wsHint');
  hint.style.opacity = '0';
}

// ── Toolbar ───────────────────────────────────────────────────────────────────
function bindToolbar() {
  $$('[data-view]').forEach((b) => b.addEventListener('click', () => viewer.view(b.dataset.view)));
  $('#wsAutoRotate').addEventListener('click', (e) => {
    viewer.setAutoRotate(!viewer.autoRotate);
    e.currentTarget.classList.toggle('on', viewer.autoRotate);
  });
  $('#wsShot').addEventListener('click', () => {
    const a = h('a', { href: viewer.screenshot(), download: `${(current?.title || 'model').replace(/[^\w-]+/g, '_')}.png` });
    a.click();
  });
  $('#wsFullscreen').addEventListener('click', () => {
    const stage = $('#wsStage');
    if (document.fullscreenElement) document.exitFullscreen();
    else stage.requestFullscreen?.().catch(() => showToast('Full screen is not available here.', 'warning'));
  });
  const vp = $('#wsViewport');
  vp.addEventListener('pointermove', (e) => {
    const r = $('#wsStage').getBoundingClientRect();
    lastPointer = { x: e.clientX - r.left, y: e.clientY - r.top };
    const tag = $('#wsHoverTag');
    if (!tag.hidden) { tag.style.left = `${lastPointer.x}px`; tag.style.top = `${lastPointer.y}px`; }
  });
  vp.addEventListener('pointerdown', fadeHint, { once: true });
}

function renderDims() {
  const p = viewer.selected;
  $('#wsDims').textContent = p ? `${p.name}: ${fmtDims(viewer.dimensions(p))}` : (viewer.model ? `Size: ${fmtDims(viewer.dimensions())}` : '');
}

// ── Tabs ──────────────────────────────────────────────────────────────────────
function bindTabs() {
  $$('.ws-tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
}
function showTab(name) {
  $$('.ws-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.ws-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === name));
}

// ── Parts panel ───────────────────────────────────────────────────────────────
function bindParts() {
  $('#wsPartSearch').addEventListener('input', renderParts);
  $('#wsShowAll').addEventListener('click', () => viewer.showAll());
  $('#wsIsolate').addEventListener('click', () => viewer.selected && viewer.isolate(viewer.selected));
  $('#wsHideSel').addEventListener('click', () => viewer.selected && viewer.setHidden(viewer.selected, true));
}

function partColor(p) {
  if (p.color) return p.color;
  const m = p.meshes[0]?.material;
  const mat = Array.isArray(m) ? m[0] : m;
  return mat?.userData?.orig?.color ? `#${mat.userData.orig.color.getHexString()}` : '#cbd5e1';
}

function renderParts() {
  const q = $('#wsPartSearch').value.trim().toLowerCase();
  const list = $('#wsPartList');
  list.replaceChildren();
  const parts = viewer.parts.filter((p) => !q || p.name.toLowerCase().includes(q));
  if (!parts.length) {
    list.append(h('li', { class: 'ws-muted', text: viewer.parts.length ? 'No parts match.' : 'This model has no selectable parts.' }));
    return;
  }
  parts.forEach((p) => {
    const locked = p.comp?.hideable === false;
    const eye = h('button', {
      type: 'button', class: 'ws-eye', title: p.hidden ? 'Show' : 'Hide', 'aria-label': p.hidden ? `Show ${p.name}` : `Hide ${p.name}`,
      disabled: locked && !p.hidden,
      onclick: (e) => { e.stopPropagation(); viewer.setHidden(p, !p.hidden); },
    }, icon(p.hidden ? 'fa-eye-slash' : 'fa-eye'));
    const dot = h('span', { class: 'ws-part-dot' });
    dot.style.background = partColor(p);
    list.append(h('li', {
      class: `ws-part${p === viewer.selected ? ' active' : ''}${p.hidden ? ' is-hidden' : ''}`,
      onclick: () => viewer.select(p === viewer.selected ? null : p),
      ondblclick: () => { viewer.select(p); viewer.focusPart(p); },
    }, dot, h('span', { class: 'ws-part-name', text: p.name, title: p.name }), eye));
  });
}

// ── Customize panel ───────────────────────────────────────────────────────────
function styleTargets() {
  if (styleTarget === 'all') return viewer.parts;
  return viewer.selected ? [viewer.selected] : [];
}

function bindStyle() {
  $$('#wsStyleTarget button').forEach((b) => b.addEventListener('click', () => {
    styleTarget = b.dataset.target;
    $$('#wsStyleTarget button').forEach((x) => x.classList.toggle('active', x === b));
    renderStyle();
  }));
  $('#wsColorPicker').addEventListener('input', (e) => {
    const t = styleTargets();
    if (t.length) viewer.setColor(t, e.target.value);
  });
  $('#wsResetStyle').addEventListener('click', () => viewer.resetLook(styleTargets()));
  $('#wsResetAll').addEventListener('click', () => {
    viewer.resetLook(viewer.parts);
    viewer.showAll();
    viewer.animateExplode(0);
  });
  const fin = $('#wsFinishes');
  Object.entries(FINISHES).forEach(([key, f]) => {
    fin.append(h('button', { type: 'button', 'data-finish': key, text: f.label, onclick: () => {
      const t = styleTargets();
      if (t.length) viewer.setFinish(t, key);
    } }));
  });
}

function commonValue(parts, key) {
  if (!parts.length) return null;
  const first = parts[0][key] || null;
  if (!first) return null;
  return parts.every((p) => (p[key] || null) === first) ? first : null;
}

function renderStyle() {
  const targets = styleTargets();
  const sel = viewer.selected;
  const none = !targets.length;
  $('#wsStyleHint').textContent = styleTarget === 'all'
    ? 'Changes apply to every part of the model.'
    : sel ? `Customising: ${sel.name}` : 'Click a part on the model (or in the Parts list) to customise it.';

  const cfg = current?.config || {};
  const presets = styleTarget === 'selected' && sel?.comp?.colorPresets?.length ? sel.comp.colorPresets : [];
  const swatches = [...new Set([...presets, ...(cfg.globalPresets || []), ...DEFAULT_SWATCHES].map((c) => c.toLowerCase()))].slice(0, 15);
  const activeColor = commonValue(targets, 'color')?.toLowerCase() || null;
  const box = $('#wsSwatches');
  box.replaceChildren();
  swatches.forEach((c) => {
    const b = h('button', {
      type: 'button', class: `ws-swatch${activeColor === c ? ' active' : ''}`, title: c, 'aria-label': `Colour ${c}`, disabled: none,
      onclick: () => viewer.setColor(styleTargets(), c),
    });
    b.style.background = c;
    box.append(b);
  });
  const picker = $('#wsColorPicker');
  picker.disabled = none;
  if (document.activeElement !== picker && targets.length) {
    const displayColor = activeColor || (targets.length === 1 ? partColor(targets[0]) : null);
    if (displayColor && /^#[0-9a-f]{6}$/i.test(displayColor)) picker.value = displayColor;
  }
  const activeFinish = commonValue(targets, 'finish');
  $$('#wsFinishes button').forEach((b) => { b.disabled = none; b.classList.toggle('active', b.dataset.finish === activeFinish); });
  $('#wsResetStyle').disabled = none;
  $('#wsResetAll').disabled = !viewer.parts.length;
}

// ── Explore panel (explode, animation, guided tour) ───────────────────────────
function bindExplore() {
  const ex = $('#wsExplode');
  ex.addEventListener('input', () => { explodeDragging = true; viewer.explodeTween = null; viewer.setExplode(ex.value / 100); });
  ex.addEventListener('change', () => { explodeDragging = false; });
  $('#wsAssemble').addEventListener('click', () => viewer.animateExplode(0));
  $('#wsExplodeAll').addEventListener('click', () => viewer.animateExplode(1));

  $('#wsClip').addEventListener('change', (e) => { viewer.play(Number(e.target.value)); syncPlay(); });
  $('#wsPlay').addEventListener('click', () => {
    if (viewer.isPlaying()) viewer.pause(); else viewer.play(Number($('#wsClip').value));
    syncPlay();
  });
  $('#wsSpeed').addEventListener('change', (e) => viewer.setSpeed(Number(e.target.value)));
  const scrub = $('#wsScrub');
  scrub.addEventListener('input', () => {
    scrubbing = true;
    if (!viewer.action) { viewer.play(Number($('#wsClip').value)); viewer.pause(); }
    viewer.seek(scrub.value / 1000);
    syncPlay();
  });
  scrub.addEventListener('change', () => { scrubbing = false; });
  const loop = () => {
    if (!scrubbing && viewer.action && !viewer.action.paused) scrub.value = Math.round(viewer.progress() * 1000);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  $('#wsFxOn').addEventListener('change', (e) => viewer.effect?.setEnabled(e.target.checked));
  $('#wsFxStrength').addEventListener('input', (e) => {
    const v = e.target.value / 100;
    viewer.effect?.setStrength(v);
    $('#wsFxStrengthVal').textContent = `${v.toFixed(1)}×`;
  });

  $('#wsStepPrev').addEventListener('click', () => goStep(stepIndex - 1));
  $('#wsStepNext').addEventListener('click', () => goStep(stepIndex + 1));
}

function syncPlay() {
  $('#wsPlay').replaceChildren(icon(viewer.isPlaying() ? 'fa-pause' : 'fa-play'));
}

function renderExplore() {
  $('#wsExplode').value = Math.round(viewer.explode * 100);
  $('#wsFxBlock').hidden = !viewer.effect;
  if (viewer.effect) {
    viewer.effect.setEnabled($('#wsFxOn').checked);
    viewer.effect.setStrength($('#wsFxStrength').value / 100);
  }
  const clips = viewer.clips;
  $('#wsAnimBlock').hidden = !clips.length;
  const sel = $('#wsClip');
  sel.replaceChildren(...clips.map((c, i) => h('option', { value: String(i), text: c.name || `Animation ${i + 1}` })));
  $('#wsScrub').value = 0;
  syncPlay();

  const steps = current?.config?.steps || [];
  $('#wsStepsBlock').hidden = !steps.length;
  if (steps.length) renderStep();
}

function renderStep() {
  const steps = current.config.steps;
  const s = steps[stepIndex];
  $('#wsStepCount').textContent = `Step ${stepIndex + 1} of ${steps.length}`;
  $('#wsStepTitle').textContent = s.title;
  $('#wsStepText').textContent = s.text || '';
  $('#wsStepPrev').disabled = stepIndex === 0;
  const next = $('#wsStepNext');
  next.disabled = stepIndex >= steps.length - 1;
}

function goStep(i) {
  const steps = current?.config?.steps || [];
  if (i < 0 || i >= steps.length) return;
  stepIndex = i;
  const s = steps[i];
  viewer.animateExplode(s.explode || 0, 700, { reframe: !Array.isArray(s.camera) });
  if (Array.isArray(s.camera)) viewer.view(s.camera);
  const first = (s.highlight || []).map((n) => viewer.parts.find((p) => p.node.name === n)).filter(Boolean);
  viewer.select(first[0] || null);
  renderStep();
}

// ── Info panel ────────────────────────────────────────────────────────────────
function kvTable(rows) {
  return h('table', { class: 'ws-kv' }, h('tbody', {}, rows.filter(Boolean).map(([k, v]) => h('tr', {}, h('th', { text: k }), h('td', { text: v })))));
}

function renderInfo() {
  const pi = $('#wsPartInfo');
  pi.replaceChildren();
  const p = viewer.selected;
  if (p) {
    const specs = p.comp?.specs ? Object.entries(p.comp.specs) : [];
    const card = h('div', { class: 'ws-info-card' },
      h('h3', { text: p.name }),
      p.comp?.description ? h('p', { text: p.comp.description }) : h('p', { class: 'ws-muted', text: 'No description for this part yet.' }),
      kvTable([...specs, ['Size (W × H × D)', fmtDims(viewer.dimensions(p))]]),
    );
    if (admin && !current.demo) {
      card.append(h('div', { class: 'ws-row-btns' }, h('button', {
        type: 'button', class: 'ws-chip', onclick: () => openPartEditor(p), disabled: !p.node.name,
        title: p.node.name ? '' : 'This mesh has no name in the GLB, so it cannot be configured',
      }, icon('fa-pen'), ' Edit part info')));
    }
    pi.append(card);
  }

  const mi = $('#wsModelInfo');
  mi.replaceChildren();
  if (!current || !viewer.model) return;
  const s = viewer.stats();
  mi.append(h('div', { class: 'ws-info-card' },
    h('h3', { text: current.title }),
    current.description ? h('p', { text: current.description }) : null,
    kvTable([
      ['Overall size', fmtDims(viewer.dimensions())],
      ['Parts', String(s.parts)],
      ['Triangles', s.triangles.toLocaleString()],
      ['Animations', s.clips ? String(s.clips) : 'None'],
      !current.demo && ['File size', fmtBytes(current.fileSize)],
    ]),
  ));
}

// ── Saved configurations ──────────────────────────────────────────────────────
function bindSaved() {
  $('#wsSaveForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#wsSaveName').value.trim();
    const note = $('#wsSaveNote').value.trim();
    if (!name || !current) return;
    const state = viewer.getState();
    try {
      if (current.demo) {
        const all = readLocalSaves();
        all.unshift({ _id: `local-${Date.now()}`, name, note, state, createdAt: new Date().toISOString(), local: true });
        localStorage.setItem(LOCAL_SAVES_KEY, JSON.stringify(all.slice(0, 25)));
        showToast('Saved on this device (sample model).', 'success');
      } else {
        await api.post(`/workshop/${current._id}/configs`, { name, note, state });
        showToast('Configuration saved — the Aether3D team can see it too.', 'success');
      }
      $('#wsSaveForm').reset();
      loadSaved();
    } catch (err) { showToast(err.message, 'error'); }
  });
  $('#wsCopyLink').addEventListener('click', async () => {
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); showToast('Link copied — it opens this model with your colours.', 'success'); }
    catch { window.prompt('Copy this link:', url); }
  });
  $('#wsSavedTitle').textContent = admin ? 'Saved configurations (all clients)' : 'My saved configurations';
}

function readLocalSaves() {
  try { return JSON.parse(localStorage.getItem(LOCAL_SAVES_KEY)) || []; } catch { return []; }
}

async function loadSaved() {
  const list = $('#wsSavedList');
  list.replaceChildren(h('li', { class: 'ws-muted', text: 'Loading…' }));
  let items = [];
  try {
    items = current.demo ? readLocalSaves() : (await api.get(`/workshop/${current._id}/configs`)).configs || [];
  } catch (err) {
    list.replaceChildren(h('li', { class: 'ws-muted', text: `Could not load saved configurations (${err.message}).` }));
    return;
  }
  list.replaceChildren();
  if (!items.length) {
    list.append(h('li', { class: 'ws-muted', text: 'Nothing saved yet. Customise the model, then save it here.' }));
    return;
  }
  items.forEach((c) => {
    const who = admin && c.userId && typeof c.userId === 'object' ? ` · ${c.userId.name || c.userId.email || ''}` : '';
    list.append(h('li', { class: 'ws-saved' },
      h('div', { class: 'ws-saved-top' }, h('strong', { text: c.name }), h('small', { text: `${new Date(c.createdAt).toLocaleDateString()}${who}` })),
      c.note ? h('p', { text: c.note }) : null,
      h('div', { class: 'ws-row-btns' },
        h('button', { type: 'button', class: 'ws-chip ws-chip-primary', onclick: () => { viewer.setState(c.state); showToast(`Applied “${c.name}”.`, 'info'); } }, icon('fa-wand-magic-sparkles'), ' Apply'),
        h('button', { type: 'button', class: 'ws-chip', onclick: () => deleteSaved(c) }, icon('fa-trash'), ' Delete'),
      ),
    ));
  });
}

async function deleteSaved(c) {
  if (!window.confirm(`Delete the saved configuration “${c.name}”?`)) return;
  try {
    if (c.local) localStorage.setItem(LOCAL_SAVES_KEY, JSON.stringify(readLocalSaves().filter((x) => x._id !== c._id)));
    else await api.delete(`/workshop/configs/${c._id}`);
    loadSaved();
  } catch (err) { showToast(err.message, 'error'); }
}

// ── AR / VR ───────────────────────────────────────────────────────────────────
let liveArSupported = false;

async function startLiveAR() {
  const overlay = $('#wsArOverlay');
  overlay.hidden = false;
  try {
    await viewer.enterAR(overlay);
  } catch (err) {
    overlay.hidden = true;
    showToast(`Could not start live AR: ${err.message}`, 'error');
  }
}

function bindXR() {
  WorkshopViewer.arSupported().then((ok) => { liveArSupported = ok; });
  const launchAR = () => {
    $('#wsArBanner').hidden = true;
    if (!viewer.model) return;
    openARDialog({
      dialog: $('#wsArDialog'),
      exportModel: () => viewer.exportGLB({ forAR: true }),
      liveAR: liveArSupported ? startLiveAR : null,
      title: current.title,
      scaleNote: viewer.arScale() < 1
        ? `The real model is ${fmtLen(viewer.realMaxSize())} across, so AR shows it as a 1.5 m table-top model.`
        : '',
      shareUrl: shareUrl({ ar: true }),
    });
  };
  $('#wsArBtn').addEventListener('click', launchAR);
  $('#wsArMove').addEventListener('click', () => viewer.arReplace());
  $('#wsArExit').addEventListener('click', () => viewer.exitXR());
  $('#wsArBannerBtn').addEventListener('click', launchAR);
  $('#wsArBanner').addEventListener('click', (e) => { if (e.target.id === 'wsArBanner') e.currentTarget.hidden = true; });

  const vr = $('#wsVrBtn');
  WorkshopViewer.vrSupported().then((ok) => {
    vr.disabled = !ok;
    vr.title = ok ? 'Open this model in your VR headset'
      : 'VR needs a WebXR headset browser (e.g. Meta Quest Browser) on an https:// page.';
  });
  vr.addEventListener('click', async () => {
    if (!viewer.model) return;
    try { await viewer.enterVR(); }
    catch (err) { showToast(`Could not start VR: ${err.message}`, 'error'); }
  });
}

// ── Dialogs ───────────────────────────────────────────────────────────────────
function bindDialogs() {
  $$('dialog').forEach((d) => {
    d.addEventListener('click', (e) => {
      if (e.target === d || e.target.closest('[data-close]')) d.close();
    });
  });
}

// ── Admin tools ───────────────────────────────────────────────────────────────
let uploadMode = 'file';

function bindAdmin() {
  const dlg = $('#wsUploadDialog');
  $('#wsUploadBtn').addEventListener('click', () => { $('#wsUploadForm').reset(); setUploadMode('file'); dlg.showModal(); });
  $$('#wsUploadMode button').forEach((b) => b.addEventListener('click', () => setUploadMode(b.dataset.mode)));
  $('#wsUpFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (f && !$('#wsUpTitle').value) $('#wsUpTitle').value = prettyName(f.name.replace(/\.glb$/i, ''));
  });
  $('#wsUploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#wsUpSubmit');
    const title = $('#wsUpTitle').value.trim();
    const description = $('#wsUpDesc').value.trim();
    const status = $('#wsUpPublish').checked ? 'published' : 'draft';
    btn.disabled = true;
    btn.textContent = 'Uploading…';
    try {
      let res;
      if (uploadMode === 'file') {
        const file = $('#wsUpFile').files[0];
        if (!file) throw new Error('Choose a .glb file first.');
        const fd = new FormData();
        fd.append('file', file);
        fd.append('title', title);
        fd.append('description', description);
        fd.append('status', status);
        res = await api.post('/workshop', fd);
      } else {
        const id = $('#wsUpArtifact').value;
        if (!id) throw new Error('Choose an agent model first.');
        res = await api.post(`/workshop/from-artifact/${id}`, { title, description, status });
      }
      dlg.close();
      showToast(res.message || 'Model added.', 'success');
      await loadLibrary();
      const added = library.find((m) => m._id === res.model._id);
      if (added) openModel(added);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Add model';
    }
  });

  $('#wsPartForm').addEventListener('submit', savePartInfo);
}

async function setUploadMode(mode) {
  uploadMode = mode;
  $$('#wsUploadMode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $$('#wsUploadForm [data-only]').forEach((el) => { el.hidden = el.dataset.only !== mode; });
  if (mode === 'agent') {
    const sel = $('#wsUpArtifact');
    sel.replaceChildren(h('option', { value: '', text: 'Loading…' }));
    try {
      const { artifacts = [] } = await api.get('/workshop/admin/artifacts');
      sel.replaceChildren(h('option', { value: '', text: artifacts.length ? 'Choose a model…' : 'No agent models found' }),
        ...artifacts.map((a) => h('option', { value: a._id, text: `${a.fileName} · ${new Date(a.createdAt).toLocaleString()}` })));
    } catch (err) {
      sel.replaceChildren(h('option', { value: '', text: `Could not load (${err.message})` }));
    }
  }
}

function renderAdminBox() {
  const box = $('#wsAdminBox');
  box.replaceChildren();
  if (!current || current.demo) {
    box.append(h('h4', { text: 'Admin' }), h('p', { class: 'ws-muted', text: 'This is the built-in sample. Add your own models with “Add model” at the top.' }));
    return;
  }
  const title = h('input', { type: 'text', value: current.title, maxlength: '120', class: 'ws-select' });
  const desc = h('textarea', { rows: '3', maxlength: '4000', class: 'ws-select' });
  desc.value = current.description || '';
  box.append(
    h('h4', { text: 'Admin' }),
    h('p', { class: 'ws-muted', text: current.status === 'published' ? 'Published — clients can see this model.' : 'Draft — only admins can see this model.' }),
    title, h('div', { style: 'height:6px' }), desc,
    h('div', { class: 'ws-row-btns' },
      h('button', { type: 'button', class: 'ws-chip ws-chip-primary', onclick: () => updateCurrent({ title: title.value, description: desc.value }) }, icon('fa-floppy-disk'), ' Save details'),
      h('button', { type: 'button', class: 'ws-chip', onclick: () => updateCurrent({ status: current.status === 'published' ? 'draft' : 'published' }) },
        icon(current.status === 'published' ? 'fa-eye-slash' : 'fa-globe'), current.status === 'published' ? ' Unpublish' : ' Publish'),
      h('button', { type: 'button', class: 'ws-chip', onclick: deleteCurrent }, icon('fa-trash'), ' Delete'),
    ),
  );
}

async function updateCurrent(patch) {
  try {
    const { model } = await api.put(`/workshop/${current._id}`, patch);
    Object.assign(current, model);
    $('#wsModelTitle').textContent = current.title;
    renderLibrary();
    renderInfo();
    renderAdminBox();
    showToast('Saved.', 'success');
  } catch (err) { showToast(err.message, 'error'); }
}

async function deleteCurrent() {
  if (!window.confirm(`Permanently delete “${current.title}” and its saved client configurations? This cannot be undone.`)) return;
  try {
    await api.delete(`/workshop/${current._id}`);
    showToast('Model deleted.', 'success');
    await loadLibrary();
    openModel(library.find((m) => !m.demo) || library[0]);
  } catch (err) { showToast(err.message, 'error'); }
}

let editingPart = null;
function openPartEditor(p) {
  editingPart = p;
  const c = p.comp || {};
  $('#wsPartNode').textContent = p.node.name;
  $('#wsPartName').value = c.displayName || p.name;
  $('#wsPartDesc').value = c.description || '';
  $('#wsPartSpecs').value = Object.entries(c.specs || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
  $('#wsPartColors').value = (c.colorPresets || []).join(', ');
  $('#wsPartHideable').checked = c.hideable !== false;
  $('#wsPartDialog').showModal();
}

async function savePartInfo(e) {
  e.preventDefault();
  const p = editingPart;
  if (!p) return;
  const specs = {};
  $('#wsPartSpecs').value.split('\n').forEach((line) => {
    const i = line.indexOf(':');
    if (i > 0) specs[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  });
  const colors = $('#wsPartColors').value.split(/[\s,]+/).map((s) => s.trim()).filter((s) => /^#[0-9a-f]{6}$/i.test(s));
  const comp = {
    ...(p.comp || {}),
    nodeName: p.node.name,
    displayName: $('#wsPartName').value.trim(),
    description: $('#wsPartDesc').value.trim(),
    specs,
    colorPresets: colors,
    hideable: $('#wsPartHideable').checked,
  };
  const cfg = JSON.parse(JSON.stringify(current.config || {}));
  cfg.components = (cfg.components || []).filter((c) => c.nodeName !== comp.nodeName);
  cfg.components.push(comp);
  try {
    const { model } = await api.put(`/workshop/${current._id}`, { config: cfg });
    current.config = model.config;
    p.comp = model.config.components.find((c) => c.nodeName === comp.nodeName) || comp;
    p.name = p.comp.displayName || prettyName(p.node.name);
    $('#wsPartDialog').close();
    renderAll();
    showToast('Part information saved.', 'success');
  } catch (err) { showToast(err.message, 'error'); }
}
