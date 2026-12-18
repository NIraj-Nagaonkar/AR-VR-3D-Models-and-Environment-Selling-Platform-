import { requireLogin } from '../shared/guard.js';
import { api, ApiError } from '../shared/api.js';
import { showToast } from '../shared/ui/toast.js';
import {
  escapeHtml,
  initCustomerNav,
  getCartItems,
  getCartCount,
  updateCartItemQty,
  removeFromCart,
  clearCart,
  getOrdersCacheKey,
  recordOrderPaymentTransactions,
  openPaymentGatewayModal,
} from './customerShared.js';

requireLogin();
initCustomerNav();

function safeThumbUrl(url) {
  if (!url || typeof url !== 'string') return '../../Assets/Model_1.PNG';
  const trimmed = url.trim();
  return /^(https?:\/\/|\/|\.\.\/)/i.test(trimmed) ? trimmed : '../../Assets/Model_1.PNG';
}

function formatInr(val) {
  const num = Number(val) || 0;
  return num > 0 ? `₹${num.toLocaleString()}` : 'Free';
}

function renderCart() {
  const items = getCartItems();
  const totalCount = getCartCount(items);
  const listEl = document.getElementById('cartItemsList');
  const countText = document.getElementById('cartItemCountText');
  const clearBtn = document.getElementById('clearCartBtn');
  const checkoutBtn = document.getElementById('checkoutCartBtn');

  if (countText) {
    countText.textContent = `${totalCount} item${totalCount === 1 ? '' : 's'}`;
  }
  if (clearBtn) {
    clearBtn.style.display = items.length > 0 ? 'inline-block' : 'none';
  }
  if (checkoutBtn) {
    checkoutBtn.disabled = items.length === 0;
  }

  const subtotal = items.reduce((sum, i) => sum + (Number(i.price) || 0) * (parseInt(i.qty, 10) || 1), 0);
  const summaryCount = document.getElementById('summaryCount');
  const summarySubtotal = document.getElementById('summarySubtotal');
  const summaryTotal = document.getElementById('summaryTotal');
  if (summaryCount) summaryCount.textContent = String(totalCount);
  if (summarySubtotal) summarySubtotal.textContent = `₹${subtotal.toLocaleString()}`;
  if (summaryTotal) summaryTotal.textContent = `₹${subtotal.toLocaleString()}`;

  if (!listEl) return;

  if (items.length === 0) {
    listEl.innerHTML = `
      <div class="cart-empty-state">
        <h3>Your cart is empty</h3>
        <p>Add models from the catalog to place an order.</p>
        <a href="/Customer/Customer.html#models-3d" data-smooth-nav class="btn-cart-primary">Browse Models</a>
      </div>`;
    return;
  }

  listEl.innerHTML = items.map(item => {
    const pid = escapeHtml(item.productId);
    const title = escapeHtml(item.title || '3D Model');
    const category = escapeHtml(item.category || '3D Model');
    const qty = Math.max(1, parseInt(item.qty, 10) || 1);
    const unitPrice = Number(item.price) || 0;
    const lineTotal = unitPrice * qty;
    const thumbSrc = safeThumbUrl(item.thumbnailUrl || item.previewUrl);
    const isModel = item.mediaType === 'model' || /\.glb(\?.*)?$/i.test(thumbSrc);
    const isVideo = !isModel && (item.mediaType === 'video' || /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(thumbSrc));

    const mediaHtml = isModel && !item.thumbnailUrl
      ? `<span style="font-size:12px;font-weight:700;letter-spacing:0.5px;color:#0284c7;">3D GLB</span>`
      : isVideo && !item.thumbnailUrl
        ? `<video muted playsinline preload="metadata" src="${escapeHtml(thumbSrc)}#t=0.5"></video>`
        : `<img src="${escapeHtml(thumbSrc)}" alt="${title}">`;

    return `
      <div class="cart-item-card" data-cart-row="${pid}">
        <div class="cart-item-thumb">${mediaHtml}</div>
        <div class="cart-item-info">
          <div class="cart-item-title">${title}</div>
          <div class="cart-item-meta">${category}${unitPrice > 0 ? ` · ${formatInr(unitPrice)} each` : ''}</div>
        </div>
        <div class="cart-item-controls">
          <div class="qty-stepper" aria-label="Quantity">
            <button type="button" class="qty-btn" data-qty-dec="${pid}" aria-label="Decrease quantity">&minus;</button>
            <span class="qty-value">${qty}</span>
            <button type="button" class="qty-btn" data-qty-inc="${pid}" aria-label="Increase quantity">+</button>
          </div>
          <span class="cart-item-price">${formatInr(lineTotal)}</span>
          <button type="button" class="btn-remove-item" data-remove-id="${pid}" aria-label="Remove">&times;</button>
        </div>
      </div>`;
  }).join('');

  listEl.querySelectorAll('[data-qty-dec]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qty-dec');
      const item = getCartItems().find(i => i.productId === id);
      if (!item) return;
      updateCartItemQty(id, (parseInt(item.qty, 10) || 1) - 1);
      renderCart();
    });
  });

  listEl.querySelectorAll('[data-qty-inc]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-qty-inc');
      const item = getCartItems().find(i => i.productId === id);
      if (!item) return;
      updateCartItemQty(id, (parseInt(item.qty, 10) || 1) + 1);
      renderCart();
    });
  });

  listEl.querySelectorAll('[data-remove-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      removeFromCart(btn.getAttribute('data-remove-id'));
      renderCart();
    });
  });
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
  } catch { /* silent */ }
}

async function handleCheckout() {
  const items = getCartItems();
  if (!items.length) return;

  const btn = document.getElementById('checkoutCartBtn');
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Opening Payment...';

  try {
    const data = await openPaymentGatewayModal({
      items: items.map(i => ({
        productId: i.productId,
        qty: Math.max(1, parseInt(i.qty, 10) || 1),
      })),
      onSuccess: async (verifyRes) => {
        await recordOrderPaymentTransactions(verifyRes.orders || []);
        clearCart();
        renderCart();
        await prewarmOrdersCache();

        const banner = document.getElementById('cartSuccessBanner');
        const msgEl = document.getElementById('cartSuccessMessage');
        if (banner && msgEl) {
          msgEl.textContent = verifyRes.message || `Payment confirmed (${verifyRes.paymentId}).`;
          banner.style.display = 'flex';
        }
        showToast('Payment successful! Moving order to Order History...', 'success', 3500);

        setTimeout(() => {
          window.location.href = '/Customer/Orders.html';
        }, 900);
      },
    });
    return data;
  } catch (err) {
    if (err.message === 'PAYMENT_CANCELLED') {
      showToast('Payment cancelled. Your items are saved in your cart.', 'info', 3000);
      return;
    }
    if (err instanceof ApiError && err.status === 401) return;
    showToast(err.message || 'Could not complete payment.', 'error');
  } finally {
    btn.disabled = getCartItems().length === 0;
    btn.textContent = origText;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  renderCart();

  document.getElementById('clearCartBtn')?.addEventListener('click', () => {
    clearCart();
    renderCart();
  });

  document.getElementById('checkoutCartBtn')?.addEventListener('click', handleCheckout);

  const params = new URLSearchParams(window.location.search);
  if (params.get('pay') === '1' && getCartItems().length > 0) {
    window.history.replaceState({}, '', '/Customer/Cart.html');
    handleCheckout();
  }
});

