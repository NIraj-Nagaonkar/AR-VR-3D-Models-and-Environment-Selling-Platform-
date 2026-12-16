/**
 * Front-end/Customer/Customer.js
 * - Uses shared api.js for centralized 401 redirection and bearer token attachment
 * - XSS-sanitized template rendering
 * - Non-blocking toast notifications
 * - My Requests section polls /api/requests/mine
 */
import { requireLogin } from '../shared/guard.js';
import { api, ApiError } from '../shared/api.js';
import { showToast } from '../shared/ui/toast.js';
import { escapeHtml, initCustomerNav, getOrdersCacheKey } from './customerShared.js';

// Guard — must be logged in to view this page
requireLogin();
initCustomerNav();

// ── Custom request form ─────────────────────────────────────────────
const requestForm = document.querySelector('.request-form');
if (requestForm) {
  requestForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const submitBtn      = requestForm.querySelector('.submit-btn');
    const originalText   = submitBtn.textContent;
    submitBtn.disabled   = true;
    submitBtn.textContent = 'Submitting...';

    const formData = new FormData();
    formData.append('fullName',       document.getElementById('fullName').value.trim());
    formData.append('workEmail',      document.getElementById('workEmail').value.trim());
    formData.append('targetPlatform', document.getElementById('targetPlatform').value);
    formData.append('specifications', document.getElementById('specifications').value.trim());

    const fileInput = document.getElementById('blueprintFile');
    if (fileInput?.files.length > 0) formData.append('blueprintFile', fileInput.files[0]);

    try {
      const data = await api.post('/requests', formData);

      if (data.success) {
        showToast('Request submitted successfully! Track it on the Orders page.', 'success', 6000);
        requestForm.reset();
        prewarmOrdersCache();
      } else {
        showToast(data.message || 'Submission failed. Please try again.', 'error');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Redirection already handled by api.js
        return;
      }
      showToast(err.message || 'Could not reach the server. Please check your connection.', 'error');
    } finally {
      submitBtn.disabled   = false;
      submitBtn.textContent = originalText;
    }
  });
}

function safeMediaUrl(url, fallback = '../../Assets/Model_1.PNG') {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (/^(https?:\/\/|\/|\.\.\/)/i.test(trimmed)) return trimmed;
  return fallback;
}

function isVideoMediaUrl(url) {
  return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(url || '');
}

function buildVideoTagHtml(mediaUrl, customThumbnailUrl) {
  const hasCustomPoster = Boolean(customThumbnailUrl && String(customThumbnailUrl).trim());
  const posterAttr = hasCustomPoster ? ` poster="${escapeHtml(safeMediaUrl(customThumbnailUrl))}"` : '';
  const srcWithFrame = hasCustomPoster ? mediaUrl : `${mediaUrl}#t=0.5`;
  return `<video muted loop playsinline controls preload="auto"${posterAttr} src="${escapeHtml(srcWithFrame)}"></video>`;
}

function renderModelCardHtml(p) {
  const title = escapeHtml(p.title || '3D Model');
  const desc = escapeHtml((p.description || '').slice(0, 140) || 'Custom AR/VR asset ready for spatial integration.');
  const category = escapeHtml(p.category || '3D Model');
  const formats = Array.isArray(p.format) && p.format.length ? escapeHtml(p.format.join(', ')) : '';
  const mediaUrl = safeMediaUrl(p.previewUrl || p.thumbnailUrl);
  const isVideo = p.mediaType === 'video' || isVideoMediaUrl(mediaUrl);

  const mediaHtml = isVideo
    ? buildVideoTagHtml(mediaUrl, p.thumbnailUrl)
    : `<img src="${escapeHtml(mediaUrl)}" alt="${title}">`;

  const orderBtnHtml = p._id
    ? `<button type="button" class="btn-order-card" data-order-product-id="${escapeHtml(p._id)}">Order Model</button>`
    : '';

  return `
    <div class="card${isVideo ? ' video-card' : ''}">
      ${mediaHtml}
      <div class="card-content">
        <div class="model-meta-row">
          <span class="model-badge">${category}</span>
          ${formats ? `<span class="model-badge">${formats}</span>` : ''}
          ${p.price > 0 ? `<span class="model-badge">₹${escapeHtml(p.price)}</span>` : ''}
        </div>
        <h3>${title}</h3>
        <p>${desc}</p>
        <div class="card-actions-row">
          <a href="#request-model" class="card-link">Request Custom &rarr;</a>
          ${orderBtnHtml}
        </div>
      </div>
    </div>`;
}

async function placeCatalogOrder(productId, btnEl) {
  if (!productId || !btnEl) return;
  const origText = btnEl.textContent;
  btnEl.disabled = true;
  btnEl.textContent = 'Ordering...';

  try {
    const data = await api.post('/orders', { productId });
    if (data.success && data.order?.orderId) {
      showToast(`Order placed! Order ID: ${data.order.orderId}`, 'success', 6000);
      btnEl.textContent = 'Ordered ✓';
      prewarmOrdersCache();
    } else {
      showToast(data.message || 'Could not place order.', 'error');
      btnEl.textContent = origText;
      btnEl.disabled = false;
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return;
    showToast(err.message || 'Order failed.', 'error');
    btnEl.textContent = origText;
    btnEl.disabled = false;
  }
}

function bindVideoCardHandlers(container) {
  container.querySelectorAll('.video-card').forEach(card => {
    const video = card.querySelector('video');
    if (video && !video.getAttribute('poster')) {
      video.addEventListener('loadedmetadata', () => {
        if (video.currentTime === 0 && video.duration) {
          video.currentTime = Math.min(0.5, video.duration * 0.1);
        }
      }, { once: true });
    }
    card.addEventListener('click', (e) => {
      if (e.target.closest('a, video, button')) return;
      if (!video) return;
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    });
  });

  container.querySelectorAll('[data-order-product-id]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      placeCatalogOrder(btn.getAttribute('data-order-product-id'), btn);
    });
  });
}

async function loadCatalogModels() {
  const gridWork = document.getElementById('latest-work-grid');
  const grid3d = document.getElementById('models-3d-grid');
  const grid2d = document.getElementById('models-2d-grid');
  if (!gridWork && !grid3d && !grid2d) return;

  try {
    const data = await api.get('/products?limit=50');
    if (!data.success || !data.products?.length) return; // Keep default showcase cards when empty

    const itemsWork = data.products.filter(p => p.category === 'Latest Work');
    const items2d = data.products.filter(p => p.category === '2D Model');
    const items3d = data.products.filter(p => p.category !== '2D Model' && p.category !== 'Latest Work');

    if (gridWork && itemsWork.length > 0) {
      gridWork.innerHTML = itemsWork.map(renderModelCardHtml).join('');
      bindVideoCardHandlers(gridWork);
    }

    if (grid2d && items2d.length > 0) {
      grid2d.innerHTML = items2d.map(renderModelCardHtml).join('');
      bindVideoCardHandlers(grid2d);
    }

    if (grid3d && items3d.length > 0) {
      grid3d.innerHTML = items3d.map(renderModelCardHtml).join('');
      bindVideoCardHandlers(grid3d);
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return;
    console.warn('Could not load catalog models:', err.message);
  }
}

async function prewarmOrdersCache() {
  try {
    const [ordData, reqData] = await Promise.all([
      api.get('/orders/mine'),
      api.get('/requests/mine'),
    ]);
    const orders = ordData.success && Array.isArray(ordData.orders) ? ordData.orders : [];
    const requests = reqData.success && Array.isArray(reqData.requests) ? reqData.requests : [];
    sessionStorage.setItem(getOrdersCacheKey(), JSON.stringify({ orders, requests }));
  } catch { /* silent prefetch */ }
}

document.addEventListener('DOMContentLoaded', () => {
  loadCatalogModels();
  prewarmOrdersCache();

  // Direct "Discover Our Solutions" CTA to Latest Work section
  const discoverBtn = document.getElementById('discoverSolutionsBtn') || document.querySelector('.hero-btn');
  if (discoverBtn) {
    discoverBtn.addEventListener('click', () => {
      document.getElementById('work')?.scrollIntoView({ behavior: 'smooth' });
    });
  }
});
