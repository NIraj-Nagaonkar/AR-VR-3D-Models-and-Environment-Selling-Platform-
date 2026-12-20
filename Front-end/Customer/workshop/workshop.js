/**
 * workshop/workshop.js
 * Page controller for the Workshop: model library, inspector panels, saving/sharing,
 * admin tools, and the AR / VR buttons. All 3D work is done by WorkshopViewer.
 */

import { requireLogin } from '../../shared/guard.js';
import { isAdmin, isLoggedIn, getToken } from '../../shared/auth.js';
import { api } from '../../shared/api.js';
import { showToast } from '../../shared/ui/toast.js';
import { WorkshopViewer, FINISHES, prettyName } from './viewer.js?v=7';
import { openARDialog, isMobile } from './ar.js?v=8';
import { EFFECT_TYPES } from './effects.js?v=7';

requireLogin();

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const DEFAULT_SWATCHES = ['#f8fafc', '#94a3b8', '#111827', '#dc2626', '#f97316', '#facc15', '#16a34a', '#0ea5e9', '#4f46e5', '#db2777'];

const admin = isAdmin();
let viewer;
let library = [];          // current user's private models only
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
const ICON_LABELS = {
  'fa-eye-slash': 'Hide',
  'fa-eye': 'Show',
  'fa-pause': 'Pause',
  'fa-play': 'Play',
  'fa-sliders': 'Edit',
  'fa-arrow-up': '↑',
  'fa-arrow-down': '↓',
  'fa-pen': 'Edit',
  'fa-trash': 'Del',
};
const icon = (name) => h('span', { class: 'ws-txt-icon', text: ICON_LABELS[name] || '' });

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
  bindModelManager();
  bindSetup();

  $('#wsEmptyUploadBtn')?.addEventListener('click', openUploadDialog);

  await loadLibrary();
  const params = new URLSearchParams(location.search);
  const wanted = params.get('model');
  const entry = library.find((m) => m._id === wanted) || library[0] || null;
  const hashState = location.hash.startsWith('#cfg=') ? decodeState(location.hash.slice(5)) : null;
  if (entry) {
    await openModel(entry, { state: hashState, offerAR: params.get('ar') === '1' });
  } else {
    showEmptyState();
  }
}

function showEmptyState() {
  hideNeedle();
  viewer.clear();
  current = null;
  setup.draft = null;
  setup.dirty = false;
  setup.thumb = null;
  $('#wsModelTitle').textContent = 'Your Workshop';
  document.title = 'Workshop · Aether3D';
  $('#wsLoading').hidden = true;
  $('#wsEmptyState').hidden = false;
  $('#wsStage').classList.add('ws-stage--empty');
  $('#wsStage').style.background = '';
  $('#wsArBanner').hidden = true;
  const url = new URL(location.href);
  url.searchParams.delete('model');
  url.searchParams.delete('ar');
  url.hash = '';
  history.replaceState(null, '', url);
  renderLibrary();
  renderAll();
  loadSaved();
}

function hideEmptyState() {
  $('#wsEmptyState').hidden = true;
  $('#wsStage').classList.remove('ws-stage--empty');
}

// ── Library ───────────────────────────────────────────────────────────────────
async function loadLibrary() {
  let models = [];
  try {
    const res = await api.get('/workshop');
    models = res.models || [];
  } catch (err) {
    if (err.status !== 401) showToast(`Could not load your Workshop models: ${err.message}`, 'warning');
  }
  library = models;
  renderLibrary();
}

function renderLibrary() {
  const q = $('#wsLibSearch').value.trim().toLowerCase();
  const list = $('#wsLibList');
  list.replaceChildren();
  if (!library.length) {
    list.append(h('li', { class: 'ws-lib-empty', text: 'No models yet. Use “Add model” to upload your first 3D file.' }));
    return;
  }
  const items = library.filter((m) => !q || m.title.toLowerCase().includes(q) || (m.description || '').toLowerCase().includes(q));
  if (!items.length) {
    list.append(h('li', { class: 'ws-lib-empty', text: 'No models match your search.' }));
    return;
  }
  items.forEach((m) => {
    const thumb = h('div', { class: 'ws-lib-thumb' }, m.thumbnailUrl ? h('img', { src: m.thumbnailUrl, alt: '' }) : h('span', { class: 'ws-thumb-label', text: '3D' }));
    const sub = h('div', { class: 'ws-lib-sub' });
    if (isNeedle(m)) sub.append(h('span', { class: 'ws-badge needle', text: m.kind === 'needle-build' ? 'Needle app' : 'Needle' }));
    sub.append(fmtBytes(m.fileSize));
    list.append(h('li', {
      class: `ws-lib-item${current && current._id === m._id ? ' active' : ''}`,
      tabindex: '0',
      onclick: () => openModel(m),
      onkeydown: (e) => { if (e.key === 'Enter') openModel(m); },
    }, thumb, h('div', { class: 'ws-lib-meta' }, h('div', { class: 'ws-lib-title', text: m.title }), sub)));
  });
}

async function openModel(entry, { state = null, offerAR = false, keepDraft = false } = {}) {
  if (!entry) { showEmptyState(); return; }
  if (entry !== current && setup.dirty && !window.confirm('You have unsaved Setup changes for this model. Leave without saving?')) return;
  if (!keepDraft || entry !== current) { setup.draft = null; setup.dirty = false; setup.thumb = null; }
  hideEmptyState();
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

  // Needle Engine scenes play in their own player (frame); everything else in the Workshop viewer
  if (isNeedle(entry)) {
    try {
      await showNeedle(entry);
      loading.hidden = true;
    } catch (err) {
      $('#wsLoadingText').textContent = `This scene could not be opened: ${err.message}`;
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('model', entry._id);
    url.searchParams.delete('ar');
    url.hash = '';
    history.replaceState(null, '', url);
    renderAll();
    loadSaved();
    return;
  }
  hideNeedle();

  try {
    await viewer.loadUrl(entry.fileUrl, {
      headers: { Authorization: `Bearer ${getToken()}` },
      config: cfgOf(entry),
      onProgress: (f) => { bar.style.width = `${Math.round(f * 100)}%`; },
    });
    loading.hidden = true;
  } catch (err) {
    console.error(err);
    $('#wsLoadingText').textContent = 'This model could not be loaded. It may be missing or not a valid .glb file.';
    bar.style.width = '0%';
    return;
  }

  const cfg = cfgOf(entry);
  applyBackground(cfg.scene);
  // A shared link's look wins; otherwise your saved default look for this model
  if (state) viewer.setState(state);
  else if (cfg.defaultState) viewer.setState(cfg.defaultState);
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
  renderManageBox();
  renderSetup();
}

/** The model's config with any unsaved Setup changes on top. */
function cfgOf(entry = current) {
  const base = entry?.config || {};
  return entry === current && setup.draft ? { ...base, ...setup.draft } : base;
}

/** Background behind the model: automatic (sky for big outdoor scenes), studio, sky, dark or a colour. */
function applyBackground(sc = {}) {
  const st = $('#wsStage');
  const bg = sc?.background || 'auto';
  const outdoor = viewer.realMaxSize() > 50 || viewer.effects?.items.some((e) => e.def.type === 'windSnow');
  st.classList.toggle('ws-stage--sky', bg === 'sky' || (bg === 'auto' && outdoor));
  st.classList.toggle('ws-stage--dark', bg === 'dark');
  st.style.background = bg === 'custom' && sc.color ? sc.color : '';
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
    }, h('span', { text: p.hidden ? 'Show' : 'Hide' }));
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
    // Back to how the model is meant to look (the admin's default look, or the original file)
    const def = cfgOf().defaultState;
    viewer.setState(def || {});
    if (!def) viewer.animateExplode(0);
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

  $('#wsFxStrength').addEventListener('input', (e) => {
    const v = e.target.value / 100;
    viewer.effects?.setStrength(v);
    $('#wsFxStrengthVal').textContent = `${v.toFixed(1)}×`;
  });
  bindEffectsEditor();

  $('#wsStepPrev').addEventListener('click', () => goStep(stepIndex - 1));
  $('#wsStepNext').addEventListener('click', () => goStep(stepIndex + 1));
}

function syncPlay() {
  $('#wsPlay').textContent = viewer.isPlaying() ? 'Pause' : 'Play';
}

function renderExplore() {
  $('#wsExplode').value = Math.round(viewer.explode * 100);
  fxEditing = -1;
  fxDirty = false;
  viewer.effects?.setStrength($('#wsFxStrength').value / 100);
  renderEffects();
  const clips = viewer.clips;
  $('#wsAnimBlock').hidden = !clips.length;
  const sel = $('#wsClip');
  sel.replaceChildren(...clips.map((c, i) => h('option', { value: String(i), text: c.name || `Animation ${i + 1}` })));
  $('#wsScrub').value = 0;
  syncPlay();

  const steps = cfgOf().steps || [];
  $('#wsStepsBlock').hidden = !steps.length;
  if (steps.length) renderStep();
}

function renderStep() {
  const steps = cfgOf().steps || [];
  const s = steps[stepIndex];
  $('#wsStepCount').textContent = `Step ${stepIndex + 1} of ${steps.length}`;
  $('#wsStepTitle').textContent = s.title;
  $('#wsStepText').textContent = s.text || '';
  $('#wsStepPrev').disabled = stepIndex === 0;
  const next = $('#wsStepNext');
  next.disabled = stepIndex >= steps.length - 1;
}

function goStep(i) {
  const steps = cfgOf().steps || [];
  if (i < 0 || i >= steps.length) return;
  stepIndex = i;
  const s = steps[i];
  viewer.animateExplode(s.explode || 0, 700, { reframe: !Array.isArray(s.camera) });
  if (Array.isArray(s.camera)) viewer.view(s.camera);
  const first = (s.highlight || []).map((n) => viewer.parts.find((p) => p.node.name === n)).filter(Boolean);
  viewer.select(first[0] || null);
  renderStep();
}

// ── Live effects (particles rebuilt in the browser) ───────────────────────────
let fxEditing = -1;
let fxDirty = false;

function fxTargetLabel(name) {
  if (!name || name === 'scene') return 'Whole scene';
  const part = viewer.parts.find((p) => p.node.name === name);
  return part ? part.name : prettyName(name);
}

function renderEffects() {
  const fx = viewer.effects;
  const items = fx ? fx.items : [];
  $('#wsFxBlock').hidden = !current || isNeedle(current);
  $('#wsFxOwner').hidden = !current || isNeedle(current);
  $('#wsFxSave').disabled = !fxDirty || !current;
  const list = $('#wsFxList');
  list.replaceChildren();
  if (!items.length) {
    list.append(h('li', { class: 'ws-muted', text: 'No effects yet. Add fire, smoke, rain, snow and more.' }));
  }
  items.forEach((e, i) => {
    const d = e.def;
    const sw = h('span', { class: 'ws-fx-swatch' });
    sw.style.background = d.color || EFFECT_TYPES[d.type]?.color || '#fff';
    const box = h('input', { type: 'checkbox', 'aria-label': `Show ${EFFECT_TYPES[d.type]?.label || d.type}` });
    box.checked = d.enabled !== false;
    box.addEventListener('change', () => { e.setEnabled(box.checked); markFxDirty(); });
    const li = h('li', { class: `ws-fx-item${i === fxEditing ? ' editing' : ''}` },
      box, sw,
      h('span', { class: 'ws-fx-name' }, EFFECT_TYPES[d.type]?.label || d.type,
        h('small', { text: `${fxTargetLabel(d.attachTo)}${d.auto ? ' · from model markers' : ''}` })),
      h('button', { type: 'button', class: 'ws-eye', title: 'Edit', 'aria-label': 'Edit effect', onclick: () => editEffect(i) }, icon('fa-sliders')));
    list.append(li);
  });
  const form = $('#wsFxForm');
  form.hidden = !(fxEditing >= 0 && items[fxEditing]);
  if (!form.hidden) fillFxForm(items[fxEditing].def);
}

function markFxDirty() {
  fxDirty = true;
  $('#wsFxSave').disabled = !current;
}

function fillFxForm(d) {
  const type = $('#wsFxType');
  if (!type.options.length) {
    Object.entries(EFFECT_TYPES).forEach(([k, t]) => type.append(h('option', { value: k, text: t.label })));
  }
  type.value = d.type;
  const attach = $('#wsFxAttach');
  const { markers, parts } = viewer.effects.attachTargets();
  attach.replaceChildren(h('option', { value: 'scene', text: 'Whole scene' }));
  if (markers.length) attach.append(h('optgroup', { label: 'Marker points' }, markers.map((n) => h('option', { value: n, text: prettyName(n) }))));
  if (parts.length) attach.append(h('optgroup', { label: 'Parts' }, parts.map((n) => h('option', { value: n, text: fxTargetLabel(n) }))));
  attach.value = d.attachTo || 'scene';
  attach.disabled = d.type === 'windSnow';
  $('#wsFxColor').value = d.color || EFFECT_TYPES[d.type]?.color || '#ffffff';
  $('#wsFxSize').value = Math.round((d.size ?? 1) * 100);
  $('#wsFxAmount').value = Math.round((d.amount ?? 1) * 100);
  $('#wsFxSpeed').value = Math.round((d.speed ?? 1) * 100);
}

function editEffect(i) {
  fxEditing = fxEditing === i ? -1 : i;
  renderEffects();
}

function bindEffectsEditor() {
  $('#wsFxAddBtn').addEventListener('click', () => {
    if (!viewer.effects) return;
    // Sensible default: something at the selected part, otherwise falling snow over the scene
    const sel = viewer.selected;
    const def = sel ? { type: 'smoke', attachTo: sel.node.name } : { type: 'snow', attachTo: 'scene' };
    viewer.effects.add(def);
    fxEditing = viewer.effects.items.length - 1;
    markFxDirty();
    renderEffects();
  });
  const applyForm = (rebuildTypeDefaults = false) => {
    if (fxEditing < 0) return;
    const type = $('#wsFxType').value;
    const patch = {
      type,
      attachTo: type === 'windSnow' ? 'scene' : $('#wsFxAttach').value,
      color: rebuildTypeDefaults ? EFFECT_TYPES[type].color : $('#wsFxColor').value,
      size: $('#wsFxSize').value / 100,
      amount: $('#wsFxAmount').value / 100,
      speed: $('#wsFxSpeed').value / 100,
    };
    viewer.effects.update(fxEditing, patch);
    markFxDirty();
    renderEffects();
  };
  $('#wsFxType').addEventListener('change', () => applyForm(true));
  ['#wsFxAttach', '#wsFxColor'].forEach((id) => $(id).addEventListener('input', () => applyForm()));
  ['#wsFxSize', '#wsFxAmount', '#wsFxSpeed'].forEach((id) => $(id).addEventListener('change', () => applyForm()));
  $('#wsFxDone').addEventListener('click', () => { fxEditing = -1; renderEffects(); });
  $('#wsFxDelete').addEventListener('click', () => {
    if (fxEditing < 0) return;
    viewer.effects.remove(fxEditing);
    fxEditing = -1;
    markFxDirty();
    renderEffects();
  });
  $('#wsFxSave').addEventListener('click', async () => {
    if (!current) return;
    const cfg = JSON.parse(JSON.stringify(current.config || {}));
    cfg.effects = viewer.effects.toConfig();
    try {
      const { model } = await api.put(`/workshop/${current._id}`, { config: cfg });
      current.config = model.config;
      fxDirty = false;
      viewer.effects.items.forEach((e) => { e.def.auto = false; });
      renderEffects();
      showToast('Effects saved to your account.', 'success');
    } catch (err) { showToast(err.message, 'error'); }
  });
}

// ── Info panel ────────────────────────────────────────────────────────────────
function kvTable(rows) {
  return h('table', { class: 'ws-kv' }, h('tbody', {}, rows.filter(Boolean).map(([k, v]) => h('tr', {}, h('th', { text: k }), h('td', { text: v })))));
}

function renderInfo() {
  const pi = $('#wsPartInfo');
  pi.replaceChildren();
  if (isNeedle(current)) {
    $('#wsModelInfo').replaceChildren(h('div', { class: 'ws-info-card' },
      h('h3', { text: current.title }),
      current.description ? h('p', { text: current.description }) : null,
      kvTable([
        ['Type', current.kind === 'needle-build' ? 'Needle Engine web app (scripts included)' : 'Needle Engine scene'],
        ['Size', fmtBytes(current.fileSize)],
        current.kind === 'needle-build' && ['Files', String(current.build?.files || '–')],
      ]),
      h('p', { class: 'ws-muted', text: 'Use the AR / VR buttons inside the scene. On a computer, the scene may offer a QR code to continue on your phone.' }),
    ));
    return;
  }
  const p = viewer.selected;
  if (p) {
    const specs = p.comp?.specs ? Object.entries(p.comp.specs) : [];
    const card = h('div', { class: 'ws-info-card' },
      h('h3', { text: p.name }),
      p.comp?.description ? h('p', { text: p.comp.description }) : h('p', { class: 'ws-muted', text: 'No description for this part yet.' }),
      kvTable([...specs, ['Size (W × H × D)', fmtDims(viewer.dimensions(p))]]),
    );
    if (current) {
      card.append(h('div', { class: 'ws-row-btns' }, h('button', {
        type: 'button', class: 'ws-chip', onclick: () => openPartEditor(p), disabled: !p.node.name,
        title: p.node.name ? '' : 'This mesh has no name in the GLB, so it cannot be configured',
      }, 'Edit part info')));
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
      ['File size', fmtBytes(current.fileSize)],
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
      await api.post(`/workshop/${current._id}/configs`, { name, note, state });
      showToast('Configuration saved to your account.', 'success');
      $('#wsSaveForm').reset();
      loadSaved();
    } catch (err) { showToast(err.message, 'error'); }
  });
  $('#wsCopyLink').addEventListener('click', async () => {
    if (!current) return;
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); showToast('Link copied — opens this model when signed into your account.', 'success'); }
    catch { window.prompt('Copy this link:', url); }
  });
  $('#wsSavedTitle').textContent = 'My saved configurations';
}

async function loadSaved() {
  const list = $('#wsSavedList');
  const saveBtn = $('#wsSaveForm button[type="submit"]');
  const copyBtn = $('#wsCopyLink');
  if (!current) {
    if (saveBtn) saveBtn.disabled = true;
    if (copyBtn) copyBtn.disabled = true;
    list.replaceChildren(h('li', { class: 'ws-muted', text: 'Add a model first to save configurations.' }));
    return;
  }
  if (saveBtn) saveBtn.disabled = false;
  if (copyBtn) copyBtn.disabled = false;
  list.replaceChildren(h('li', { class: 'ws-muted', text: 'Loading…' }));
  let items = [];
  try {
    items = (await api.get(`/workshop/${current._id}/configs`)).configs || [];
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
    list.append(h('li', { class: 'ws-saved' },
      h('div', { class: 'ws-saved-top' }, h('strong', { text: c.name }), h('small', { text: new Date(c.createdAt).toLocaleDateString() })),
      c.note ? h('p', { text: c.note }) : null,
      h('div', { class: 'ws-row-btns' },
        h('button', { type: 'button', class: 'ws-chip ws-chip-primary', onclick: () => { viewer.setState(c.state); showToast(`Applied “${c.name}”.`, 'info'); } }, 'Apply'),
        h('button', { type: 'button', class: 'ws-chip', onclick: () => deleteSaved(c) }, 'Delete'),
      ),
    ));
  });
}

async function deleteSaved(c) {
  if (!window.confirm(`Delete the saved configuration “${c.name}”?`)) return;
  try {
    await api.delete(`/workshop/configs/${c._id}`);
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

// ── Model management (private per account) ───────────────────────────────────
let uploadMode = 'file';

function openUploadDialog() {
  const dlg = $('#wsUploadDialog');
  $('#wsUploadForm').reset();
  setUploadMode('file');
  dlg.showModal();
}

function bindModelManager() {
  const dlg = $('#wsUploadDialog');
  $('#wsUploadBtn').addEventListener('click', openUploadDialog);
  $$('#wsUploadMode button').forEach((b) => b.addEventListener('click', () => setUploadMode(b.dataset.mode)));
  $('#wsUpFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (f && !$('#wsUpTitle').value) $('#wsUpTitle').value = prettyName(f.name.replace(/\.(glb|fbx|unitypackage|zip)$/i, '').replace(/\s*\(\d+\)$/, ''));
  });
  $('#wsUploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#wsUpSubmit');
    const title = $('#wsUpTitle').value.trim();
    const description = $('#wsUpDesc').value.trim();
    btn.disabled = true;
    btn.textContent = uploadMode === 'file' && /\.(fbx|unitypackage)$/i.test($('#wsUpFile').files[0]?.name || '') ? 'Converting… (up to a minute)' : 'Uploading…';
    try {
      let res;
      if (uploadMode === 'file' || !admin) {
        const file = $('#wsUpFile').files[0];
        if (!file) throw new Error('Choose a .glb, .fbx, .unitypackage or .zip file first.');
        const fd = new FormData();
        fd.append('file', file);
        fd.append('title', title);
        fd.append('description', description);
        res = await api.post('/workshop', fd);
      } else {
        const id = $('#wsUpArtifact').value;
        if (!id) throw new Error('Choose an agent model first.');
        res = await api.post(`/workshop/from-artifact/${id}`, { title, description });
      }
      dlg.close();
      showToast(res.message || 'Model added to your Workshop.', 'success');
      (res.notes || []).forEach((n, i) => setTimeout(() => showToast(n, 'info', 9000), 600 * (i + 1)));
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
  uploadMode = admin ? mode : 'file';
  $$('#wsUploadMode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === uploadMode));
  $$('#wsUploadForm [data-only]').forEach((el) => { el.hidden = el.dataset.only !== uploadMode; });
  if (uploadMode === 'agent' && admin) {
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

function renderManageBox() {
  const box = $('#wsAdminBox');
  box.replaceChildren();
  if (!current) return;
  const title = h('input', { type: 'text', value: current.title, maxlength: '120', class: 'ws-select' });
  const desc = h('textarea', { rows: '3', maxlength: '4000', class: 'ws-select' });
  desc.value = current.description || '';
  box.append(
    h('h4', { text: 'Manage model' }),
    h('p', { class: 'ws-muted', text: 'Private to your account — only you can view or edit this model.' }),
    title, h('div', { style: 'height:6px' }), desc,
    h('div', { class: 'ws-row-btns' },
      h('button', { type: 'button', class: 'ws-chip ws-chip-primary', onclick: () => updateCurrent({ title: title.value, description: desc.value }) }, 'Save details'),
      h('button', { type: 'button', class: 'ws-chip', onclick: deleteCurrent }, 'Delete'),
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
    renderManageBox();
    showToast('Saved.', 'success');
  } catch (err) { showToast(err.message, 'error'); }
}

async function deleteCurrent() {
  if (!window.confirm(`Permanently delete “${current.title}” and its saved configurations? This cannot be undone.`)) return;
  try {
    await api.delete(`/workshop/${current._id}`);
    showToast('Model deleted.', 'success');
    await loadLibrary();
    if (library.length) openModel(library[0]);
    else showEmptyState();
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


// ── Setup tab: adjust your model and save it privately to your account ────────
const setup = { draft: null, dirty: false, thumb: null, tourEdit: -1 };
const SETUP_KEYS = ['units', 'transform', 'scene', 'camera', 'defaultState', 'steps'];

function draft() {
  if (!setup.draft) {
    const c = JSON.parse(JSON.stringify(current?.config || {}));
    setup.draft = {};
    SETUP_KEYS.forEach((k) => { if (c[k] !== undefined) setup.draft[k] = c[k]; });
  }
  return setup.draft;
}

function setupChanged({ reload = false } = {}) {
  if (!current) return;
  setup.dirty = true;
  if (reload) reloadCurrent(); else renderSetup();
}

async function reloadCurrent() {
  if (!current) return;
  const state = viewer.getState();
  await openModel(current, { state, keepDraft: true });
}

function renderSetup() {
  if (!current) {
    $('#wsSetupStatus').textContent = 'No model selected';
    $('#wsSetupStatus').classList.remove('dirty');
    $('#wsSetupSave').disabled = true;
    $('#wsSetupEmptyNote').hidden = false;
    $('#wsSetReplace').disabled = true;
    $('#wsSetReplaceBtn').disabled = true;
    return;
  }
  $('#wsSetupEmptyNote').hidden = true;
  if (!viewer.model && !isNeedle(current)) return;
  if (isNeedle(current)) {
    // Needle scenes are set up in Unity; here only the file can be replaced
    $('#wsSetupStatus').textContent = 'Set up in Unity (Needle Engine)';
    $('#wsSetupStatus').classList.remove('dirty');
    $('#wsSetupSave').disabled = true;
    $('#wsSetReplace').disabled = false;
    $('#wsSetReplaceBtn').disabled = !$('#wsSetReplace').files.length;
    return;
  }
  const cfg = cfgOf();
  const status = $('#wsSetupStatus');
  status.textContent = setup.dirty ? 'Unsaved changes' : 'All changes saved';
  status.classList.toggle('dirty', setup.dirty);
  $('#wsSetupSave').disabled = !setup.dirty;
  $('#wsSetReplaceBtn').disabled = !$('#wsSetReplace').files.length;
  $('#wsSetReplace').disabled = false;

  $('#wsSetUnits').value = cfg.units || 'm';
  if (document.activeElement !== $('#wsSetScale')) $('#wsSetScale').value = cfg.transform?.scale ?? 1;
  const rot = cfg.transform?.rotation || [0, 0, 0];
  $('#wsSetSizeNote').textContent = `Real size: ${fmtDims(viewer.dimensions())}` +
    (rot.some(Boolean) ? ` · rotated ${rot.map((r, i) => (r ? `${'XYZ'[i]} ${r}°` : '')).filter(Boolean).join(', ')}` : '');

  const sc = cfg.scene || {};
  $('#wsSetBg').value = sc.background || 'auto';
  $('#wsSetBgColorRow').hidden = (sc.background || 'auto') !== 'custom';
  if (sc.color) $('#wsSetBgColor').value = sc.color;
  $('#wsSetExposure').value = Math.round((sc.exposure ?? 1) * 100);
  $('#wsSetGround').checked = sc.ground !== false;

  const notes = [];
  notes.push(Array.isArray(cfg.camera?.dir) ? 'Start view: saved.' : 'Start view: automatic.');
  const d = cfg.defaultState;
  const nLook = d ? Object.keys(d.colors || {}).length + Object.keys(d.finishes || {}).length : 0;
  notes.push(d ? `Default look: ${nLook} colour/finish change(s), ${(d.hidden || []).length} hidden part(s).` : 'Default look: original colours.');
  if (setup.thumb) notes.push('New thumbnail ready.');
  $('#wsSetViewNote').textContent = notes.join(' ');

  // Guided tour
  const steps = cfg.steps || [];
  const list = $('#wsTourList');
  list.replaceChildren();
  if (!steps.length) list.append(h('li', { class: 'ws-muted', text: 'No steps yet.' }));
  steps.forEach((st, i) => {
    const btn = (ic, title, fn, dis) => h('button', { type: 'button', class: 'ws-eye', title, 'aria-label': title, onclick: fn, disabled: dis }, icon(ic));
    list.append(h('li', {}, h('div', { class: 'ws-tour-item' },
      h('span', { text: st.title, title: st.text || '' }),
      btn('fa-play', 'Preview', () => { showTab('explore'); goStep(i); }),
      btn('fa-arrow-up', 'Move up', () => moveStep(i, -1), i === 0),
      btn('fa-arrow-down', 'Move down', () => moveStep(i, 1), i === steps.length - 1),
      btn('fa-pen', 'Edit', () => openTourForm(i)),
      btn('fa-trash', 'Delete', () => { draft().steps = steps.filter((_, j) => j !== i); setupChanged(); renderExplore(); }),
    )));
  });
}

function moveStep(i, dir) {
  const steps = [...(cfgOf().steps || [])];
  const [s] = steps.splice(i, 1);
  steps.splice(i + dir, 0, s);
  draft().steps = steps;
  setupChanged();
  renderExplore();
}

function openTourForm(i = -1) {
  setup.tourEdit = i;
  const st = i >= 0 ? cfgOf().steps[i] : null;
  $('#wsTourTitle').value = st?.title || '';
  $('#wsTourText').value = st?.text || '';
  $('#wsTourSubmitLabel').textContent = i >= 0 ? 'Update step (and its view)' : 'Add step';
  $('#wsTourForm').hidden = false;
  $('#wsTourAdd').hidden = true;
  $('#wsTourTitle').focus();
}

function closeTourForm() {
  $('#wsTourForm').hidden = true;
  $('#wsTourAdd').hidden = false;
  setup.tourEdit = -1;
}

function bindSetup() {
  $('#wsSetUnits').addEventListener('change', (e) => {
    if (e.target.value === (cfgOf().units || 'm')) return;
    draft().units = e.target.value;
    setupChanged({ reload: true });
  });
  $('#wsSetScale').addEventListener('change', (e) => {
    const v = Number(e.target.value);
    if (!(v > 0) || v === (cfgOf().transform?.scale ?? 1)) return; // ignore repeats (e.g. on blur)
    draft().transform = { ...(draft().transform || {}), scale: v };
    setupChanged({ reload: true });
  });
  $$('[data-rot]').forEach((b) => b.addEventListener('click', () => {
    const t = { ...(draft().transform || {}) };
    const r = [...(t.rotation || [0, 0, 0])];
    const i = Number(b.dataset.rot);
    r[i] = ((r[i] || 0) + 90) % 360;
    draft().transform = { ...t, rotation: r };
    setupChanged({ reload: true });
  }));
  $('#wsSetRotReset').addEventListener('click', () => {
    draft().transform = { ...(draft().transform || {}), rotation: [0, 0, 0] };
    setupChanged({ reload: true });
  });

  const scene = () => (draft().scene = { ...(draft().scene || {}) });
  $('#wsSetBg').addEventListener('change', (e) => { scene().background = e.target.value; applyBackground(draft().scene); setupChanged(); });
  $('#wsSetBgColor').addEventListener('input', (e) => { scene().color = e.target.value; applyBackground(draft().scene); setupChanged(); });
  $('#wsSetExposure').addEventListener('input', (e) => { scene().exposure = e.target.value / 100; viewer.setSceneOptions(draft().scene); setupChanged(); });
  $('#wsSetGround').addEventListener('change', (e) => { scene().ground = e.target.checked; viewer.setSceneOptions(draft().scene); setupChanged(); });

  $('#wsSetCam').addEventListener('click', () => {
    draft().camera = viewer.getCameraSetup();
    viewer.config.camera = draft().camera; // the home button now returns here
    setupChanged();
    showToast('Start view set. Save setup to keep it.', 'info');
  });
  $('#wsSetCamReset').addEventListener('click', () => { draft().camera = {}; viewer.config.camera = {}; viewer.view('iso'); setupChanged(); });
  $('#wsSetLook').addEventListener('click', () => {
    draft().defaultState = viewer.getState();
    setupChanged();
    showToast('Current colours, finishes, hidden parts and explode will be the default. Save setup to keep it.', 'info');
  });
  $('#wsSetLookReset').addEventListener('click', () => { draft().defaultState = null; setupChanged(); });

  $('#wsSetThumb').addEventListener('click', async () => {
    if (!current) return;
    try {
      const dataUrl = await thumbnailDataUrl();
      if (dataUrl.length > 200000) throw new Error('Thumbnail image is too large.');
      setup.thumb = dataUrl;
      setupChanged();
      showToast('Thumbnail ready. Save setup to keep it.', 'info');
    } catch (err) { showToast(`Could not create the thumbnail: ${err.message}`, 'error'); }
  });

  $('#wsTourAdd').addEventListener('click', () => openTourForm(-1));
  $('#wsTourCancel').addEventListener('click', closeTourForm);
  $('#wsTourForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const step = {
      title: $('#wsTourTitle').value.trim(),
      text: $('#wsTourText').value.trim(),
      explode: Math.round(viewer.explode * 100) / 100,
      camera: viewer.getCameraSetup().dir,
      highlight: viewer.selected?.node.name ? [viewer.selected.node.name] : [],
    };
    if (!step.title) return;
    const steps = [...(cfgOf().steps || [])];
    if (setup.tourEdit >= 0) steps[setup.tourEdit] = step; else steps.push(step);
    draft().steps = steps;
    closeTourForm();
    setupChanged();
    renderExplore();
  });

  $('#wsSetReplace').addEventListener('change', () => renderSetup());
  $('#wsSetReplaceBtn').addEventListener('click', async () => {
    const file = $('#wsSetReplace').files[0];
    if (!file || !current) return;
    if (!window.confirm(`Replace the 3D file of “${current.title}” with ${file.name}? All settings are kept.`)) return;
    const btn = $('#wsSetReplaceBtn');
    btn.disabled = true;
    btn.textContent = 'Uploading…';
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.put(`/workshop/${current._id}/file`, fd);
      Object.assign(current, res.model);
      (res.notes || []).forEach((n, i) => setTimeout(() => showToast(n, 'info', 9000), 600 * (i + 1)));
      showToast(res.message || 'File replaced.', 'success');
      $('#wsSetReplace').value = '';
      await reloadCurrent();
      renderLibrary();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.textContent = 'Replace';
      renderSetup();
    }
  });

  $('#wsSetupSave').addEventListener('click', async () => {
    if (!current || !setup.dirty) return;
    const config = { ...(current.config || {}), ...draft() };
    const body = { config };
    if (setup.thumb) body.thumbnailUrl = setup.thumb;
    const btn = $('#wsSetupSave');
    btn.disabled = true;
    try {
      const { model } = await api.put(`/workshop/${current._id}`, body);
      Object.assign(current, model);
      setup.draft = null;
      setup.dirty = false;
      setup.thumb = null;
      renderLibrary();
      renderSetup();
      showToast('Setup saved to your account.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
      renderSetup();
    }
  });
}

/** Small private JPEG data URL of the current view for the model library. */
async function thumbnailDataUrl() {
  const src = new Image();
  src.src = viewer.screenshot();
  await src.decode();
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#eef4fa';
  g.fillRect(0, 0, size, size);
  const k = Math.max(size / src.width, size / src.height);
  g.drawImage(src, (size - src.width * k) / 2, (size - src.height * k) / 2, src.width * k, src.height * k);
  return c.toDataURL('image/jpeg', 0.8);
}


// ── Needle Engine scenes ──────────────────────────────────────────────────────
// Scenes exported from Unity with Needle Engine keep their animations, particles, Shader Graph
// materials, Timeline and (for full builds) their own scripts — e.g. an animated ocean.
// They play in a frame: needle.html for a scene .glb, or the uploaded build's own index.html.

function isNeedle(m) {
  return !!m && (m.kind === 'needle-glb' || m.kind === 'needle-build');
}

async function showNeedle(entry) {
  viewer.clear(); // free the Workshop viewer while a Needle scene is shown
  const t = await api.get(`/workshop/${entry._id}/view-ticket`);
  const url = t.kind === 'needle-build'
    ? t.buildUrl
    : `/Customer/workshop/needle.html#src=${encodeURIComponent(t.fileUrl)}`;
  const frame = $('#wsNeedleFrame');
  frame.src = url;
  frame.hidden = false;
  const open = $('#wsNeedleOpen');
  open.href = url;
  open.hidden = false;
  $('#wsStage').classList.add('ws-stage--needle');
  $('#wsStage').style.background = '';
  document.body.classList.add('ws-needle-mode');
  $('#wsArBanner').hidden = true;
  const active = $('.ws-tabs button.active')?.dataset.tab;
  if (!['info', 'setup'].includes(active)) showTab('info');
}

function hideNeedle() {
  const frame = $('#wsNeedleFrame');
  if (!frame.hidden) {
    frame.src = 'about:blank'; // stops the old scene (and its XR session) completely
    frame.hidden = true;
  }
  $('#wsNeedleOpen').hidden = true;
  $('#wsStage').classList.remove('ws-stage--needle');
  const wasNeedle = document.body.classList.contains('ws-needle-mode');
  document.body.classList.remove('ws-needle-mode');
  if (wasNeedle) showTab('parts');
}

// The Needle player reports load errors back to this page
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.source !== 'ws-needle') return;
  if (e.data.type === 'error') showToast('The Needle scene could not be loaded. Check that the .glb was exported with Needle Engine.', 'error', 8000);
});
