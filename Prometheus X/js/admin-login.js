import { SUPABASE_PUBLISHABLE_KEY, ADMIN_AUTH_FUNCTION } from './supabase-config.js';

const $ = (id) => document.getElementById(id);
const steps = ['password-step', 'otp-step', 'complete-step'];
const state = { email: '', challengeId: '', cooldownUntil: 0, cooldownTimer: null };

function showStep(id) { for (const step of steps) $(step).hidden = step !== id; }
function message(id, text, success = false) { const el = $(id); el.textContent = text; el.classList.toggle('form-success', success); }
function busy(button, isBusy, label) { button.disabled = isBusy; button.classList.toggle('is-busy', isBusy); button.setAttribute('aria-busy', String(isBusy)); if (isBusy) { if (!button.dataset.idleLabel) button.dataset.idleLabel = button.textContent; if (label) button.textContent = label; } else if (button.dataset.idleLabel) { button.textContent = button.dataset.idleLabel; } }
function maskedEmail(email) { const [local, domain] = email.split('@'); if (!domain) return 'your administrator email'; return `${local.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(local.length - 1, 7)))}@${domain}`; }
async function callAuth(action, payload = {}) {
  const response = await fetch(ADMIN_AUTH_FUNCTION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_PUBLISHABLE_KEY, 'Authorization': `Bearer ${SUPABASE_PUBLISHABLE_KEY}` },
    body: JSON.stringify({ action, ...payload })
  });
  let result; try { result = await response.json(); } catch { throw new Error('The authentication service returned an unreadable response.'); }
  if (!response.ok || result.error) throw new Error(result.error || 'Authentication request failed.');
  return result;
}
function clearSession() { sessionStorage.removeItem('px_admin_session'); sessionStorage.removeItem('px_admin_session_expires'); }
function startCooldown(seconds = 30) {
  clearInterval(state.cooldownTimer); state.cooldownUntil = Date.now() + seconds * 1000;
  const button = $('resend-button');
  const tick = () => { const left = Math.max(0, Math.ceil((state.cooldownUntil - Date.now()) / 1000)); button.disabled = left > 0; button.textContent = left ? `Resend in ${left}s` : 'Send a new code'; if (!left) clearInterval(state.cooldownTimer); };
  tick(); state.cooldownTimer = setInterval(tick, 500);
}

$('password-toggle').addEventListener('click', () => {
  const password = $('password'); const visible = password.type === 'text';
  password.type = visible ? 'password' : 'text'; $('password-toggle').textContent = visible ? 'Show' : 'Hide';
  $('password-toggle').setAttribute('aria-label', visible ? 'Show password' : 'Hide password');
});
$('admin-login').addEventListener('submit', async (event) => {
  event.preventDefault(); message('password-message', '');
  const email = $('email').value.trim().toLowerCase(); const password = $('password').value;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) { message('password-message', 'Enter a valid email and password.'); return; }
  const button = $('continue-button'); busy(button, true, 'Checking credentials…');
  try {
    const result = await callAuth('start', { email, password });
    state.email = email; state.challengeId = result.challenge_id;
    $('masked-email').textContent = maskedEmail(email); $('otp').value = ''; message('otp-message', '');
    $('password').value = ''; showStep('otp-step'); startCooldown(result.resend_after_seconds || 30); $('otp').focus();
  } catch (error) { message('password-message', error.message || 'Unable to start administrator sign-in.'); }
  finally { busy(button, false); }
});
$('otp').addEventListener('input', () => { $('otp').value = $('otp').value.replace(/\D/g, '').slice(0, 8); });
$('otp-form').addEventListener('submit', async (event) => {
  event.preventDefault(); message('otp-message', ''); const code = $('otp').value.trim();
  if (!/^\d{8}$/.test(code)) { message('otp-message', 'Enter the eight-digit code from your email.'); return; }
  const button = $('verify-button'); busy(button, true, 'Verifying…');
  try {
    const result = await callAuth('verify', { challenge_id: state.challengeId, code });
    clearSession(); sessionStorage.setItem('px_admin_session', result.session_token); sessionStorage.setItem('px_admin_session_expires', String(result.expires_at));
    clearInterval(state.cooldownTimer); sessionStorage.setItem('px_post_otp_loader', '1'); window.location.replace('./dashboard.html');
  } catch (error) { message('otp-message', error.message || 'The code could not be verified.'); }
  finally { busy(button, false); }
});
$('resend-button').addEventListener('click', async () => {
  if (Date.now() < state.cooldownUntil) return;
  const button = $('resend-button'); button.disabled = true; message('otp-message', '');
  try { const result = await callAuth('resend', { challenge_id: state.challengeId }); state.challengeId = result.challenge_id || state.challengeId; message('otp-message', 'If the sign-in request is still valid, a new code has been sent.', true); startCooldown(result.resend_after_seconds || 30); }
  catch (error) { message('otp-message', error.message || 'Could not resend a code.'); startCooldown(30); }
});
$('back-button').addEventListener('click', () => { clearInterval(state.cooldownTimer); state.challengeId = ''; $('password').value = ''; showStep('password-step'); $('email').focus(); });
$('signout-button').addEventListener('click', async () => {
  const token = sessionStorage.getItem('px_admin_session');
  try { if (token) await callAuth('logout', { session_token: token }); } catch { /* Local session is still cleared. */ }
  clearSession(); state.challengeId = ''; showStep('password-step'); message('password-message', 'Session ended. Sign in again when needed.', true);
});

// The Phase 2 test dashboard validates this opaque session with the Edge Function on every load.
