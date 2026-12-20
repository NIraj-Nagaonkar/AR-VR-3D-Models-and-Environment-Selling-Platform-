/**
 * shared/auth.js
 * Single source of truth for client session metadata (user profile only).
 * The JWT itself is stored exclusively in an httpOnly, SameSite=Strict cookie
 * set by the server — never in localStorage.
 */

const SESSION_KEY = 'ather_session';
const CSRF_COOKIE_NAME = 'ather_csrf';

export function getSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY)) || null;
  } catch { return null; }
}

export function getUser() {
  return getSession()?.user || null;
}

export function getCsrfToken() {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${CSRF_COOKIE_NAME}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : '';
}

export function saveSession(user) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user }));
  // Remove legacy token & secret keys from browser storage
  ['ather_auth_token', 'ather_user_data', 'aether_auth_token', 'aether_user_data',
   'ather_gemini_key', 'ather_luma_key'].forEach(k => localStorage.removeItem(k));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  ['ather_auth_token', 'aether_auth_token'].forEach(k => localStorage.removeItem(k));
}

export function isLoggedIn() {
  return !!getUser();
}

export function isAdmin() {
  return getUser()?.role === 'admin';
}

export async function logout() {
  try {
    const csrf = getCsrfToken();
    await fetch('/api/users/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: csrf ? { 'X-CSRF-Token': csrf } : {},
    });
  } catch { /* proceed with local cleanup */ }
  clearSession();
  window.location.href = '/Login/login.html';
}
