import { SUPABASE_PUBLISHABLE_KEY, ADMIN_AUTH_FUNCTION } from '../supabase-config.js';

const tokenKey = 'px_admin_session';
const expiryKey = 'px_admin_session_expires';
const token = sessionStorage.getItem(tokenKey);
const currentPath = location.pathname;
const loginUrl = new URL('login.html', location.href);

async function callAuth(action, payload = {}) {
  const response = await fetch(ADMIN_AUTH_FUNCTION, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`
    },
    body: JSON.stringify({ action, ...payload })
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error('The authentication service returned an unreadable response.'); }
  if (!response.ok || result.error) throw new Error(result.error || 'Authentication request failed.');
  return result;
}

async function endSession() {
  const activeToken = sessionStorage.getItem(tokenKey);
  try {
    if (activeToken) await callAuth('logout', { session_token: activeToken });
  } catch (error) {
    console.error('Server logout could not be confirmed:', error);
  } finally {
    sessionStorage.removeItem(tokenKey);
    sessionStorage.removeItem(expiryKey);
  }
}


window.PX_ADMIN_END_SESSION = endSession;
const postOtpLoader = sessionStorage.getItem('px_post_otp_loader') === '1'
  ? (() => {
      sessionStorage.removeItem('px_post_otp_loader');
      const overlay = document.createElement('div');
      overlay.className = 'px-post-otp-loader';
      overlay.innerHTML = '<div class="px-post-otp-card"><span class="px-post-otp-spinner" aria-hidden="true"></span><span>Verifying secure session…</span></div>';
      document.body.appendChild(overlay);
      return overlay;
    })()
  : null;
function hidePostOtpLoader() {
  if (!postOtpLoader) return;
  postOtpLoader.classList.add('is-leaving');
  window.setTimeout(() => postOtpLoader.remove(), 200);
}

(async () => {
  if (!token || token.length < 32) {
    sessionStorage.removeItem(tokenKey);
    sessionStorage.removeItem(expiryKey);
    location.replace(loginUrl.href);
    return;
  }
  try {
    const result = await callAuth('session', { session_token: token });
    if (!result.authenticated) throw new Error('Session is not valid.');
    const emailTarget = document.querySelector('[data-admin-email], #admin-email, #user-email');
    if (emailTarget && result.email) emailTarget.textContent = result.email;
    const expiryTarget = document.querySelector('#session-expiry');
    if (expiryTarget && result.expires_at) {
      expiryTarget.textContent = `Secure session expires ${new Date(result.expires_at * 1000).toLocaleString()}`;
    }
    document.documentElement.dataset.adminAuthenticated = 'true';
    hidePostOtpLoader();
  } catch (error) {
    console.error('Admin session validation failed:', error);
    sessionStorage.removeItem(tokenKey);
    sessionStorage.removeItem(expiryKey);
    location.replace(loginUrl.href);
  }
})();
