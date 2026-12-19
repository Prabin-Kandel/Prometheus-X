import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const PUBLISHABLE_KEY = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY')!;
const EMAIL_FROM = Deno.env.get('PX_EMAIL_FROM')!;
const OTP_HMAC_SECRET = Deno.env.get('PX_OTP_HMAC_SECRET')!;
const ALLOWED_ORIGINS = (Deno.env.get('PX_ALLOWED_ORIGINS') ?? '').split(',').map(v => v.trim()).filter(Boolean);
const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const supabaseAuth = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const OTP_TTL_SECONDS = 300;
const SESSION_TTL_SECONDS = 60 * 60 * 4;
const MAX_ATTEMPTS = 5;

function json(status: number, body: Record<string, unknown>, origin: string | null) {
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin); headers.set('Vary', 'Origin');
  }
  return new Response(JSON.stringify(body), { status, headers });
}
function randomToken(bytes = 32) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return [...a].map(v => v.toString(16).padStart(2, '0')).join(''); }
function randomOtp() {
  // Rejection sampling avoids modulo bias while generating an eight-digit numeric code.
  const limit = Math.floor(0x1_0000_0000 / 100_000_000) * 100_000_000;
  const a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= limit);
  return String(a[0] % 100_000_000).padStart(8, '0');
}
async function hmac(value: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(OTP_HMAC_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(sig)].map(v => v.toString(16).padStart(2, '0')).join('');
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
}
async function sendOtp(email: string, code: string) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: EMAIL_FROM, to: [email], subject: 'Your Prometheus X administrator verification code', text: `Your Prometheus X administrator verification code is ${code}. It expires in 5 minutes. Do not share this code. If you did not request it, ignore this email.`, html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;background:#101116;color:#f5f5f5;border-radius:16px"><p style="color:#d4af37;letter-spacing:.15em;font-size:12px">PROMETHEUS X · ADMIN</p><h1 style="font-size:24px">Verify your sign-in</h1><p>Use this one-time verification code to finish signing in:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px;color:#d4af37">${code}</p><p>This code expires in 5 minutes. Never share it with anyone.</p><p style="color:#999;font-size:12px">If you did not request this code, you can ignore this message.</p></div>` })
  });
  if (!response.ok) { const detail = await response.text(); console.error('Email provider failure', response.status, detail.slice(0, 500)); throw new Error('Could not send the verification email. Check the email provider configuration and try again.'); }
}
async function createChallenge(userId: string, email: string) {
  const code = randomOtp(); const challengeId = crypto.randomUUID(); const now = new Date();
  const { error } = await supabaseAdmin.from('admin_login_challenges').insert({ id: challengeId, user_id: userId, email, code_hash: await hmac(`${challengeId}:${code}`), expires_at: new Date(now.getTime() + OTP_TTL_SECONDS * 1000).toISOString(), attempts: 0, consumed_at: null });
  if (error) { console.error('Challenge insert failed', error.message); throw new Error('Could not create a verification challenge. Check the Phase 2 SQL migration.'); }
  try { await sendOtp(email, code); }
  catch (error) { await supabaseAdmin.from('admin_login_challenges').delete().eq('id', challengeId); throw error; }
  return challengeId;
}
async function isAdminActive(userId: string, email: string) {
  const [roleResult, profileResult] = await Promise.all([
    supabaseAdmin.from('user_roles').select('role').eq('user_id', userId).maybeSingle(),
    supabaseAdmin.from('profiles').select('status,email').eq('id', userId).maybeSingle(),
  ]);
  if (roleResult.error || profileResult.error) { console.error('Role/profile lookup error', roleResult.error?.message, profileResult.error?.message); throw new Error('Administrator access configuration is incomplete.'); }
  return roleResult.data?.role === 'admin' && profileResult.data?.status === 'active' && profileResult.data?.email?.toLowerCase() === email.toLowerCase();
}
async function start(email: string, password: string) {
  const { data, error } = await supabaseAuth.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error('Invalid administrator credentials or access is not enabled.');
  const allowed = await isAdminActive(data.user.id, email);
  if (!allowed) { await supabaseAuth.auth.signOut(); throw new Error('Invalid administrator credentials or access is not enabled.'); }
  const challengeId = await createChallenge(data.user.id, email);
  return { challenge_id: challengeId, resend_after_seconds: 30, expires_in_seconds: OTP_TTL_SECONDS };
}
async function verify(challengeId: string, code: string) {
  const { data: challenge, error } = await supabaseAdmin.from('admin_login_challenges').select('id,user_id,email,code_hash,expires_at,attempts,consumed_at').eq('id', challengeId).maybeSingle();
  if (error || !challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) throw new Error('This code is invalid or expired. Start sign-in again.');
  if (challenge.attempts >= MAX_ATTEMPTS) throw new Error('Too many attempts. Start sign-in again.');
  const actual = await hmac(`${challengeId}:${code}`);
  if (actual !== challenge.code_hash) {
    await supabaseAdmin.from('admin_login_challenges').update({ attempts: challenge.attempts + 1 }).eq('id', challengeId);
    throw new Error('The verification code is incorrect.');
  }
  const allowed = await isAdminActive(challenge.user_id, challenge.email);
  if (!allowed) throw new Error('Administrator access is no longer active.');
  await supabaseAdmin.from('admin_login_challenges').update({ consumed_at: new Date().toISOString() }).eq('id', challengeId);
  const rawToken = randomToken(32); const tokenHash = await sha256(rawToken); const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const { error: sessionError } = await supabaseAdmin.from('admin_sessions').insert({ user_id: challenge.user_id, token_hash: tokenHash, expires_at: expiresAt, created_at: new Date().toISOString(), revoked_at: null });
  if (sessionError) { console.error('Session insert failed', sessionError.message); throw new Error('Could not establish an administrator session.'); }
  return { session_token: rawToken, expires_at: Math.floor(new Date(expiresAt).getTime() / 1000), session_expires_in_seconds: SESSION_TTL_SECONDS };
}
async function resend(challengeId: string) {
  const { data: old, error } = await supabaseAdmin.from('admin_login_challenges').select('id,user_id,email,expires_at,consumed_at,created_at').eq('id', challengeId).maybeSingle();
  if (error || !old || old.consumed_at || new Date(old.expires_at).getTime() <= Date.now()) throw new Error('This verification request expired. Start sign-in again.');
  const { data: recent, error: recentError } = await supabaseAdmin.from('admin_login_challenges').select('created_at').eq('user_id', old.user_id).gte('created_at', new Date(Date.now() - 30_000).toISOString()).order('created_at', { ascending: false }).limit(1);
  if (recentError) throw new Error('Could not verify resend limits. Try again shortly.');
  if (recent?.length) throw new Error('Please wait before requesting another code.');
  const newId = await createChallenge(old.user_id, old.email);
  await supabaseAdmin.from('admin_login_challenges').update({ consumed_at: new Date().toISOString() }).eq('id', old.id);
  return { challenge_id: newId, resend_after_seconds: 30, expires_in_seconds: OTP_TTL_SECONDS };
}
async function checkSession(token: string) {
  if (token.length < 32 || token.length > 256) throw new Error('Administrator session is missing. Sign in again.');
  const hash = await sha256(token);
  const { data: session, error } = await supabaseAdmin.from('admin_sessions')
    .select('user_id,expires_at,revoked_at').eq('token_hash', hash).maybeSingle();
  if (error || !session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    throw new Error('Your administrator session has expired or been revoked. Sign in again.');
  }
  const { data: authUser, error: userError } = await supabaseAdmin.auth.admin.getUserById(session.user_id);
  if (userError || !authUser.user?.email) throw new Error('Administrator account is unavailable. Sign in again.');
  const allowed = await isAdminActive(session.user_id, authUser.user.email);
  if (!allowed) throw new Error('Administrator access is no longer active.');
  return { authenticated: true, email: authUser.user.email, expires_at: Math.floor(new Date(session.expires_at).getTime() / 1000) };
}
async function logout(token: string) {
  const hash = await sha256(token);
  const { error } = await supabaseAdmin.from('admin_sessions').update({ revoked_at: new Date().toISOString() }).eq('token_hash', hash).is('revoked_at', null);
  if (error) { console.error('Logout error', error.message); throw new Error('Could not revoke the session on the server.'); }
  return { success: true };
}
Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') {
    const headers = new Headers({ 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Max-Age': '86400' });
    if (origin && ALLOWED_ORIGINS.includes(origin)) { headers.set('Access-Control-Allow-Origin', origin); headers.set('Vary', 'Origin'); }
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' }, origin);
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return json(403, { error: 'Origin is not allowed.' }, origin);
  if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SERVICE_ROLE_KEY || !RESEND_API_KEY || !EMAIL_FROM || !OTP_HMAC_SECRET) return json(500, { error: 'The authentication service is not fully configured yet.' }, origin);
  try {
    const body = await req.json(); const action = String(body.action ?? ''); let result: Record<string, unknown>;
    if (action === 'start') {
      const email = String(body.email ?? '').trim().toLowerCase(); const password = String(body.password ?? '');
      if (email.length > 254 || password.length < 1 || password.length > 256 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'Enter a valid administrator email and password.' }, origin);
      result = await start(email, password);
    } else if (action === 'verify') {
      const id = String(body.challenge_id ?? ''); const code = String(body.code ?? '');
      if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{8}$/.test(code)) return json(400, { error: 'Enter the eight-digit verification code.' }, origin);
      result = await verify(id, code);
    } else if (action === 'resend') {
      const id = String(body.challenge_id ?? ''); if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: 'Sign-in request is invalid. Start again.' }, origin);
      result = await resend(id);
    } else if (action === 'session') {
      result = await checkSession(String(body.session_token ?? ''));
    } else if (action === 'logout') {
      const token = String(body.session_token ?? ''); if (token.length < 32 || token.length > 256) return json(400, { error: 'Session token is invalid.' }, origin);
      result = await logout(token);
    } else return json(400, { error: 'Unsupported authentication action.' }, origin);
    return json(200, result, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Authentication request failed.';
    return json(400, { error: message }, origin);
  }
});
