/**
 * Shared helpers for Customer portal pages (Customer.html & Orders.html)
 */
import { getToken, getUser, logout } from '../shared/auth.js';
import { showToast } from '../shared/ui/toast.js';

export function getOrdersCacheKey() {
  const u = getUser();
  return `ather_orders_cache_${u?._id || u?.email || 'anon'}`;
}

export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export const STATUS_BADGE = {
  Pending:    'badge-pending',
  Placed:     'badge-pending',
  Accepted:   'badge-accepted',
  Processing: 'badge-inprogress',
  InProgress: 'badge-inprogress',
  Completed:  'badge-completed',
  Delivered:  'badge-delivered',
  Rejected:   'badge-rejected',
  Cancelled:  'badge-rejected',
};

export function initCustomerNav() {
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const navLinks = document.getElementById('nav-links');
  if (mobileMenuBtn && navLinks) {
    mobileMenuBtn.addEventListener('click', () => {
      navLinks.classList.toggle('active');
      mobileMenuBtn.innerHTML = navLinks.classList.contains('active')
        ? '<i class="fa-solid fa-xmark"></i>'
        : '<i class="fa-solid fa-bars"></i>';
    });
  }

  const u = getUser();
  const userName = u?.name || 'Customer';
  const userEmail = u?.email || '';
  const userRole = u?.role === 'admin' ? 'Administrator' : 'Customer Account';

  let initials = 'U';
  if (userName) {
    const parts = userName.trim().split(/\s+/);
    initials = parts.length > 1
      ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
      : parts[0][0].toUpperCase();
  }

  const navUserInitial = document.getElementById('nav-user-initial');
  const navUserName = document.getElementById('nav-user-name');
  if (navUserInitial) navUserInitial.textContent = initials;
  if (navUserName) navUserName.textContent = userName;

  const cardUserInitial = document.getElementById('cardUserInitial');
  const cardUserName = document.getElementById('cardUserName');
  const cardUserEmail = document.getElementById('cardUserEmail');
  const cardUserRole = document.getElementById('cardUserRole');
  const adminLink = document.getElementById('accountMenuAdminLink');

  if (cardUserInitial) cardUserInitial.textContent = initials;
  if (cardUserName) cardUserName.textContent = userName;
  if (cardUserEmail) cardUserEmail.textContent = userEmail || 'Active Session';
  if (cardUserRole) {
    cardUserRole.textContent = userRole;
  }

  if (u?.role === 'admin' && adminLink) {
    adminLink.style.display = 'flex';
  }

  const menuBtn = document.getElementById('accountMenuBtn');
  const menuCard = document.getElementById('accountDropdownCard');
  if (menuBtn && menuCard) {
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = menuCard.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    document.addEventListener('click', (e) => {
      if (!menuCard.contains(e.target) && !menuBtn.contains(e.target)) {
        menuCard.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menuCard.classList.contains('open')) {
        menuCard.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      }
    });

    menuCard.querySelectorAll('a').forEach(link => {
      link.addEventListener('click', () => {
        menuCard.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  document.querySelectorAll('[data-action="logout"]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      logout();
    });
  });

  // Smooth cross-page navigation between Customer & Orders pages
  window.addEventListener('pageshow', () => {
    document.body.classList.remove('page-leaving');
  });

  const hasCrossDocVT = 'onpagereveal' in window && typeof CSS !== 'undefined' && CSS.supports?.('view-transition-name', 'customer-header');
  if (!hasCrossDocVT) {
    document.querySelectorAll('a[data-smooth-nav]').forEach(link => {
      link.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        const href = link.getAttribute('href');
        if (!href || href.startsWith('#')) return;
        const targetUrl = new URL(href, window.location.href);
        if (targetUrl.pathname === window.location.pathname && targetUrl.hash) return;
        e.preventDefault();
        document.body.classList.add('page-leaving');
        setTimeout(() => { window.location.href = href; }, 165);
      });
    });
  }
}

export function safeExternalUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

export function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function renderDeliveryBoxHtml(delivery, identifier) {
  if (!delivery) return '';
  const hasFile = Boolean(delivery.fileId && delivery.fileName);
  const extUrl = safeExternalUrl(delivery.externalUrl);
  if (!hasFile && !extUrl) return '';

  const sizeLabel = delivery.fileSize ? ` (${formatFileSize(delivery.fileSize)})` : '';
  const noteHtml = delivery.note
    ? `<div class="delivery-note-text"><strong>Delivery Note:</strong> ${escapeHtml(delivery.note)}</div>`
    : '';
  const fileBtn = hasFile && identifier
    ? `<button type="button" class="btn-download-delivery" data-download-order="${escapeHtml(identifier)}" data-download-name="${escapeHtml(delivery.fileName)}">
         <i class="fa-solid fa-download"></i> Download ${escapeHtml(delivery.fileName)}${escapeHtml(sizeLabel)}
       </button>`
    : '';
  const extBtn = extUrl
    ? `<a href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer" class="btn-download-delivery btn-download-link">
         <i class="fa-solid fa-arrow-up-right-from-square"></i> Open Delivery Link
       </a>`
    : '';

  return `
    <div class="delivery-ready-box">
      <div class="delivery-ready-head">
        <span><i class="fa-solid fa-box-open"></i> Delivered 3D Model Ready</span>
        ${delivery.deliveredAt ? `<span class="delivery-date">${escapeHtml(new Date(delivery.deliveredAt).toLocaleDateString())}</span>` : ''}
      </div>
      ${noteHtml}
      <div class="delivery-actions-row">${fileBtn}${extBtn}</div>
    </div>`;
}

export async function downloadDeliveredModel(identifier, fileName, btnEl = null) {
  const token = getToken();
  if (!token) {
    showToast('Please log in to download your model.', 'error');
    return;
  }

  const origHtml = btnEl ? btnEl.innerHTML : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Downloading...';
  }

  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(identifier)}/delivery/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || 'Could not download delivered file');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || `${identifier}-model`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${fileName || identifier}`, 'success', 3000);
  } catch (err) {
    showToast(err.message || 'Download failed.', 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = origHtml;
    }
  }
}

export function bindDeliveryDownloadHandlers(container) {
  if (!container) return;
  container.querySelectorAll('[data-download-order]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadDeliveredModel(
        btn.getAttribute('data-download-order'),
        btn.getAttribute('data-download-name'),
        btn
      );
    });
  });
}
