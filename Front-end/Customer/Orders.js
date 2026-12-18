/**
 * Front-end/Customer/Orders.js
 * Renders Order History, Request History, and searchable Order IDs.
 */
import { requireLogin } from '../shared/guard.js';
import { api, ApiError } from '../shared/api.js';
import { showToast } from '../shared/ui/toast.js';
import { escapeHtml, STATUS_BADGE, initCustomerNav, getOrdersCacheKey, renderDeliveryBoxHtml, bindDeliveryDownloadHandlers, openPaymentGatewayModal } from './customerShared.js';

requireLogin();
initCustomerNav();

let allOrders = [];
let allRequests = [];
let currentView = 'all'; // 'all' | 'orders' | 'requests'

function copyCode(code) {
  if (!code) return;
  navigator.clipboard?.writeText(code).then(
    () => showToast(`Copied ${code}`, 'success', 2000),
    () => showToast(`ID: ${code}`, 'info', 2500)
  );
}

function renderIdPill(label, value, isOrderId = false) {
  const safeVal = escapeHtml(value);
  return `
    <span class="id-pill ${isOrderId ? 'order-id-pill' : ''}">
      <span>${escapeHtml(label)}: ${safeVal}</span>
      <button type="button" class="copy-id-btn" data-copy-id="${safeVal}" title="Copy ${escapeHtml(label)}">
        <i class="fa-regular fa-copy"></i>
      </button>
    </span>`;
}

function getSafeThumbUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  return /^(https?:\/\/|\/|\.\.\/)/i.test(trimmed) ? trimmed : '';
}

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function updateStats() {
  document.getElementById('statTotalOrders').textContent = String(allOrders.length);
  document.getElementById('statTotalRequests').textContent = String(allRequests.length);

  const activeOrders = allOrders.filter(o => ['Placed', 'Processing'].includes(o.status)).length;
  const activeReqs = allRequests.filter(r => ['Accepted', 'InProgress'].includes(r.status)).length;
  document.getElementById('statActiveCount').textContent = String(activeOrders + activeReqs);

  const doneOrders = allOrders.filter(o => ['Completed', 'Delivered'].includes(o.status)).length;
  const doneReqs = allRequests.filter(r => ['Completed', 'Delivered'].includes(r.status)).length;
  document.getElementById('statCompletedCount').textContent = String(doneOrders + doneReqs);
}

function renderFiltered() {
  const query = (document.getElementById('historySearchInput')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('historyStatusFilter')?.value || 'all';

  const orderSection = document.getElementById('order-history-section');
  const requestSection = document.getElementById('request-history-section');
  if (orderSection) orderSection.style.display = currentView === 'requests' ? 'none' : 'block';
  if (requestSection) requestSection.style.display = currentView === 'orders' ? 'none' : 'block';

  const filteredOrders = allOrders.filter(o => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (!query) return true;
    const hay = `${o.orderId || ''} ${o.title || ''} ${o.category || ''} ${o.targetPlatform || ''} ${o.notes || ''}`.toLowerCase();
    return hay.includes(query);
  });

  const filteredRequests = allRequests.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (!query) return true;
    const fallbackReqId = r._id ? `REQ-${r._id.slice(-6).toUpperCase()}` : '';
    const hay = `${r.requestCode || fallbackReqId} ${r.orderId || ''} ${r.targetPlatform || ''} ${r.specifications || ''} ${r.fileName || ''}`.toLowerCase();
    return hay.includes(query);
  });

  document.getElementById('orderCountBadge').textContent = `${filteredOrders.length} Order${filteredOrders.length === 1 ? '' : 's'}`;
  document.getElementById('requestCountBadge').textContent = `${filteredRequests.length} Request${filteredRequests.length === 1 ? '' : 's'}`;

  renderOrderList(filteredOrders);
  renderRequestList(filteredRequests);
}

function renderOrderList(orders) {
  const container = document.getElementById('order-history-list');
  if (!container) return;

  if (!orders.length) {
    container.innerHTML = `
      <div class="empty-state" style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;">
        <p>No orders match your filter yet. Order a model from the catalog or submit a custom request.</p>
      </div>`;
    return;
  }

  container.innerHTML = orders.map(o => {
    const badgeClass = STATUS_BADGE[o.status] || 'badge-pending';
    const thumbUrl = getSafeThumbUrl(o.previewUrl);
    let thumbHtml = o.mediaType === 'model'
      ? `<span style="font-size:12px;font-weight:700;letter-spacing:0.5px;color:#0284c7;">3D GLB</span>`
      : `<span style="font-size:13px;font-weight:700;letter-spacing:0.5px;">3D</span>`;
    if (thumbUrl && !(o.mediaType === 'model' && /\.glb(\?.*)?$/i.test(thumbUrl))) {
      thumbHtml = o.mediaType === 'video'
        ? `<video muted playsinline preload="metadata" src="${escapeHtml(thumbUrl)}#t=0.5"></video>`
        : `<img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(o.title)}">`;
    }
    const typeLabel = o.orderType === 'custom_request' ? 'Custom Commission' : 'Catalog Order';
    const priceLabel = o.amount > 0 ? `₹${escapeHtml(o.amount.toLocaleString())}` : 'Showcase / Free';
    const reqPill = o.request?.requestCode ? renderIdPill('Request ID', o.request.requestCode, false) : '';
    const txnPill = o.transactionId ? renderIdPill('Txn ID', o.transactionId, false) : '';
    const payStatus = o.paymentStatus || 'Unpaid';
    const payBadgeClass = payStatus === 'Paid' ? 'badge-accepted' : payStatus === 'Refunded' ? 'badge-rejected' : 'badge-pending';
    const payNowBtn = o.amount > 0 && payStatus !== 'Paid' && o.status !== 'Cancelled'
      ? `<button type="button" class="btn-order-card" style="padding:5px 12px;font-size:12px;" data-pay-order-id="${escapeHtml(o.orderId)}">Pay Now</button>`
      : '';
    const deliveryHtml = renderDeliveryBoxHtml(o.delivery, o.orderId || o._id);

    return `
      <div class="order-card">
        <div class="order-thumb">${thumbHtml}</div>
        <div>
          <div class="id-badges-row">
            ${renderIdPill('Order ID', o.orderId || o._id, true)}
            ${reqPill}
            ${txnPill}
            <span class="model-badge">${escapeHtml(typeLabel)}</span>
            <span class="model-badge">${escapeHtml(o.category || '3D Model')}</span>
            ${o.quantity > 1 ? `<span class="model-badge">Qty: ${escapeHtml(o.quantity)}</span>` : ''}
          </div>
          <div class="order-title">${escapeHtml(o.title)}</div>
          <div class="order-meta-line">
            <span>${escapeHtml(formatDate(o.createdAt))}</span>
            ${o.targetPlatform ? `<span>${escapeHtml(o.targetPlatform)}</span>` : ''}
          </div>
          ${o.notes ? `<p class="req-note" style="margin-top:8px;margin-bottom:0;"><strong>Details:</strong> ${escapeHtml(o.notes)}</p>` : ''}
          ${deliveryHtml}
        </div>
        <div class="order-right">
          <span class="badge ${badgeClass}">${escapeHtml(o.status || 'Placed')}</span>
          <span class="badge ${payBadgeClass}">${escapeHtml(payStatus)}</span>
          <span class="order-price">${priceLabel}</span>
          ${payNowBtn}
        </div>
      </div>`;
  }).join('');

  container.querySelectorAll('[data-copy-id]').forEach(btn => {
    btn.addEventListener('click', () => copyCode(btn.getAttribute('data-copy-id')));
  });
  container.querySelectorAll('[data-pay-order-id]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const orderId = btn.getAttribute('data-pay-order-id');
      try {
        await openPaymentGatewayModal({
          orderIds: [orderId],
          onSuccess: async (res) => {
            showToast(res.message || `Payment confirmed for ${orderId}`, 'success', 4500);
            await loadHistory();
          },
        });
      } catch (err) {
        if (err.message !== 'PAYMENT_CANCELLED') {
          showToast(err.message || 'Payment failed.', 'error');
        }
      }
    });
  });
  bindDeliveryDownloadHandlers(container);
}

function renderRequestList(requests) {
  const container = document.getElementById('request-history-list');
  if (!container) return;

  if (!requests.length) {
    container.innerHTML = `
      <div class="empty-state" style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;">
        <p>No custom requests found.</p>
      </div>`;
    return;
  }

  container.innerHTML = requests.map(r => {
    const badgeClass = STATUS_BADGE[r.status] || 'badge-pending';
    const reqId = r.requestCode || (r._id ? `REQ-${r._id.slice(-6).toUpperCase()}` : 'REQ');
    const safePlatform = escapeHtml(r.targetPlatform || 'General');
    const rawSpecs = r.specifications || '';
    const safeSpecs = escapeHtml(rawSpecs.slice(0, 220) + (rawSpecs.length > 220 ? '…' : ''));
    const note = r.adminNote ? `<p class="req-note"><strong>Admin note:</strong> ${escapeHtml(r.adminNote)}</p>` : '';
    const quote = r.quotedPrice != null ? `<p class="req-quote"><strong>Quoted price:</strong> ₹${escapeHtml(r.quotedPrice.toLocaleString())}</p>` : '';
    const fileTag = r.fileName ? `<span class="req-file-tag">${escapeHtml(r.fileName)}</span>` : '';
    const orderBadge = r.orderId
      ? renderIdPill('Order ID', r.orderId, true)
      : `<span class="id-pill" style="color:#64748b;font-weight:500;">Order ID: Pending Approval</span>`;
    const deliveryHtml = renderDeliveryBoxHtml(r.delivery, r.orderId || r.requestCode || r._id);

    return `
      <div class="req-card">
        <div class="req-card-header" style="flex-wrap:wrap;">
          <div class="id-badges-row" style="margin-bottom:0;">
            ${renderIdPill('Request ID', reqId, false)}
            ${orderBadge}
            <span class="req-platform">${safePlatform}</span>
          </div>
          <span class="badge ${badgeClass}">${escapeHtml(r.status || 'Pending')}</span>
        </div>
        <p class="req-specs">${safeSpecs}</p>
        ${note}${quote}
        ${deliveryHtml}
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:8px;">
          ${fileTag || '<span></span>'}
          <span class="req-date" style="margin-top:0;">Submitted ${escapeHtml(formatDate(r.createdAt))}</span>
        </div>
      </div>`;
  }).join('');

  container.querySelectorAll('[data-copy-id]').forEach(btn => {
    btn.addEventListener('click', () => copyCode(btn.getAttribute('data-copy-id')));
  });
  bindDeliveryDownloadHandlers(container);
}

function sortNewestFirst(items) {
  return [...(Array.isArray(items) ? items : [])].sort((a, b) => {
    const dt = new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime();
    if (dt !== 0) return dt;
    return String(b?._id || '').localeCompare(String(a?._id || ''));
  });
}

async function loadHistory() {
  const orderList = document.getElementById('order-history-list');
  const reqList = document.getElementById('request-history-list');

  let renderedCache = false;
  try {
    const cached = JSON.parse(sessionStorage.getItem(getOrdersCacheKey()) || 'null');
    if (cached && (Array.isArray(cached.orders) || Array.isArray(cached.requests))) {
      allOrders = sortNewestFirst(cached.orders);
      allRequests = sortNewestFirst(cached.requests);
      updateStats();
      renderFiltered();
      renderedCache = true;
    }
  } catch { /* ignore cache parse error */ }

  if (!renderedCache) {
    if (orderList) orderList.innerHTML = `<div class="spinner-wrap"><i class="fa-solid fa-spinner fa-spin"></i> Loading order history...</div>`;
    if (reqList) reqList.innerHTML = `<div class="spinner-wrap"><i class="fa-solid fa-spinner fa-spin"></i> Loading request history...</div>`;
  }

  try {
    const [ordData, reqData] = await Promise.all([
      api.get('/orders/mine'),
      api.get('/requests/mine'),
    ]);

    allOrders = sortNewestFirst(ordData.success && Array.isArray(ordData.orders) ? ordData.orders : []);
    allRequests = sortNewestFirst(reqData.success && Array.isArray(reqData.requests) ? reqData.requests : []);

    try {
      sessionStorage.setItem(getOrdersCacheKey(), JSON.stringify({ orders: allOrders, requests: allRequests }));
    } catch { /* ignore storage quota */ }

    updateStats();
    renderFiltered();
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return;
    if (!renderedCache) {
      if (orderList) orderList.innerHTML = `<p class="empty-msg error">Could not load order history.</p>`;
      if (reqList) reqList.innerHTML = `<p class="empty-msg error">Could not load request history.</p>`;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  loadHistory();

  document.querySelectorAll('.orders-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.orders-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentView = tab.getAttribute('data-view') || 'all';
      renderFiltered();
    });
  });

  document.getElementById('historySearchInput')?.addEventListener('input', renderFiltered);
  document.getElementById('historyStatusFilter')?.addEventListener('change', renderFiltered);
  document.getElementById('refreshHistoryBtn')?.addEventListener('click', loadHistory);
});
