/**
 * Front-end/Customer/Customer.js
 * - Uses shared api.js for centralized 401 redirection and bearer token attachment
 * - XSS-sanitized template rendering
 * - Non-blocking toast notifications
 * - My Requests section polls /api/requests/mine
 */
import { requireLogin } from '../shared/guard.js';
import { getUser, logout } from '../shared/auth.js';
import { api, ApiError } from '../shared/api.js';
import { showToast } from '../shared/ui/toast.js';

// Guard — must be logged in to view this page
requireLogin();

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ── Mobile nav toggle ───────────────────────────────────────────────
const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const navLinks      = document.getElementById('nav-links');
if (mobileMenuBtn && navLinks) {
  mobileMenuBtn.addEventListener('click', () => {
    navLinks.classList.toggle('active');
    mobileMenuBtn.innerHTML = navLinks.classList.contains('active') ? '<i class="fa-solid fa-xmark"></i>' : '<i class="fa-solid fa-bars"></i>';
  });
}

// ── User Account Menu & Profile Dropdown ────────────────────────────
function initUserAccount() {
  const u = getUser();
  const userName  = u?.name || 'Customer';
  const userEmail = u?.email || '';
  const userRole  = u?.role === 'admin' ? 'Administrator' : 'Customer Account';
  
  // Compute initials (e.g. "Niraj Nagaonkar" -> "NN" or "N")
  let initials = 'U';
  if (userName) {
    const parts = userName.trim().split(/\s+/);
    initials = parts.length > 1
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : parts[0][0].toUpperCase();
  }

  // Header Nav button
  const navUserInitial = document.getElementById('nav-user-initial');
  const navUserName    = document.getElementById('nav-user-name');
  if (navUserInitial) navUserInitial.textContent = initials;
  if (navUserName)    navUserName.textContent    = userName;

  // Dropdown card details
  const cardUserInitial = document.getElementById('cardUserInitial');
  const cardUserName    = document.getElementById('cardUserName');
  const cardUserEmail   = document.getElementById('cardUserEmail');
  const cardUserRole    = document.getElementById('cardUserRole');
  const adminLink       = document.getElementById('accountMenuAdminLink');

  if (cardUserInitial) cardUserInitial.textContent = initials;
  if (cardUserName)    cardUserName.textContent    = userName;
  if (cardUserEmail)   cardUserEmail.textContent   = userEmail || 'Active Session';
  if (cardUserRole) {
    cardUserRole.innerHTML = `<i class="fa-solid fa-circle-check"></i> ${escapeHtml(userRole)}`;
  }

  // Show Admin link if user is administrator
  if (u?.role === 'admin' && adminLink) {
    adminLink.style.display = 'flex';
  }

  // Dropdown toggle logic
  const menuBtn  = document.getElementById('accountMenuBtn');
  const menuCard = document.getElementById('accountDropdownCard');

  if (menuBtn && menuCard) {
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = menuCard.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    // Close when clicking outside
    document.addEventListener('click', (e) => {
      if (!menuCard.contains(e.target) && !menuBtn.contains(e.target)) {
        menuCard.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      }
    });

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menuCard.classList.contains('open')) {
        menuCard.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      }
    });

    // Close menu when clicking internal anchor links
    menuCard.querySelectorAll('a').forEach(link => {
      link.addEventListener('click', () => {
        menuCard.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }
}

initUserAccount();

// ── Logout button ───────────────────────────────────────────────────
document.querySelectorAll('[data-action="logout"]').forEach(el => {
  el.addEventListener('click', (e) => { e.preventDefault(); logout(); });
});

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
        showToast('Request submitted successfully! We will get back to you shortly.', 'success', 6000);
        requestForm.reset();
        // Refresh "My Requests" section
        loadMyRequests();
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

// ── My Requests section ─────────────────────────────────────────────
const STATUS_BADGE = {
  Pending:    'badge-pending',
  Accepted:   'badge-accepted',
  InProgress: 'badge-inprogress',
  Completed:  'badge-completed',
  Delivered:  'badge-delivered',
  Rejected:   'badge-rejected',
};

async function loadMyRequests() {
  const container = document.getElementById('my-requests-list');
  if (!container) return;

  container.innerHTML = `<div class="spinner-wrap"><i class="fa-solid fa-spinner fa-spin"></i> Loading your requests...</div>`;

  try {
    const data = await api.get('/requests/mine');

    if (!data.success || !data.requests?.length) {
      container.innerHTML = `
        <div class="empty-state">
          <i class="fa-regular fa-folder-open"></i>
          <p>You haven't submitted any requests yet.</p>
        </div>`;
      return;
    }

    container.innerHTML = data.requests.map(r => {
      const badgeClass = STATUS_BADGE[r.status] || 'badge-pending';
      const date       = r.createdAt ? new Date(r.createdAt).toLocaleDateString() : '—';
      const safePlatform = escapeHtml(r.targetPlatform || 'General');
      const safeStatus   = escapeHtml(r.status || 'Pending');
      const rawSpecs     = r.specifications || '';
      const safeSpecs    = escapeHtml(rawSpecs.slice(0, 160) + (rawSpecs.length > 160 ? '…' : ''));
      const note         = r.adminNote ? `<p class="req-note"><strong>Admin note:</strong> ${escapeHtml(r.adminNote)}</p>` : '';
      const quote        = r.quotedPrice != null ? `<p class="req-quote"><strong>Quoted price:</strong> ₹${escapeHtml(r.quotedPrice.toLocaleString())}</p>` : '';

      return `
        <div class="req-card">
          <div class="req-card-header">
            <span class="req-platform">${safePlatform}</span>
            <span class="badge ${badgeClass}">${safeStatus}</span>
          </div>
          <p class="req-specs">${safeSpecs}</p>
          ${note}${quote}
          <span class="req-date">Submitted ${escapeHtml(date)}</span>
        </div>`;
    }).join('');

  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return;
    container.innerHTML = `<p class="empty-msg error">Could not load your requests. Please refresh.</p>`;
  }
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

function renderModelCardHtml(p) {
  const title = escapeHtml(p.title || '3D Model');
  const desc = escapeHtml((p.description || '').slice(0, 140) || 'Custom AR/VR asset ready for spatial integration.');
  const category = escapeHtml(p.category || '3D Model');
  const formats = Array.isArray(p.format) && p.format.length ? escapeHtml(p.format.join(', ')) : '';
  const mediaUrl = safeMediaUrl(p.previewUrl || p.thumbnailUrl);
  const posterUrl = safeMediaUrl(p.thumbnailUrl);
  const isVideo = p.mediaType === 'video' || isVideoMediaUrl(mediaUrl);

  const mediaHtml = isVideo
    ? `<video muted loop playsinline controls preload="metadata" poster="${escapeHtml(posterUrl)}">
         <source src="${escapeHtml(mediaUrl)}" type="video/mp4">
       </video>`
    : `<img src="${escapeHtml(mediaUrl)}" alt="${title}">`;

  return `
    <div class="card${isVideo ? ' video-card' : ''}">
      ${mediaHtml}
      <div class="card-content">
        <div class="model-meta-row">
          <span class="model-badge">${category}</span>
          ${formats ? `<span class="model-badge">${formats}</span>` : ''}
        </div>
        <h3>${title}</h3>
        <p>${desc}</p>
        <a href="#request-model" class="card-link">Request Custom Version &rarr;</a>
      </div>
    </div>`;
}

function bindVideoCardHandlers(container) {
  container.querySelectorAll('.video-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('a, video')) return;
      const video = card.querySelector('video');
      if (!video) return;
      if (video.paused) video.play().catch(() => {});
      else video.pause();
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

document.addEventListener('DOMContentLoaded', () => {
  loadMyRequests();
  loadCatalogModels();

  // Direct "Discover Our Solutions" CTA to Latest Work section
  const discoverBtn = document.getElementById('discoverSolutionsBtn') || document.querySelector('.hero-btn');
  if (discoverBtn) {
    discoverBtn.addEventListener('click', () => {
      document.getElementById('work')?.scrollIntoView({ behavior: 'smooth' });
    });
  }
});
