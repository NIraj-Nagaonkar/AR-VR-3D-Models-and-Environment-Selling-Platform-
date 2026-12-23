// Admin.js

// ── Auth guard (non-module: JWT lives in httpOnly cookie; localStorage caches user profile only) ──
function getCsrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)ather_csrf=([^;]*)/);
    return match ? decodeURIComponent(match[1]) : '';
}

function adminHeaders(extra = {}) {
    const headers = { ...extra };
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
    return headers;
}

(function adminAuthGuard() {
    try {
        const session = JSON.parse(localStorage.getItem('ather_session') || '{}');
        if (!session.user) {
            const next = encodeURIComponent(window.location.pathname);
            window.location.replace('/Login/login.html?next=' + next);
            return;
        }
        if (session.user.role !== 'admin') {
            window.location.replace('/Customer/Customer.html');
        }
    } catch (e) {
        window.location.replace('/Login/login.html');
    }
})();

// --- Three.js Background Wireframe Grid System ---
// Wrapped in try/catch — if CDN fails the rest of the page still works
try {
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('hero-canvas'), alpha: true, antialias: true });

renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);

// Geometry: Rotating Wireframe Icosahedron
const geometry = new THREE.IcosahedronGeometry(3, 2);
const material = new THREE.MeshBasicMaterial({
    color: 0x38BDF8,
    wireframe: true,
    transparent: true,
    opacity: 0.35
});
const sphere = new THREE.Mesh(geometry, material);
scene.add(sphere);

camera.position.z = 6;

// Mouse interaction effect
let mouseX = 0;
let mouseY = 0;
document.addEventListener('mousemove', (e) => {
    mouseX = (e.clientX / window.innerWidth) - 0.5;
    mouseY = (e.clientY / window.innerHeight) - 0.5;
});

// Animation Loop
function animate() {
    requestAnimationFrame(animate);
    sphere.rotation.x += 0.003;
    sphere.rotation.y += 0.005;

    sphere.rotation.y += mouseX * 0.05;
    sphere.rotation.x += mouseY * 0.05;

    renderer.render(scene, camera);
}
animate();

// Responsive Resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
} catch (threeErr) {
    console.warn('Three.js canvas not available:', threeErr.message);
}

// --- Portfolio Filter Functionality ---
function filterAssets(category, clickedBtn) {
    // Update active tab button
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    if (clickedBtn) {
        clickedBtn.classList.add('active');
    } else {
        document.querySelectorAll('.tab-btn').forEach(btn => {
            if (btn.getAttribute('onclick')?.includes("'" + category + "'")) {
                btn.classList.add('active');
            }
        });
    }

    // Show/hide cards
    document.querySelectorAll('.asset-card').forEach(card => {
        const match = category === 'all' || card.getAttribute('data-category') === category;
        card.style.display = match ? 'flex' : 'none';
    });
}

// --- Smooth Section Navigation from Top Admin Navbar ---
function jumpToAdminSection(sectionId, opts = {}, clickedLink = null) {
    closeMenuDropdown();

    if (clickedLink) {
        document.querySelectorAll('.admin-nav-link').forEach(el => el.classList.remove('active'));
        clickedLink.classList.add('active');
    }

    if (opts.assetCategory) {
        filterAssets(opts.assetCategory);
    }
    if (opts.opsTab) {
        switchAdminOpsTab(opts.opsTab);
    }

    const target = document.getElementById(sectionId);
    if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return false;
}

// --- Hamburger Menu Toggle & Dropdown Sheet ---
function toggleMenuDropdown() {
    const dropdown = document.getElementById('menuDropdown');
    const backdrop = document.getElementById('menuBackdrop');
    const toggleBtn = document.querySelector('.menu-toggle');
    if (!dropdown) return;
    const isOpen = dropdown.classList.toggle('open');
    if (backdrop) {
        backdrop.classList.toggle('open', isOpen);
    }
    if (toggleBtn) {
        toggleBtn.classList.toggle('active', isOpen);
    }
}

// Close dropdown when clicking outside
window.addEventListener('click', (e) => {
    const dropdown = document.getElementById('menuDropdown');
    const toggleBtn = document.querySelector('.menu-toggle');
    if (dropdown && toggleBtn && !dropdown.contains(e.target) && !toggleBtn.contains(e.target)) {
        closeMenuDropdown();
    }
});

// Close dropdown when pressing Escape
window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeMenuDropdown();
    }
});

// --- Modal Controls & Navigation Actions ---
function openModal(modalId) {
    closeMenuDropdown();
    document.getElementById(modalId).style.display = 'flex';
}

function closeModal(modalId) {
    document.getElementById(modalId).style.display = 'none';
}

function closeMenuDropdown() {
    const dropdown = document.getElementById('menuDropdown');
    const backdrop = document.getElementById('menuBackdrop');
    const toggleBtn = document.querySelector('.menu-toggle');
    dropdown?.classList.remove('open');
    backdrop?.classList.remove('open');
    toggleBtn?.classList.remove('active');
}

function showAdminToast(msg, type = 'info') {
    let c = document.getElementById('admin-toast-container');
    if (!c) {
        c = document.createElement('div');
        c.id = 'admin-toast-container';
        c.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:99999;display:flex;flex-direction:column;gap:8px;';
        document.body.appendChild(c);
    }
    const t = document.createElement('div');
    t.style.cssText = 'padding:10px 16px;border-radius:8px;color:#fff;font-family:sans-serif;font-size:13px;display:flex;align-items:center;gap:8px;box-shadow:0 4px 12px rgba(0,0,0,0.25);';
    t.style.background = type === 'success' ? '#16A34A' : type === 'error' ? '#DC2626' : '#9333ea';
    const icon = document.createElement('i');
    icon.className = `fa-solid ${type === 'success' ? 'fa-check' : type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-info'}`;
    const span = document.createElement('span');
    span.textContent = msg;
    t.appendChild(icon);
    t.appendChild(span);
    c.appendChild(t);
    setTimeout(() => t.remove(), 3500);
}

function visitClientDashboard() {
    closeMenuDropdown();
    window.location.href = '/Customer/Customer.html';
}

function visitAiAgent() {
    closeMenuDropdown();
    window.location.href = 'AiAgent.html';
}

function loadAdminProfileData() {
    try {
        const session = JSON.parse(localStorage.getItem('ather_session') || '{}');
        const user = session.user || {};
        const adminName = user.name || 'Admin';
        const adminEmail = user.email || '';

        // Compute initials (e.g. "Admin" -> "AD", "Niraj Nagaonkar" -> "NN")
        const initials = computeInitials(adminName);

        // Top nav header pill
        const navAvatar = document.getElementById('navAdminAvatar');
        const navName = document.getElementById('navAdminName');
        if (navAvatar) navAvatar.textContent = initials;
        if (navName) navName.textContent = adminName;

        // Modal profile & left rail preview
        updateProfilePreview(adminName, adminEmail);

        // Form inputs
        const prefs = getAdminPrefs();
        const profileNameInput = document.getElementById('profileName');
        const profileEmailInput = document.getElementById('profileEmail');
        const profileOrgInput = document.getElementById('profileOrg');
        if (profileNameInput && !profileNameInput.matches(':focus')) {
            profileNameInput.value = adminName;
        }
        if (profileEmailInput && !profileEmailInput.matches(':focus')) {
            profileEmailInput.value = adminEmail;
        }
        if (profileOrgInput && !profileOrgInput.matches(':focus') && prefs.org) {
            profileOrgInput.value = prefs.org;
        }

        // Security toggle preferences
        const tf = document.getElementById('twoFactorToggle');
        const bp = document.getElementById('blueprintPrivacyToggle');
        const st = document.getElementById('sessionTimeoutToggle');
        if (tf && typeof prefs.twoFactor === 'boolean') tf.checked = prefs.twoFactor;
        if (bp && typeof prefs.blueprintPrivacy === 'boolean') bp.checked = prefs.blueprintPrivacy;
        if (st && typeof prefs.sessionTimeout === 'boolean') st.checked = prefs.sessionTimeout;
    } catch (e) {
        console.warn('Could not load admin profile data', e);
    }
}

const ADMIN_PREFS_KEY = 'ather_admin_prefs';
const ADMIN_ACTIVITY_KEY = 'ather_admin_activity';
const SETTINGS_TITLES = { profile: 'Profile', session: 'Session', security: 'Security' };
let settingsUiBound = false;
let profileBaseline = '';
let securityBaseline = '';

function computeInitials(name) {
    const clean = (name || 'Admin').trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length > 1) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return clean.length > 1 ? clean.slice(0, 2).toUpperCase() : clean[0].toUpperCase();
}

function updateProfilePreview(name, email) {
    const displayName = (name || '').trim() || 'Admin';
    const initials = computeInitials(displayName);
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('adminModalAvatar', initials);
    set('adminModalNameDisplay', displayName);
    set('adminModalEmailDisplay', (email || '').trim());
    set('railAdminAvatar', initials);
    set('railAdminName', displayName);
}

function getAdminPrefs() {
    try { return JSON.parse(localStorage.getItem(ADMIN_PREFS_KEY) || '{}') || {}; }
    catch { return {}; }
}

function saveAdminPrefs(patch) {
    const next = { ...getAdminPrefs(), ...patch };
    localStorage.setItem(ADMIN_PREFS_KEY, JSON.stringify(next));
}

function readAdminActivity() {
    try { return JSON.parse(localStorage.getItem(ADMIN_ACTIVITY_KEY) || '[]') || []; }
    catch { return []; }
}

function recordAdminActivity(title, desc = '') {
    const items = readAdminActivity();
    items.unshift({ title, desc, at: new Date().toISOString() });
    localStorage.setItem(ADMIN_ACTIVITY_KEY, JSON.stringify(items.slice(0, 12)));
    renderAdminActivity();
}

function formatActivityTime(iso) {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return new Date(iso).toLocaleDateString();
}

function renderAdminActivity() {
    const list = document.getElementById('sessionLogsList');
    if (!list) return;
    const items = readAdminActivity();
    list.replaceChildren();
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'session-empty-msg';
        empty.textContent = 'No activity recorded yet.';
        list.appendChild(empty);
        return;
    }
    items.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'session-log-entry';
        const content = document.createElement('div');
        content.className = 'log-entry-content';
        const t = document.createElement('span');
        t.className = 'log-entry-title';
        t.textContent = item.title;
        content.appendChild(t);
        if (item.desc) {
            const d = document.createElement('span');
            d.className = 'log-entry-desc';
            d.textContent = item.desc;
            content.appendChild(d);
        }
        const time = document.createElement('span');
        time.className = 'log-entry-time';
        time.textContent = formatActivityTime(item.at);
        row.append(content, time);
        list.appendChild(row);
    });
}

function detectOS() {
    const ua = navigator.userAgent || '';
    if (/Windows NT 10/i.test(ua)) return 'Windows';
    if (/Mac OS X/i.test(ua)) return 'macOS';
    if (/Android/i.test(ua)) return 'Android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
    if (/Linux/i.test(ua)) return 'Linux';
    return navigator.platform || 'Unknown';
}

function detectBrowser() {
    const ua = navigator.userAgent || '';
    if (/Edg\//i.test(ua)) return 'Microsoft Edge';
    if (/OPR\//i.test(ua)) return 'Opera';
    if (/Firefox\//i.test(ua)) return 'Firefox';
    if (/Chrome\//i.test(ua)) return 'Chrome';
    if (/Safari\//i.test(ua)) return 'Safari';
    return 'Browser';
}

function populateRealSessionInfo() {
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('sessionOsVal', detectOS());
    set('sessionBrowserVal', detectBrowser());
    set('sessionHostVal', location.host || 'localhost');

    let expiryText = 'httpOnly cookie (8h)';
    let statusText = 'Signed in';
    try {
        const session = JSON.parse(localStorage.getItem('ather_session') || '{}');
        if (!session.user) {
            expiryText = 'Not signed in';
            statusText = 'Signed out';
        }
    } catch { /* keep fallback */ }
    set('sessionExpiryVal', expiryText);
    set('sessionStatusText', statusText);
    renderAdminActivity();
}

function getProfileSnapshot() {
    return JSON.stringify([
        document.getElementById('profileName')?.value || '',
        document.getElementById('profileEmail')?.value || '',
        document.getElementById('profileOrg')?.value || '',
    ]);
}

function getSecuritySnapshot() {
    return JSON.stringify([
        !!document.getElementById('twoFactorToggle')?.checked,
        !!document.getElementById('blueprintPrivacyToggle')?.checked,
        !!document.getElementById('sessionTimeoutToggle')?.checked,
        document.getElementById('newPassword')?.value || '',
        document.getElementById('confirmPassword')?.value || '',
    ]);
}

function syncProfileDirty() {
    const dirty = getProfileSnapshot() !== profileBaseline;
    const status = document.getElementById('profileDirtyStatus');
    const btn = document.getElementById('profileSaveBtn');
    if (status) {
        status.textContent = dirty ? 'Unsaved changes' : 'All changes saved';
        status.classList.toggle('is-dirty', dirty);
    }
    if (btn) btn.classList.toggle('is-dirty', dirty);
}

function syncSecurityDirty() {
    const dirty = getSecuritySnapshot() !== securityBaseline;
    const status = document.getElementById('securityDirtyStatus');
    const btn = document.getElementById('securitySaveBtn');
    if (status) {
        status.textContent = dirty ? 'Unsaved changes' : 'Saved locally';
        status.classList.toggle('is-dirty', dirty);
    }
    if (btn) btn.classList.toggle('is-dirty', dirty);
}

function updatePasswordStrength() {
    const pw = document.getElementById('newPassword')?.value || '';
    const confirmPw = document.getElementById('confirmPassword')?.value || '';
    const bar = document.getElementById('pwStrengthBar');
    const label = document.getElementById('pwStrengthLabel');
    const hint = document.getElementById('pwMatchHint');

    let score = 0;
    if (pw.length >= 8) score++;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;

    if (bar && label) {
        const levels = [
            { w: '0%', c: '#262626', t: '' },
            { w: '25%', c: '#5c3a21', t: 'Weak' },
            { w: '50%', c: '#5c3a21', t: 'Fair' },
            { w: '75%', c: '#7a4e2d', t: 'Good' },
            { w: '100%', c: '#96643f', t: 'Strong' },
        ];
        const lv = pw ? levels[Math.max(1, score)] : levels[0];
        bar.style.width = lv.w;
        bar.style.backgroundColor = lv.c;
        label.textContent = lv.t;
    }

    if (hint) {
        if (!confirmPw) {
            hint.textContent = '';
            hint.className = 'pw-match-hint';
        } else if (pw === confirmPw) {
            hint.textContent = 'Passwords match';
            hint.className = 'pw-match-hint ok';
        } else {
            hint.textContent = 'Passwords do not match';
            hint.className = 'pw-match-hint err';
        }
    }
}

function updateSettingsRailIndicator() {
    const indicator = document.getElementById('settingsRailIndicator');
    const active = document.querySelector('#settingsModal .settings-tab-btn.active');
    if (!indicator || !active) return;
    indicator.style.transform = `translateY(${active.offsetTop}px)`;
    indicator.style.height = `${active.offsetHeight}px`;
}

function bindSettingsDynamicUI() {
    if (settingsUiBound) return;
    settingsUiBound = true;

    ['profileName', 'profileEmail', 'profileOrg'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', () => {
            updateProfilePreview(
                document.getElementById('profileName')?.value,
                document.getElementById('profileEmail')?.value
            );
            syncProfileDirty();
        });
    });

    ['twoFactorToggle', 'blueprintPrivacyToggle', 'sessionTimeoutToggle'].forEach((id) => {
        document.getElementById(id)?.addEventListener('change', syncSecurityDirty);
    });

    ['newPassword', 'confirmPassword'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', () => {
            updatePasswordStrength();
            syncSecurityDirty();
        });
    });

    const tabs = ['profile', 'session', 'security'];
    const nav = document.querySelector('#settingsModal .settings-nav-tabs');
    nav?.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const activeBtn = document.querySelector('#settingsModal .settings-tab-btn.active');
        const idx = tabs.findIndex((t) => activeBtn?.id === `tabBtn${t[0].toUpperCase()}${t.slice(1)}`);
        if (idx < 0) return;
        e.preventDefault();
        const nextIdx = (idx + (e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length;
        switchSettingsTab(tabs[nextIdx]);
        document.getElementById(`tabBtn${tabs[nextIdx][0].toUpperCase()}${tabs[nextIdx].slice(1)}`)?.focus();
    });

    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const modal = document.getElementById('settingsModal');
            if (modal && modal.style.display === 'flex') closeModal('settingsModal');
        }
    });
    window.addEventListener('resize', updateSettingsRailIndicator);
}

function openSettingsModal(tabKey = 'profile') {
    closeMenuDropdown();
    bindSettingsDynamicUI();
    loadAdminProfileData();
    populateRealSessionInfo();
    const modal = document.getElementById('settingsModal');
    if (modal) modal.style.display = 'flex';
    switchSettingsTab(tabKey);
    profileBaseline = getProfileSnapshot();
    securityBaseline = getSecuritySnapshot();
    syncProfileDirty();
    syncSecurityDirty();
    updatePasswordStrength();
    requestAnimationFrame(updateSettingsRailIndicator);
}

function switchSettingsTab(tabKey) {
    const tabs = ['profile', 'session', 'security'];
    tabs.forEach(t => {
        const cap = t.charAt(0).toUpperCase() + t.slice(1);
        const btn = document.getElementById(`tabBtn${cap}`);
        const panel = document.getElementById(`panel${cap}`);
        if (btn) btn.classList.toggle('active', t === tabKey);
        if (panel) panel.classList.toggle('active', t === tabKey);
    });
    const title = document.getElementById('settingsSectionTitle');
    if (title) title.textContent = SETTINGS_TITLES[tabKey] || 'Settings';
    if (tabKey === 'session') populateRealSessionInfo();
    requestAnimationFrame(updateSettingsRailIndicator);
}

function saveProfile(event) {
    event.preventDefault();
    try {
        const newName = document.getElementById('profileName')?.value.trim();
        const newEmail = document.getElementById('profileEmail')?.value.trim();
        const newOrg = document.getElementById('profileOrg')?.value.trim();
        if (newName) {
            const session = JSON.parse(localStorage.getItem('ather_session') || '{}');
            if (session.user) {
                session.user.name = newName;
                if (newEmail) session.user.email = newEmail;
                localStorage.setItem('ather_session', JSON.stringify(session));
            }
        }
        saveAdminPrefs({ org: newOrg || 'Aether3D' });
        recordAdminActivity('Updated profile', newName ? `Display name: ${newName}` : '');
        loadAdminProfileData();
        profileBaseline = getProfileSnapshot();
        syncProfileDirty();
        showAdminToast('Profile saved.', 'success');
    } catch (e) {
        showAdminToast('Failed to save profile changes.', 'error');
    }
}

function saveSecurityPrivacy(event) {
    event.preventDefault();
    const newPw = document.getElementById('newPassword')?.value || '';
    const confirmPw = document.getElementById('confirmPassword')?.value || '';
    if (newPw && newPw !== confirmPw) {
        showAdminToast('Passwords do not match.', 'error');
        return;
    }
    if (newPw && newPw.length < 8) {
        showAdminToast('New password must be at least 8 characters.', 'error');
        return;
    }
    saveAdminPrefs({
        twoFactor: !!document.getElementById('twoFactorToggle')?.checked,
        blueprintPrivacy: !!document.getElementById('blueprintPrivacyToggle')?.checked,
        sessionTimeout: !!document.getElementById('sessionTimeoutToggle')?.checked,
    });
    const pwChanged = Boolean(newPw);
    if (document.getElementById('currentPassword')) document.getElementById('currentPassword').value = '';
    if (document.getElementById('newPassword')) document.getElementById('newPassword').value = '';
    if (document.getElementById('confirmPassword')) document.getElementById('confirmPassword').value = '';
    updatePasswordStrength();
    securityBaseline = getSecuritySnapshot();
    syncSecurityDirty();
    recordAdminActivity('Updated security preferences', pwChanged ? 'Password form submitted locally' : 'Toggles saved');
    showAdminToast('Security preferences saved.', 'success');
}

function clearSessionLogs() {
    localStorage.removeItem(ADMIN_ACTIVITY_KEY);
    renderAdminActivity();
}

async function logoutAdmin() {
    if (confirm('Are you sure you want to end your administrator session and log out?')) {
        try {
            await fetch('/api/users/logout', {
                method: 'POST',
                credentials: 'same-origin',
                headers: adminHeaders(),
            });
        } catch (e) { /* proceed with local redirect */ }
        localStorage.removeItem('ather_session');
        window.location.href = '/Login/login.html';
    }
}

// Close modals when clicking outside content box
window.addEventListener('click', (e) => {
    const settingsModal = document.getElementById('settingsModal');
    const requestDetailsModal = document.getElementById('requestDetailsModal');
    if (e.target === settingsModal) closeModal('settingsModal');
    if (e.target === requestDetailsModal) closeModal('requestDetailsModal');
});

// --- Queue Project Request Management Logic ---

// Function handle queue item decisions (Accept / Reject) - persists to backend
async function handleQueueAction(buttonElement, decision) {
    const row = buttonElement.closest('tr');
    const statusCell = row.querySelector('.status-badge');
    const actionsCell = row.querySelector('.queue-actions') || buttonElement.parentElement;
    const mongoId = row.getAttribute('data-mongo-id');

    const newStatus = decision === 'accept' ? 'Accepted' : 'Rejected';

    // Disable buttons while updating
    const buttons = row.querySelectorAll('button');
    buttons.forEach(b => b.disabled = true);

    // Update backend first (if this row came from the database)
    if (mongoId) {
        try {
            const response = await fetch(`/api/requests/${mongoId}/status`, {
                method:  'PATCH',
                credentials: 'same-origin',
                headers: adminHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ status: newStatus }),
            });

            const data = await response.json();
            if (!data.success) {
                // Show inline error without blocking alert()
                console.error('Status update failed:', data.message);
                const toast = document.createElement('div');
                toast.textContent = 'Could not update status: ' + (data.message || 'Server error');
                toast.style.cssText = 'position:fixed;bottom:20px;right:20px;background:#DC2626;color:#fff;padding:12px 18px;border-radius:8px;z-index:9999;font-family:Montserrat,sans-serif';
                document.body.appendChild(toast);
                setTimeout(() => toast.remove(), 4000);
                buttons.forEach(b => b.disabled = false);
                return;
            }
        } catch (error) {
            console.error('Status update error:', error);
            buttons.forEach(b => b.disabled = false);
            return;
        }
    }

    if (decision === 'accept') {
        statusCell.className = 'status-badge accepted';
        statusCell.innerHTML = '<span>Accepted</span>';
        actionsCell.innerHTML = `<span class="action-status-approved">Approved</span> <button class="btn-deliver btn-sm" onclick="openDeliverModelByRequest('${mongoId}')">Deliver Model</button>`;
        loadRequestsFromServer();
        loadAdminOrders();
    } else if (decision === 'reject') {
        statusCell.className = 'status-badge rejected';
        statusCell.innerHTML = '<span>Rejected</span>';
        actionsCell.innerHTML = '<span class="action-status-declined">Declined</span>';
        loadRequestsFromServer();
    }
}

// Helper to get downloadable/viewable URL for uploaded client files
function getClientFileUrl(filePath) {
    if (!filePath) return '';
    const filename = filePath.split(/[/\\]/).pop();
    return `/uploads/${encodeURIComponent(filename)}`;
}

// Helper to determine the appropriate font-awesome icon for files
function getFileIconClass(fileName) {
    if (!fileName) return 'fa-file';
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.pdf')) return 'fa-file-pdf';
    if (lower.endsWith('.glb') || lower.endsWith('.gltf') || lower.endsWith('.obj') || lower.endsWith('.fbx')) return 'fa-cube';
    if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp')) return 'fa-file-image';
    if (lower.endsWith('.zip') || lower.endsWith('.rar')) return 'fa-file-zipper';
    return 'fa-file-lines';
}

function escapeHtml(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Utility function to dynamically inject a request row into the 6-column compact queue table
function addSampleRequestToQueue(requestId, clientName, customDescription, category, date, status = 'Pending', mongoId = null, email = '', fileName = '', filePath = '', secondaryReqCode = '') {
    const tbody = document.getElementById('queueTableBody');
    const emptyRow = document.getElementById('emptyQueueRow');
    if (emptyRow) emptyRow.remove();

    const newRow = document.createElement('tr');
    if (mongoId) newRow.setAttribute('data-mongo-id', mongoId);

    const statusClass = status.toLowerCase();
    let actionsHtml = `
        <div class="queue-actions">
            <button class="btn btn-details btn-sm" onclick="openRequestDetails('${mongoId}')" title="View Full Details">Details</button>
            <button class="btn btn-accept btn-sm" onclick="handleQueueAction(this, 'accept')">Accept</button>
            <button class="btn btn-reject btn-sm" onclick="handleQueueAction(this, 'reject')">Reject</button>
        </div>
    `;
    if (status === 'Delivered') {
        actionsHtml = `
            <div class="queue-actions">
                <button class="btn btn-details btn-sm" onclick="openRequestDetails('${mongoId}')" title="View Full Details">Details</button>
                <button class="btn-deliver btn-sm" onclick="openDeliverModelByRequest('${mongoId}')" title="Update delivered 3D model">Update</button>
            </div>
        `;
    } else if (['Accepted', 'InProgress', 'Completed'].includes(status)) {
        actionsHtml = `
            <div class="queue-actions">
                <button class="btn btn-details btn-sm" onclick="openRequestDetails('${mongoId}')" title="View Full Details">Details</button>
                <button class="btn-deliver btn-sm" onclick="openDeliverModelByRequest('${mongoId}')" title="Deliver 3D model to customer">Deliver Model</button>
            </div>
        `;
    } else if (status === 'Rejected') {
        actionsHtml = `
            <div class="queue-actions">
                <button class="btn btn-details btn-sm" onclick="openRequestDetails('${mongoId}')" title="View Full Details">Details</button>
                <span class="action-status-declined">Declined</span>
            </div>
        `;
    }

    let fileBadgeHtml = '';
    if (fileName && filePath) {
        const fileUrl = getClientFileUrl(filePath);
        const shortName = fileName.length > 18 ? fileName.slice(0, 15) + '...' : fileName;
        fileBadgeHtml = `
            <a href="${fileUrl}" target="_blank" class="client-file-btn" download="${escapeHtml(fileName)}" title="Download ${escapeHtml(fileName)}">
                <span class="file-name-text">${escapeHtml(shortName)}</span>
            </a>
        `;
    }

    const truncatedDesc = customDescription && customDescription.length > 68
        ? customDescription.slice(0, 65) + '...'
        : (customDescription || 'No description provided');

    const subCodeHtml = secondaryReqCode && secondaryReqCode !== requestId
        ? `<span class="order-sub-code">${escapeHtml(secondaryReqCode)}</span>`
        : '';

    newRow.innerHTML = `
        <td><span class="request-id-badge">${escapeHtml(requestId)}</span>${subCodeHtml}</td>
        <td>
            <div class="client-name-cell" title="${escapeHtml(email || clientName)}">
                <div class="client-info">
                    <span class="client-name">${escapeHtml(clientName)}</span>
                    ${email ? `<span class="client-email">${escapeHtml(email)}</span>` : ''}
                </div>
            </div>
        </td>
        <td class="req-summary-cell">
            <div class="custom-desc-preview" onclick="openRequestDetails('${mongoId}')" title="${escapeHtml(customDescription)}">
                <span>${escapeHtml(truncatedDesc)}</span>
            </div>
            <div class="req-summary-meta">
                <span class="req-platform-sub">${escapeHtml(category)}</span>
                ${fileBadgeHtml}
            </div>
        </td>
        <td class="date-cell">${escapeHtml(date)}</td>
        <td class="status-cell"><span class="status-badge ${statusClass}"><span>${escapeHtml(status)}</span></span></td>
        <td class="actions-cell">${actionsHtml}</td>
    `;
    tbody.appendChild(newRow);
}

// Global store for fetched requests to populate detail view
window.allProjectRequests = [];

// --- Open Request Details Modal with Custom Description & Client Sent File ---
function openRequestDetails(mongoId) {
    if (!window.allProjectRequests) return;
    const req = window.allProjectRequests.find(r => r._id === mongoId);
    if (!req) return;

    const shortId = req.orderId || req.requestCode || (req._id ? req._id.slice(-6).toUpperCase() : 'REQ');
    const category = PLATFORM_LABELS[req.targetPlatform] || req.targetPlatform || 'General';
    const date = req.createdAt ? new Date(req.createdAt).toLocaleString() : 'Recent';
    const status = req.status || 'Pending';
    const statusClass = status.toLowerCase();

    // Populate Meta Cards
    document.getElementById('detailRequestId').innerText = `#${shortId}`;
    
    document.getElementById('detailStatusBadge').innerHTML = `<span class="status-badge ${statusClass}"><span>${escapeHtml(status)}</span></span>`;

    document.getElementById('detailClientName').innerText = req.fullName || 'Client';
    document.getElementById('detailClientEmail').innerHTML = req.workEmail 
        ? `<a href="mailto:${escapeHtml(req.workEmail)}" style="color: var(--primary-purple); text-decoration: none;">${escapeHtml(req.workEmail)}</a>`
        : 'Not provided';
    document.getElementById('detailPlatform').innerText = category;
    document.getElementById('detailDate').innerText = date;

    // Populate Client Custom Description
    const descBox = document.getElementById('detailDescriptionText');
    if (descBox) {
        descBox.innerText = req.specifications || 'No custom description provided by client.';
    }

    // Populate Client Sent File & Delivered Model
    const fileContainer = document.getElementById('detailFileContainer');
    if (fileContainer) {
        let html = '';
        if (req.fileName && req.fileKey) {
            const fileUrl = getClientFileUrl(req.fileKey);
            html += `
                <div class="file-preview-card">
                    <div class="file-info-box">
                        <span class="file-title" title="${escapeHtml(req.fileName)}">${escapeHtml(req.fileName)}</span>
                        <span class="file-subtitle">Client Reference / Blueprint File</span>
                    </div>
                    <a href="${fileUrl}" target="_blank" class="btn btn-primary btn-sm btn-download-file" download="${escapeHtml(req.fileName)}">Open / Download</a>
                </div>
            `;
        } else {
            html += `
                <div class="no-file-alert">
                    <span>No reference file attached by client for this project request.</span>
                </div>
            `;
        }

        if (req.delivery && (req.delivery.fileName || req.delivery.externalUrl)) {
            html += `
                <div class="file-preview-card" style="margin-top:0.75rem;border-color:#7dd3fc;background:#f0f9ff;">
                    <div class="file-info-box">
                        <span class="file-title">${escapeHtml(req.delivery.fileName || 'External Model Link')}</span>
                        <span class="file-subtitle">Delivered to customer (${escapeHtml(req.orderId || req.requestCode || '')})${req.delivery.note ? ' — ' + escapeHtml(req.delivery.note) : ''}</span>
                    </div>
                    ${req.delivery.fileId ? `<button type="button" class="btn btn-primary btn-sm" onclick="downloadAdminDelivery('${escapeHtml(req.orderId || req._id)}', '${escapeHtml(req.delivery.fileName || 'model')}')">Download</button>` : ''}
                </div>
            `;
        }
        fileContainer.innerHTML = html;
    }

    // Modal Footer Actions
    const modalFooter = document.getElementById('detailModalFooter');
    if (modalFooter) {
        if (status === 'Pending') {
            modalFooter.innerHTML = `
                <button type="button" class="btn btn-outline btn-sm" onclick="closeModal('requestDetailsModal')">Close</button>
                <button type="button" class="btn btn-reject btn-sm" onclick="handleModalDecision('${mongoId}', 'reject')">Reject Request</button>
                <button type="button" class="btn btn-accept btn-sm" onclick="handleModalDecision('${mongoId}', 'accept')">Accept Request</button>
                <button type="button" class="btn-deliver btn-sm" onclick="closeModal('requestDetailsModal'); openDeliverModelByRequest('${mongoId}')">Deliver Model</button>
            `;
        } else if (status !== 'Rejected') {
            modalFooter.innerHTML = `
                <button type="button" class="btn btn-outline btn-sm" onclick="closeModal('requestDetailsModal')">Close</button>
                <button type="button" class="btn-deliver btn-sm" onclick="closeModal('requestDetailsModal'); openDeliverModelByRequest('${mongoId}')">${status === 'Delivered' ? 'Update Delivered Model' : 'Deliver Model to Customer'}</button>
            `;
        } else {
            modalFooter.innerHTML = `
                <button type="button" class="btn btn-outline btn-sm" onclick="closeModal('requestDetailsModal')">Close</button>
            `;
        }
    }

    openModal('requestDetailsModal');
}

// Handle Decision from inside the Modal
async function handleModalDecision(mongoId, decision) {
    const row = document.querySelector(`tr[data-mongo-id="${mongoId}"]`);
    if (row) {
        const actionBtn = row.querySelector(decision === 'accept' ? '.btn-accept' : '.btn-reject');
        if (actionBtn) {
            await handleQueueAction(actionBtn, decision);
        }
    }

    // Update in-memory record
    const req = window.allProjectRequests?.find(r => r._id === mongoId);
    if (req) {
        req.status = decision === 'accept' ? 'Accepted' : 'Rejected';
    }

    closeModal('requestDetailsModal');
}

// --- Fetch real requests from the backend and populate the queue table ---
const PLATFORM_LABELS = {
    'meta-quest': 'Meta Quest / PC VR',
    'apple-vision': 'Apple Vision Pro',
    'mobile-ar': 'Mobile AR',
    'webxr': 'WebXR',
    'other': 'Multiple / Unsure',
};

const opsState = {
    activeTab: 'requests',
    reqStatus: 'all',
    orderStatus: 'all',
    query: '',
    showAllRequests: false,
    showAllOrders: false,
    pageSize: 6,
};

function updateOpsKpis() {
    const reqs = window.allProjectRequests || [];
    const orders = window.allAdminOrders || [];

    const setVal = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(v);
    };

    setVal('kpiTotalRequests', reqs.length);
    setVal('kpiPendingRequests', reqs.filter(r => r.status === 'Pending').length);
    setVal('kpiAwaitingDelivery', orders.filter(o => ['Placed', 'Processing', 'Completed'].includes(o.status)).length);
    setVal('kpiDeliveredModels', orders.filter(o => o.status === 'Delivered').length);

    setVal('queueCounter', reqs.length);
    setVal('adminOrdersCounter', orders.length);
}

function switchAdminOpsTab(tab) {
    opsState.activeTab = tab === 'orders' ? 'orders' : 'requests';
    document.getElementById('opsTabRequests')?.classList.toggle('active', opsState.activeTab === 'requests');
    document.getElementById('opsTabOrders')?.classList.toggle('active', opsState.activeTab === 'orders');

    const reqPanel = document.getElementById('opsPanelRequests');
    const ordPanel = document.getElementById('opsPanelOrders');
    if (reqPanel) {
        reqPanel.style.display = opsState.activeTab === 'requests' ? 'block' : 'none';
        reqPanel.classList.toggle('active', opsState.activeTab === 'requests');
    }
    if (ordPanel) {
        ordPanel.style.display = opsState.activeTab === 'orders' ? 'block' : 'none';
        ordPanel.classList.toggle('active', opsState.activeTab === 'orders');
    }

    renderOpsHub();
}

function quickFilterOps(tab, status) {
    if (tab === 'orders') {
        opsState.orderStatus = status || 'all';
    } else {
        opsState.reqStatus = status || 'all';
    }
    switchAdminOpsTab(tab);
}

function onOpsSearchInput(val) {
    opsState.query = (val || '').trim().toLowerCase();
    renderOpsHub();
}

function setOpsStatusFilter(status) {
    if (opsState.activeTab === 'orders') {
        opsState.orderStatus = status;
    } else {
        opsState.reqStatus = status;
    }
    renderOpsHub();
}

function toggleOpsShowAll(tab) {
    if (tab === 'orders') opsState.showAllOrders = !opsState.showAllOrders;
    else opsState.showAllRequests = !opsState.showAllRequests;
    renderOpsHub();
}

function renderOpsStatusChips() {
    const container = document.getElementById('opsStatusChips');
    if (!container) return;

    const reqs = window.allProjectRequests || [];
    const orders = window.allAdminOrders || [];

    if (opsState.activeTab === 'requests') {
        const statuses = [
            { key: 'all', label: 'All', count: reqs.length },
            { key: 'Pending', label: 'Pending', count: reqs.filter(r => r.status === 'Pending').length },
            { key: 'Accepted', label: 'Accepted', count: reqs.filter(r => r.status === 'Accepted').length },
            { key: 'Delivered', label: 'Delivered', count: reqs.filter(r => r.status === 'Delivered').length },
            { key: 'Rejected', label: 'Rejected', count: reqs.filter(r => r.status === 'Rejected').length },
        ];
        container.innerHTML = statuses.map(s => `
            <button type="button" class="ops-chip ${opsState.reqStatus === s.key ? 'active' : ''}" onclick="setOpsStatusFilter('${s.key}')">
                ${escapeHtml(s.label)} <span>(${s.count})</span>
            </button>
        `).join('');
    } else {
        const statuses = [
            { key: 'all', label: 'All', count: orders.length },
            { key: 'active', label: 'Awaiting Delivery', count: orders.filter(o => ['Placed', 'Processing', 'Completed'].includes(o.status)).length },
            { key: 'Delivered', label: 'Delivered', count: orders.filter(o => o.status === 'Delivered').length },
            { key: 'Cancelled', label: 'Cancelled', count: orders.filter(o => o.status === 'Cancelled').length },
        ];
        container.innerHTML = statuses.map(s => `
            <button type="button" class="ops-chip ${opsState.orderStatus === s.key ? 'active' : ''}" onclick="setOpsStatusFilter('${s.key}')">
                ${escapeHtml(s.label)} <span>(${s.count})</span>
            </button>
        `).join('');
    }
}

function renderOpsHub() {
    updateOpsKpis();
    renderOpsStatusChips();
    if (opsState.activeTab === 'requests') {
        renderFilteredRequests();
    } else {
        renderFilteredOrders();
    }
}

function refreshOpsHub() {
    loadRequestsFromServer();
    loadAdminOrders();
}

function renderFilteredRequests() {
    const tbody = document.getElementById('queueTableBody');
    const pagBar = document.getElementById('requestsPaginationBar');
    const metaEl = document.getElementById('opsShowingMeta');
    if (!tbody) return;

    const allReqs = window.allProjectRequests || [];
    const filtered = allReqs.filter(r => {
        if (opsState.reqStatus !== 'all' && r.status !== opsState.reqStatus) return false;
        if (!opsState.query) return true;
        const hay = `${r.orderId || ''} ${r.requestCode || ''} ${r.fullName || ''} ${r.workEmail || ''} ${r.targetPlatform || ''} ${r.specifications || ''}`.toLowerCase();
        return hay.includes(opsState.query);
    });

    const visible = opsState.showAllRequests ? filtered : filtered.slice(0, opsState.pageSize);
    if (metaEl) metaEl.textContent = `Showing ${visible.length} of ${filtered.length} request${filtered.length === 1 ? '' : 's'}`;

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr id="emptyQueueRow">
                <td colspan="6" class="empty-queue-row">
                    <div class="empty-queue-content">
                        <i class="fa-regular fa-folder-open"></i>
                        <span>No requests match the current filter.</span>
                    </div>
                </td>
            </tr>`;
        if (pagBar) pagBar.innerHTML = '';
        return;
    }

    tbody.innerHTML = '';
    visible.forEach(req => {
        const shortId = req.orderId || req.requestCode || (req._id ? req._id.slice(-6).toUpperCase() : 'REQ');
        const category = PLATFORM_LABELS[req.targetPlatform] || req.targetPlatform || 'General';
        const date = req.createdAt ? new Date(req.createdAt).toLocaleDateString() : 'Recent';

        addSampleRequestToQueue(
            shortId,
            req.fullName || 'Client',
            req.specifications || '',
            category,
            date,
            req.status || 'Pending',
            req._id,
            req.workEmail || '',
            req.fileName || '',
            req.fileKey || '',
            req.orderId && req.requestCode ? req.requestCode : ''
        );
    });

    if (pagBar) {
        if (filtered.length > opsState.pageSize) {
            pagBar.innerHTML = `
                <button type="button" class="btn btn-outline btn-sm" onclick="toggleOpsShowAll('requests')">
                    ${opsState.showAllRequests ? `Show Compact (${opsState.pageSize})` : `Show All Requests (${filtered.length})`}
                </button>`;
        } else {
            pagBar.innerHTML = '';
        }
    }
}

async function loadRequestsFromServer() {
    const tbody = document.getElementById('queueTableBody');
    if (tbody && !(window.allProjectRequests || []).length) {
        tbody.innerHTML = `
            <tr><td colspan="6" class="empty-queue-row">
                <div class="empty-queue-content">
                    <i class="fa-solid fa-spinner fa-spin"></i>
                    <span>Loading incoming requests...</span>
                </div>
            </td></tr>`;
    }

    try {
        const response = await fetch('/api/requests?limit=100', {
            credentials: 'same-origin',
        });

        if (response.status === 401 || response.status === 403) {
            localStorage.removeItem('ather_session');
            if (tbody) tbody.innerHTML = `
                <tr><td colspan="6" class="empty-queue-row">
                    <div class="empty-queue-content">
                        <i class="fa-solid fa-lock"></i>
                        <span>Session expired. <a href="/Login/login.html" style="color:var(--primary-purple)">Please log in again.</a></span>
                    </div>
                </td></tr>`;
            setTimeout(() => window.location.replace('/Login/login.html'), 2500);
            return;
        }

        const data = await response.json();
        const rawReqs = (data.success && Array.isArray(data.requests)) ? data.requests : [];
        window.allProjectRequests = [...rawReqs].sort((a, b) =>
            (new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()) ||
            String(b._id || '').localeCompare(String(a._id || ''))
        );
        renderOpsHub();
    } catch (error) {
        console.error('Could not load requests from server:', error);
    }
}

const CATEGORY_FILTER_MAP = {
    '3D Model': '3d',
    '2D Model': '2d',
    'AR': 'ar',
    'VR': 'vr',
    'Environment': 'environment',
};

async function uploadMediaToGridFs(file) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/media/upload', {
        method: 'POST',
        credentials: 'same-origin',
        headers: adminHeaders(),
        body: fd,
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
        throw new Error(data.message || 'Media upload failed');
    }
    return data.file;
}

async function publishCatalogAsset({ title, category, description, price, format, mediaFile, posterFile, submitBtn, onSuccess }) {
    const session = JSON.parse(localStorage.getItem('ather_session') || '{}');
    if (!session.user) {
        showAdminToast('Session expired. Please log in again.', 'error');
        return;
    }
    if (!mediaFile) {
        showAdminToast('Please choose an image, video, or .glb file.', 'error');
        return;
    }

    const origHtml = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading to server...';

    try {
        const uploadedMedia = await uploadMediaToGridFs(mediaFile);
        let thumbnailUrl = '';
        let thumbnailFileId = '';

        if (posterFile) {
            const uploadedPoster = await uploadMediaToGridFs(posterFile);
            thumbnailUrl = uploadedPoster.url;
            thumbnailFileId = uploadedPoster.id;
        } else if (uploadedMedia.kind === 'image') {
            thumbnailUrl = uploadedMedia.url;
        }

        const prodRes = await fetch('/api/products', {
            method: 'POST',
            credentials: 'same-origin',
            headers: adminHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
                title,
                category,
                description,
                price,
                format,
                previewUrl: uploadedMedia.url,
                thumbnailUrl,
                mediaType: uploadedMedia.kind,
                mediaFileId: uploadedMedia.id,
                thumbnailFileId,
                status: 'published',
            }),
        });
        const prodData = await prodRes.json();
        if (!prodRes.ok || !prodData.success) {
            throw new Error(prodData.message || 'Failed to publish');
        }

        if (onSuccess) onSuccess();
        showAdminToast(`"${title}" saved to server & published!`, 'success');
        await loadPublishedModelsFromServer();
    } catch (err) {
        showAdminToast(err.message || 'Upload failed.', 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
    }
}

function syncUploadModalLabels(category) {
    const isEnv = category === 'Environment';
    const heading = document.getElementById('uploadModelModalTitle');
    const titleLabel = document.getElementById('uploadModelTitleLabel');
    const titleInput = document.getElementById('uploadModelTitle');
    const submitBtn = document.getElementById('uploadModelSubmitBtn');

    if (heading) heading.textContent = isEnv ? 'Upload Environment to Server' : 'Upload Model Media to Server';
    if (titleLabel) titleLabel.textContent = isEnv ? 'Environment Title' : 'Model Title';
    if (titleInput) {
        titleInput.placeholder = isEnv
            ? 'e.g. Futuristic VR Showroom Environment'
            : 'e.g. Sci-Fi Rover 3D Showcase';
    }
    if (submitBtn && !submitBtn.disabled) {
        submitBtn.textContent = isEnv ? 'Upload & Publish Environment' : 'Upload & Publish';
    }
}

function openUploadModelModal(defaultCategory = '3D Model') {
    const sel = document.getElementById('uploadModelCategory');
    if (sel) sel.value = defaultCategory;
    syncUploadModalLabels(defaultCategory);
    openModal('uploadModelModal');
}

async function handlePublishModel(event) {
    event.preventDefault();
    const formatRaw = document.getElementById('uploadModelFormat')?.value || '';
    await publishCatalogAsset({
        title: document.getElementById('uploadModelTitle')?.value?.trim(),
        category: document.getElementById('uploadModelCategory')?.value || '3D Model',
        description: document.getElementById('uploadModelDescription')?.value?.trim() || '',
        price: Number(document.getElementById('uploadModelPrice')?.value || 0),
        format: formatRaw.split(',').map(s => s.trim()).filter(Boolean),
        mediaFile: document.getElementById('uploadMediaFile')?.files?.[0],
        posterFile: document.getElementById('uploadPosterFile')?.files?.[0],
        submitBtn: document.getElementById('uploadModelSubmitBtn'),
        onSuccess: () => {
            document.getElementById('uploadModelForm')?.reset();
            closeModal('uploadModelModal');
        },
    });
}

async function deletePublishedModel(productId) {
    if (!confirm('Delete this published item and its media from server?')) return;
    try {
        const res = await fetch(`/api/products/${encodeURIComponent(productId)}`, {
            method: 'DELETE',
            credentials: 'same-origin',
            headers: adminHeaders(),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Failed to delete model');
        }
        showAdminToast('Model and server media deleted.', 'info');
        await loadPublishedModelsFromServer();
    } catch (err) {
        showAdminToast(err.message || 'Delete failed.', 'error');
    }
}

const MODEL_VIEWER_URL = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@4.4.0/dist/model-viewer.min.js';
let adminModelViewerLoading = null;

function ensureAdminModelViewer() {
    if (customElements.get('model-viewer')) return Promise.resolve();
    if (!adminModelViewerLoading) {
        adminModelViewerLoading = import(MODEL_VIEWER_URL).catch(err => {
            adminModelViewerLoading = null;
            console.warn('Could not load model-viewer:', err);
        });
    }
    return adminModelViewerLoading;
}

function isGlbMediaUrl(url) {
    return /\.glb(\?.*)?$/i.test(url || '');
}

function buildAdminModelHtml(mediaUrl, customThumbnailUrl, title) {
    ensureAdminModelViewer();
    const hasCustomPoster = Boolean(customThumbnailUrl && String(customThumbnailUrl).trim());
    const posterAttr = hasCustomPoster ? ` poster="${escapeHtml(customThumbnailUrl)}"` : '';
    return `<model-viewer src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(title || '3D Model')}" camera-controls auto-rotate shadow-intensity="1" interaction-prompt="none"${posterAttr}></model-viewer>`;
}

function buildAdminVideoHtml(mediaUrl, customThumbnailUrl) {
    const hasCustomPoster = Boolean(customThumbnailUrl && String(customThumbnailUrl).trim());
    const posterAttr = hasCustomPoster ? ` poster="${escapeHtml(customThumbnailUrl)}"` : '';
    const srcWithFrame = hasCustomPoster ? mediaUrl : `${mediaUrl}#t=0.5`;
    return `<video muted loop playsinline controls preload="auto"${posterAttr} src="${escapeHtml(srcWithFrame)}"></video>`;
}

function buildAdminProductCard(p) {
    const card = document.createElement('div');
    card.className = 'asset-card';
    card.setAttribute('data-mongo-product', 'true');
    card.setAttribute('data-category', CATEGORY_FILTER_MAP[p.category] || '3d');

    const mediaUrl = p.previewUrl || p.thumbnailUrl || '../../Assets/Model_1.PNG';
    const isModel = p.mediaType === 'model' || isGlbMediaUrl(mediaUrl);
    const isVideo = !isModel && p.mediaType === 'video';
    const mediaHtml = isModel
        ? buildAdminModelHtml(mediaUrl, p.thumbnailUrl, p.title)
        : isVideo
            ? buildAdminVideoHtml(mediaUrl, p.thumbnailUrl)
            : `<img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(p.title)}">`;
    const tagsHtml = (Array.isArray(p.format) && p.format.length ? p.format : [p.category || 'Server'])
        .map(t => `<span class="tag">${escapeHtml(t)}</span>`)
        .join('');

    card.innerHTML = `
        <div class="asset-preview">
            ${mediaHtml}
            <div class="asset-badge">${escapeHtml(p.category || '3D Model')}</div>
        </div>
        <div class="asset-details">
            <h4>${escapeHtml(p.title)}</h4>
            <div class="asset-tags">${tagsHtml}</div>
            <div class="asset-footer">
                <span class="asset-price">${p.price > 0 ? '₹' + escapeHtml(p.price) : 'Server'}</span>
                <button type="button" class="btn btn-reject btn-sm" onclick="deletePublishedModel('${escapeHtml(p._id)}')">Delete</button>
            </div>
        </div>
    `;
    return card;
}

async function loadPublishedModelsFromServer() {
    const grid = document.getElementById('assetGridContainer');
    if (!grid) return;

    try {
        const res = await fetch('/api/products?limit=50');
        const data = await res.json();
        if (!res.ok || !data.success) return;

        const products = data.products || [];
        const catalogItems = products.filter(p => p.category !== 'Latest Work');

        grid.querySelectorAll('[data-mongo-product="true"]').forEach(el => el.remove());
        for (let i = catalogItems.length - 1; i >= 0; i--) {
            grid.prepend(buildAdminProductCard(catalogItems[i]));
        }
    } catch (err) {
        console.warn('Could not load published models:', err.message);
    }
}

// --- Customer Orders & Private Model Delivery ---
window.allAdminOrders = [];

function openDeliverModelModal(prefill = null) {
    const form = document.getElementById('deliverModelForm');
    if (form) form.reset();

    const targetInput = document.getElementById('deliverTargetId');
    const summaryEl = document.getElementById('deliverTargetSummary');
    const noteInput = document.getElementById('deliverNote');
    const extInput = document.getElementById('deliverExternalUrl');

    if (prefill && prefill.targetId) {
        if (targetInput) targetInput.value = prefill.targetId;
        if (noteInput && prefill.note) noteInput.value = prefill.note;
        if (extInput && prefill.externalUrl) extInput.value = prefill.externalUrl;
        if (summaryEl) {
            summaryEl.style.display = 'block';
            summaryEl.innerHTML = `
                <strong>Delivering to:</strong> ${escapeHtml(prefill.customerName || 'Customer')}
                ${prefill.customerEmail ? `(${escapeHtml(prefill.customerEmail)})` : ''}<br>
                <span><strong>Item / Platform:</strong> ${escapeHtml(prefill.itemLabel || '3D Model')}</span>
            `;
        }
    } else if (summaryEl) {
        summaryEl.style.display = 'none';
        summaryEl.innerHTML = '';
    }

    openModal('deliverModelModal');
}

function openDeliverModelByRequest(mongoId) {
    const req = (window.allProjectRequests || []).find(r => r._id === mongoId);
    if (!req) return;
    openDeliverModelModal({
        targetId: req.orderId || req.requestCode || req._id,
        customerName: req.fullName || req.user?.name || 'Customer',
        customerEmail: req.workEmail || req.user?.email || '',
        itemLabel: `${req.targetPlatform || 'Custom Request'} (${req.requestCode || req._id})`,
        note: req.delivery?.note || req.adminNote || '',
        externalUrl: req.delivery?.externalUrl || '',
    });
}

function openDeliverModelByOrder(orderMongoId) {
    const order = (window.allAdminOrders || []).find(o => o._id === orderMongoId);
    if (!order) return;
    openDeliverModelModal({
        targetId: order.orderId || order._id,
        customerName: order.user?.name || 'Customer',
        customerEmail: order.user?.email || '',
        itemLabel: `${order.title}${order.request?.requestCode ? ' · ' + order.request.requestCode : ''}`,
        note: order.delivery?.note || '',
        externalUrl: order.delivery?.externalUrl || '',
    });
}

async function handleDeliverModelSubmit(event) {
    event.preventDefault();
    const targetId = document.getElementById('deliverTargetId')?.value?.trim();
    const modelFile = document.getElementById('deliverModelFile')?.files?.[0];
    const externalUrl = document.getElementById('deliverExternalUrl')?.value?.trim() || '';
    const deliveryNote = document.getElementById('deliverNote')?.value?.trim() || '';
    const submitBtn = document.getElementById('deliverModelSubmitBtn');

    if (!targetId) {
        showAdminToast('Please enter an Order ID or Request ID.', 'error');
        return;
    }
    if (!modelFile && !externalUrl) {
        showAdminToast('Select a 3D model file or enter an external download link.', 'error');
        return;
    }

    const session = JSON.parse(localStorage.getItem('ather_session') || '{}');
    if (!session.user) {
        showAdminToast('Session expired. Please log in again.', 'error');
        return;
    }

    const origHtml = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Delivering...';

    try {
        const fd = new FormData();
        if (modelFile) fd.append('modelFile', modelFile);
        if (externalUrl) fd.append('externalUrl', externalUrl);
        if (deliveryNote) fd.append('deliveryNote', deliveryNote);

        const res = await fetch(`/api/orders/${encodeURIComponent(targetId)}/deliver`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: adminHeaders(),
            body: fd,
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Delivery failed');
        }

        closeModal('deliverModelModal');
        showAdminToast(data.message || `Model delivered to ${targetId}!`, 'success');
        await Promise.all([loadRequestsFromServer(), loadAdminOrders()]);
    } catch (err) {
        showAdminToast(err.message || 'Could not deliver model.', 'error');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
    }
}

async function downloadAdminDelivery(identifier, fileName) {
    try {
        const res = await fetch(`/api/orders/${encodeURIComponent(identifier)}/delivery/download`, {
            credentials: 'same-origin',
        });
        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.message || 'Download failed');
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
    } catch (err) {
        showAdminToast(err.message || 'Could not download file.', 'error');
    }
}

function renderFilteredOrders() {
    const tbody = document.getElementById('adminOrdersTableBody');
    const pagBar = document.getElementById('ordersPaginationBar');
    const metaEl = document.getElementById('opsShowingMeta');
    if (!tbody) return;

    const orders = window.allAdminOrders || [];
    const filtered = orders.filter(o => {
        if (opsState.orderStatus === 'active') {
            if (!['Placed', 'Processing', 'Completed'].includes(o.status)) return false;
        } else if (opsState.orderStatus !== 'all' && o.status !== opsState.orderStatus) {
            return false;
        }
        if (!opsState.query) return true;
        const hay = `${o.orderId || ''} ${o.request?.requestCode || ''} ${o.user?.name || ''} ${o.user?.email || ''} ${o.title || ''} ${o.targetPlatform || ''}`.toLowerCase();
        return hay.includes(opsState.query);
    });

    const visible = opsState.showAllOrders ? filtered : filtered.slice(0, opsState.pageSize);
    if (metaEl && opsState.activeTab === 'orders') {
        metaEl.textContent = `Showing ${visible.length} of ${filtered.length} order${filtered.length === 1 ? '' : 's'}`;
    }

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="empty-queue-row">
                    <div class="empty-queue-content">
                        <span>No customer orders match your current filter.</span>
                    </div>
                </td>
            </tr>`;
        if (pagBar) pagBar.innerHTML = '';
        return;
    }

    tbody.innerHTML = visible.map(o => {
        const statusClass = (o.status || 'Placed').toLowerCase();
        const reqCode = o.request?.requestCode ? `<span class="order-sub-code">${escapeHtml(o.request.requestCode)}</span>` : '';
        const custName = o.user?.name || 'Customer';
        const custEmail = o.user?.email || '';
        const hasFile = Boolean(o.delivery?.fileId && o.delivery?.fileName);
        const hasLink = Boolean(o.delivery?.externalUrl && /^https?:\/\//i.test(o.delivery.externalUrl));

        const platformNice = PLATFORM_LABELS[o.targetPlatform] || o.targetPlatform || '';
        const itemSub = o.orderType === 'custom_request'
            ? (platformNice ? `Custom Commission · ${platformNice}` : 'Custom Commission')
            : `Catalog · ${o.category || '3D Model'}`;

        let assetBadge = '';
        if (hasFile) {
            const shortName = o.delivery.fileName.length > 20 ? o.delivery.fileName.slice(0, 17) + '...' : o.delivery.fileName;
            assetBadge = `
                <button type="button" class="client-file-btn" style="margin-top:5px;" onclick="downloadAdminDelivery('${escapeHtml(o.orderId)}', '${escapeHtml(o.delivery.fileName)}')" title="Download ${escapeHtml(o.delivery.fileName)}">
                    <span class="file-name-text">${escapeHtml(shortName)}</span>
                </button>`;
        } else if (hasLink) {
            assetBadge = `<a href="${escapeHtml(o.delivery.externalUrl)}" target="_blank" rel="noopener noreferrer" class="client-file-btn" style="margin-top:5px;">Delivery Link</a>`;
        }

        return `
            <tr>
                <td><span class="request-id-badge">${escapeHtml(o.orderId)}</span>${reqCode}</td>
                <td>
                    <div class="client-name-cell" title="${escapeHtml(custEmail || custName)}">
                        <div class="client-info">
                            <span class="client-name">${escapeHtml(custName)}</span>
                            ${custEmail ? `<span class="client-email">${escapeHtml(custEmail)}</span>` : ''}
                        </div>
                    </div>
                </td>
                <td>
                    <span class="order-item-title" title="${escapeHtml(o.title)}">${escapeHtml(o.title)}</span>
                    <span class="order-item-sub">${escapeHtml(itemSub)}</span>
                </td>
                <td class="date-cell">
                    ${o.amount > 0 ? '₹' + escapeHtml(o.amount.toLocaleString()) : 'Free / Quote'}
                    ${o.amount > 0 ? `<span class="order-sub-code">${escapeHtml(o.paymentStatus || 'Unpaid')}</span>` : ''}
                </td>
                <td class="status-cell">
                    <div><span class="status-badge ${escapeHtml(statusClass)}"><span>${escapeHtml(o.status)}</span></span></div>
                    ${assetBadge}
                </td>
                <td class="actions-cell">
                    <div class="queue-actions">
                        <button type="button" class="btn-deliver btn-sm" onclick="openDeliverModelByOrder('${escapeHtml(o._id)}')">
                            ${o.status === 'Delivered' ? 'Update File' : 'Deliver Model'}
                        </button>
                    </div>
                </td>
            </tr>`;
    }).join('');

    if (pagBar) {
        if (filtered.length > opsState.pageSize) {
            pagBar.innerHTML = `
                <button type="button" class="btn btn-outline btn-sm" onclick="toggleOpsShowAll('orders')">
                    ${opsState.showAllOrders ? `Show Compact (${opsState.pageSize})` : `Show All Orders (${filtered.length})`}
                </button>`;
        } else {
            pagBar.innerHTML = '';
        }
    }
}

async function loadAdminOrders() {
    const tbody = document.getElementById('adminOrdersTableBody');
    if (!tbody) return;

    const session = JSON.parse(localStorage.getItem('ather_session') || '{}');
    if (!session.user) return;

    try {
        const res = await fetch('/api/orders?limit=100', {
            credentials: 'same-origin',
        });
        const data = await res.json();
        if (!res.ok || !data.success) return;

        const rawOrders = data.orders || [];
        window.allAdminOrders = [...rawOrders].sort((a, b) =>
            (new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()) ||
            String(b._id || '').localeCompare(String(a._id || ''))
        );
        renderOpsHub();
    } catch (err) {
        console.warn('Could not load admin orders:', err.message);
    }
}

// Initialize admin profile and load real requests & published models on page load
document.addEventListener('DOMContentLoaded', () => {
    loadAdminProfileData();
    loadRequestsFromServer();
    loadAdminOrders();
    loadPublishedModelsFromServer();
});
