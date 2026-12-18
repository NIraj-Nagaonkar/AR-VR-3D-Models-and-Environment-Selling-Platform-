/**
 * Shared helpers for Customer portal pages (Customer.html & Orders.html)
 */
import { getToken, getUser, logout } from '../shared/auth.js';
import { api } from '../shared/api.js';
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
  Pending: 'badge-pending',
  Placed: 'badge-pending',
  Accepted: 'badge-accepted',
  Processing: 'badge-inprogress',
  InProgress: 'badge-inprogress',
  Completed: 'badge-completed',
  Delivered: 'badge-delivered',
  Rejected: 'badge-rejected',
  Cancelled: 'badge-rejected',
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

  updateCartBadges();

  // Smooth cross-page navigation between Customer, Cart & Orders pages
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

export function getCartStorageKey() {
  const u = getUser();
  return `ather_cart_${u?._id || u?.email || 'anon'}`;
}

export function getCartItems() {
  try {
    const raw = JSON.parse(localStorage.getItem(getCartStorageKey()) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveCartItems(items) {
  const safe = Array.isArray(items) ? items : [];
  try {
    localStorage.setItem(getCartStorageKey(), JSON.stringify(safe));
  } catch { /* ignore storage quota */ }
  updateCartBadges(safe);
}

export function getCartCount(items = getCartItems()) {
  return (Array.isArray(items) ? items : []).reduce((sum, item) => sum + Math.max(1, parseInt(item?.qty, 10) || 1), 0);
}

export function updateCartBadges(items = getCartItems()) {
  const count = getCartCount(items);
  document.querySelectorAll('[data-cart-badge]').forEach(el => {
    el.textContent = String(count);
    el.classList.toggle('has-items', count > 0);
  });
}

export function addToCart(product) {
  if (!product?._id) return getCartItems();
  const items = getCartItems();
  const existing = items.find(i => i.productId === product._id);
  if (existing) {
    existing.qty = Math.min(99, (parseInt(existing.qty, 10) || 1) + 1);
  } else {
    items.push({
      productId: product._id,
      title: product.title || '3D Model',
      category: product.category || '3D Model',
      price: typeof product.price === 'number' ? product.price : 0,
      previewUrl: product.previewUrl || '',
      thumbnailUrl: product.thumbnailUrl || '',
      mediaType: product.mediaType || 'image',
      qty: 1,
    });
  }
  saveCartItems(items);
  return items;
}

export function updateCartItemQty(productId, nextQty) {
  const qty = parseInt(nextQty, 10);
  let items = getCartItems();
  if (!Number.isFinite(qty) || qty <= 0) {
    items = items.filter(i => i.productId !== productId);
  } else {
    items = items.map(i => (i.productId === productId ? { ...i, qty: Math.min(99, qty) } : i));
  }
  saveCartItems(items);
  return items;
}

export function removeFromCart(productId) {
  const items = getCartItems().filter(i => i.productId !== productId);
  saveCartItems(items);
  return items;
}

export function clearCart() {
  saveCartItems([]);
  return [];
}

export async function recordOrderPaymentTransactions(orders = []) {
  if (!Array.isArray(orders) || orders.length === 0) return;
  try {
    const u = getUser();
    const key = `ather_order_receipts_${u?._id || u?.email || 'anon'}`;
    const prev = JSON.parse(localStorage.getItem(key) || '[]');
    const next = [
      ...orders.map(o => ({
        orderId: o.orderId,
        amount: o.amount || 0,
        quantity: o.quantity || 1,
        recordedAt: new Date().toISOString(),
      })),
      ...(Array.isArray(prev) ? prev : []),
    ].slice(0, 50);
    localStorage.setItem(key, JSON.stringify(next));
  } catch { /* non-blocking receipt log */ }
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
    ? `<button type="button" class="btn-download-delivery" data-download-order="${escapeHtml(identifier)}" data-download-name="${escapeHtml(delivery.fileName)}">Download ${escapeHtml(delivery.fileName)}${escapeHtml(sizeLabel)}</button>`
    : '';
  const extBtn = extUrl
    ? `<a href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer" class="btn-download-delivery btn-download-link">Open Delivery Link</a>`
    : '';

  return `
    <div class="delivery-ready-box">
      <div class="delivery-ready-head">
        <span>Delivered 3D Model Ready</span>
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

function ensurePaymentModalDom() {
  let overlay = document.getElementById('atherPaymentGatewayModal');
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'atherPaymentGatewayModal';
  overlay.className = 'pg-modal-overlay';
  overlay.innerHTML = `
    <div class="pg-modal-card" role="dialog" aria-modal="true" aria-labelledby="pgModalTitle">
      <div class="pg-modal-header">
        <div>
          <h3 id="pgModalTitle">Complete Payment</h3>
          <span class="pg-intent-id" id="pgIntentSubtitle">Secured by MySQL Transaction Ledger</span>
        </div>
        <button type="button" class="pg-close-btn" id="pgCloseBtn" aria-label="Close">&times;</button>
      </div>

      <div class="pg-amount-strip">
        <span>Amount Payable</span>
        <strong id="pgPayableAmount">₹0</strong>
      </div>

      <div class="pg-method-tabs" role="tablist">
        <button type="button" class="pg-method-tab active" data-pg-method="card">Card</button>
        <button type="button" class="pg-method-tab" data-pg-method="upi">UPI</button>
        <button type="button" class="pg-method-tab" data-pg-method="netbanking">Net Banking</button>
      </div>

      <form id="pgCheckoutForm" class="pg-form">
        <div class="pg-panel" id="pgPanelCard">
          <div class="pg-field">
            <label for="pgCardNumber">Card Number</label>
            <input type="text" id="pgCardNumber" inputmode="numeric" maxlength="23" placeholder="4242 4242 4242 4242" autocomplete="cc-number">
          </div>
          <div class="pg-field-row">
            <div class="pg-field">
              <label for="pgCardExpiry">Expiry (MM/YY)</label>
              <input type="text" id="pgCardExpiry" inputmode="numeric" maxlength="5" placeholder="12/29" autocomplete="cc-exp">
            </div>
            <div class="pg-field">
              <label for="pgCardCvv">CVV</label>
              <input type="password" id="pgCardCvv" inputmode="numeric" maxlength="4" placeholder="123" autocomplete="cc-csc">
            </div>
          </div>
        </div>

        <div class="pg-panel" id="pgPanelUpi" style="display:none;">
          <div class="pg-field">
            <label for="pgUpiId">UPI ID</label>
            <input type="text" id="pgUpiId" placeholder="yourname@okaxis" autocomplete="off">
          </div>
        </div>

        <div class="pg-panel" id="pgPanelNetbanking" style="display:none;">
          <div class="pg-field">
            <label for="pgBankCode">Select Bank</label>
            <select id="pgBankCode">
              <option value="HDFC">HDFC Bank</option>
              <option value="ICICI">ICICI Bank</option>
              <option value="SBI">State Bank of India</option>
              <option value="AXIS">Axis Bank</option>
              <option value="KOTAK">Kotak Mahindra Bank</option>
              <option value="YES">YES Bank</option>
              <option value="OTHER">Other Bank</option>
            </select>
          </div>
        </div>

        <div class="pg-error-box" id="pgErrorBox" style="display:none;"></div>

        <div class="pg-actions">
          <button type="button" class="pg-btn-cancel" id="pgCancelBtn">Cancel</button>
          <button type="submit" class="pg-btn-pay" id="pgPaySubmitBtn">Pay Now</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(overlay);
  return overlay;
}

export async function openPaymentGatewayModal({ items = null, orderIds = null, onSuccess = null } = {}) {
  const intentRes = await api.post('/payments/create-intent', { items, orderIds });
  if (!intentRes?.success || !intentRes?.intent) {
    throw new Error(intentRes?.message || 'Could not initialize payment session.');
  }

  const intent = intentRes.intent;
  const idempotencyKey = (crypto?.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  // Fast-path for free showcase models (₹0) verified directly via MySQL ledger
  if (intent.isFree || Number(intent.amount) === 0) {
    const verifyRes = await api.post('/payments/verify', {
      paymentId: intent.paymentId,
      signatureToken: intent.signatureToken,
      method: 'free',
      details: {},
      idempotencyKey,
    });
    if (!verifyRes?.success) {
      throw new Error(verifyRes?.message || 'Could not confirm order.');
    }
    if (onSuccess) await onSuccess(verifyRes);
    return verifyRes;
  }

  return new Promise((resolve, reject) => {
    const overlay = ensurePaymentModalDom();
    const form = overlay.querySelector('#pgCheckoutForm');
    const errBox = overlay.querySelector('#pgErrorBox');
    const payBtn = overlay.querySelector('#pgPaySubmitBtn');
    const cardInput = overlay.querySelector('#pgCardNumber');
    const expInput = overlay.querySelector('#pgCardExpiry');
    const cvvInput = overlay.querySelector('#pgCardCvv');
    const upiInput = overlay.querySelector('#pgUpiId');
    const bankSelect = overlay.querySelector('#pgBankCode');

    let selectedMethod = 'card';
    form.reset();
    errBox.style.display = 'none';
    errBox.textContent = '';

    overlay.querySelector('#pgPayableAmount').textContent = `₹${Number(intent.amount).toLocaleString()}`;
    overlay.querySelector('#pgIntentSubtitle').textContent = `Payment ID: ${intent.paymentId}`;
    payBtn.disabled = false;
    payBtn.textContent = `Pay ₹${Number(intent.amount).toLocaleString()}`;

    const setMethod = (m) => {
      selectedMethod = m;
      overlay.querySelectorAll('.pg-method-tab').forEach(t => t.classList.toggle('active', t.getAttribute('data-pg-method') === m));
      overlay.querySelector('#pgPanelCard').style.display = m === 'card' ? 'block' : 'none';
      overlay.querySelector('#pgPanelUpi').style.display = m === 'upi' ? 'block' : 'none';
      overlay.querySelector('#pgPanelNetbanking').style.display = m === 'netbanking' ? 'block' : 'none';
      errBox.style.display = 'none';
    };
    setMethod('card');

    overlay.querySelectorAll('.pg-method-tab').forEach(tab => {
      tab.onclick = () => setMethod(tab.getAttribute('data-pg-method'));
    });

    cardInput.oninput = () => {
      const digits = cardInput.value.replace(/\D/g, '').slice(0, 19);
      cardInput.value = digits.replace(/(.{4})/g, '$1 ').trim();
    };
    expInput.oninput = () => {
      const d = expInput.value.replace(/\D/g, '').slice(0, 4);
      expInput.value = d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
    };

    const closeModal = (cancelled = true) => {
      overlay.classList.remove('open');
      if (cancelled) reject(new Error('PAYMENT_CANCELLED'));
    };

    overlay.querySelector('#pgCloseBtn').onclick = () => closeModal(true);
    overlay.querySelector('#pgCancelBtn').onclick = () => closeModal(true);

    form.onsubmit = async (e) => {
      e.preventDefault();
      errBox.style.display = 'none';
      payBtn.disabled = true;
      payBtn.textContent = 'Processing...';

      const details = selectedMethod === 'card'
        ? { cardNumber: cardInput.value, expiry: expInput.value, cvv: cvvInput.value }
        : selectedMethod === 'upi'
        ? { upiId: upiInput.value }
        : { bankCode: bankSelect.value };

      const attemptIdemKey = (crypto?.randomUUID ? crypto.randomUUID() : `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`);

      try {
        const verifyRes = await api.post('/payments/verify', {
          paymentId: intent.paymentId,
          signatureToken: intent.signatureToken,
          method: selectedMethod,
          details,
          idempotencyKey: attemptIdemKey,
        });
        if (!verifyRes?.success) {
          throw new Error(verifyRes?.message || 'Payment verification failed');
        }
        overlay.classList.remove('open');
        if (onSuccess) await onSuccess(verifyRes);
        resolve(verifyRes);
      } catch (err) {
        errBox.textContent = err.message || 'Payment could not be verified.';
        errBox.style.display = 'block';
        payBtn.disabled = false;
        payBtn.textContent = `Pay ₹${Number(intent.amount).toLocaleString()}`;
      }
    };

    overlay.classList.add('open');
  });
}
