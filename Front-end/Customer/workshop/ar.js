/**
 * workshop/ar.js
 * "View in AR" without any app install.
 *
 *  - Android (Chrome + ARCore): WebXR AR session, placed on the floor/table.
 *  - iPhone / iPad (Safari): Apple Quick Look — model-viewer converts the model to USDZ on the fly.
 *  - Desktop: shows a QR code so the client can continue on their phone.
 *
 * The model sent to AR is exported from the explorer, so it carries the client's chosen
 * colours, finishes, hidden parts and explode amount.
 */

import qrcode from 'https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.mjs';

const MODEL_VIEWER_URL = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@4.4.0/dist/model-viewer.min.js';
let mvLoading = null;

function loadModelViewer() {
  if (customElements.get('model-viewer')) return Promise.resolve();
  if (!mvLoading) mvLoading = import(MODEL_VIEWER_URL);
  return mvLoading;
}

export function isMobile() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS reports as Mac
}

/** Why a phone may not be able to open this page for AR, or null if it's fine. */
export function phoneAccessProblem() {
  const h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]') {
    return 'This page is open on localhost, which your phone cannot reach.';
  }
  if (location.protocol !== 'https:') {
    return 'Phones only allow AR on secure (https://) pages.';
  }
  return null;
}

export function qrSvg(text, cell = 4) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

/**
 * Open the AR dialog.
 * @param {object} o
 * @param {HTMLDialogElement} o.dialog   the <dialog> element to fill
 * @param {() => Promise<ArrayBuffer>} o.exportModel
 * @param {string} o.title
 * @param {string} o.shareUrl          link that reopens this model + configuration
 */
export async function openARDialog({ dialog, exportModel, title, shareUrl, scaleNote = '', liveAR = null }) {
  const body = dialog.querySelector('[data-ar-body]');
  const mobile = isMobile();
  const problem = phoneAccessProblem();

  body.replaceChildren();
  const status = el('p', 'ws-ar-status', 'Preparing your model for AR…');
  const preview = el('div', 'ws-ar-preview');
  preview.append(status);
  if (scaleNote) preview.append(el('p', 'ws-ar-note', scaleNote));
  body.append(preview);

  // Live AR: the explorer's own scene in the camera view (animations + live effects).
  // Only offered where the browser supports WebXR AR (Android Chrome with ARCore).
  if (liveAR) {
    const live = el('button', 'btn btn-primary ws-ar-live');
    live.type = 'button';
    live.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Live AR with animation &amp; effects';
    live.addEventListener('click', () => { dialog.close(); liveAR(); });
    preview.prepend(live);
  }

  // QR panel: always on desktop; on phones only as a hint if AR is unavailable
  const qrPanel = el('div', 'ws-ar-qr');
  qrPanel.innerHTML = `
    <h4>Open on your phone</h4>
    <p>Scan with your phone camera to place <strong></strong> in your room.</p>
    <div class="ws-qr-box">${qrSvg(shareUrl)}</div>
  `;
  qrPanel.querySelector('strong').textContent = title;
  if (problem) {
    const warn = el('div', 'ws-ar-warn');
    warn.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <span></span>
      <div class="ws-ar-warn-help">Run <code>cloudflared tunnel --url http://localhost:5000</code>
      (or <code>ngrok http 5000</code>) and open the <strong>https://</strong> link it prints, then scan again.</div>`;
    warn.querySelector('span').textContent = problem;
    qrPanel.append(warn);
  }
  if (!mobile) body.append(qrPanel);

  dialog.showModal();

  let url;
  try {
    const [buffer] = await Promise.all([exportModel(), loadModelViewer()]);
    url = URL.createObjectURL(new Blob([buffer], { type: 'model/gltf-binary' }));
  } catch (err) {
    status.textContent = `Could not prepare the model: ${err.message || err}`;
    return;
  }

  const mv = document.createElement('model-viewer');
  mv.setAttribute('src', url);
  mv.setAttribute('alt', title);
  mv.setAttribute('ar', '');
  mv.setAttribute('ar-modes', 'webxr quick-look');
  mv.setAttribute('ar-scale', 'auto'); // real size of the exported file (big scenes are pre-scaled)
  mv.setAttribute('ar-placement', 'floor');
  mv.setAttribute('camera-controls', '');
  mv.setAttribute('auto-rotate', '');
  mv.setAttribute('shadow-intensity', '1');
  mv.setAttribute('autoplay', ''); // plays the model's first animation in the preview and in Android AR
  mv.setAttribute('touch-action', 'pan-y');
  mv.className = 'ws-mv';

  const arBtn = el('button', 'btn btn-primary ws-ar-launch');
  arBtn.slot = 'ar-button';
  arBtn.innerHTML = '<i class="fa-solid fa-cube"></i> Place it in my room';
  mv.append(arBtn);

  const cleanup = () => { URL.revokeObjectURL(url); dialog.removeEventListener('close', cleanup); };
  dialog.addEventListener('close', cleanup);

  mv.addEventListener('load', () => {
    status.remove();
    if (!mv.canActivateAR) {
      const note = el('p', 'ws-ar-note',
        mobile
          ? (problem ? `AR is blocked here: ${problem}` : 'This phone or browser does not support AR. On Android use Chrome with Google Play Services for AR; on iPhone use Safari.')
          : (scaleNote ? 'Rotate the preview here, or scan the QR code to see it in AR on your phone.' : 'Rotate the preview here, or scan the QR code to see it life-size on your phone.'));
      preview.append(note);
      if (mobile) body.append(qrPanel);
    } else {
      preview.append(el('p', 'ws-ar-note', 'Tap the button, point your camera at the floor, and move your phone slowly until the model appears.'));
    }
  }, { once: true });
  mv.addEventListener('error', () => { status.textContent = 'The AR preview could not load this model.'; }, { once: true });
  mv.addEventListener('ar-status', (e) => {
    if (e.detail.status === 'failed') preview.append(el('p', 'ws-ar-note', 'AR could not start. Make sure camera access is allowed.'));
  });

  preview.prepend(mv);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
