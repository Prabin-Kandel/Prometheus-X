import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';



const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';

const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';

const EMAIL_FROM = Deno.env.get('PX_EMAIL_FROM') ?? '';

const OTP_HMAC_SECRET = Deno.env.get('PX_OTP_HMAC_SECRET') ?? '';

const ALLOWED_ORIGINS = (Deno.env.get('PX_ALLOWED_ORIGINS') ?? '').split(',').map(v => v.trim()).filter(Boolean);

const OTP_TTL_SECONDS = 300;

const MAX_ATTEMPTS = 5;

const RESEND_SECONDS = 30;



const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });



function json(status: number, body: Record<string, unknown>, origin: string | null) {

  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });

  if (origin && ALLOWED_ORIGINS.includes(origin)) { headers.set('Access-Control-Allow-Origin', origin); headers.set('Vary', 'Origin'); }

  return new Response(JSON.stringify(body), { status, headers });

}

function normalizeEmail(value: unknown) {

  const email = String(value ?? '').trim().toLowerCase();

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');

  return email;

}

function randomOtp() {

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

    body: JSON.stringify({ from: EMAIL_FROM, to: [email], subject: 'Your Prometheus X verification code',

      text: `Your Prometheus X verification code is ${code}. It expires in 5 minutes. Do not share this code. If you did not request it, ignore this email.`,

      html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;background:#101116;color:#f5f5f5;border-radius:16px"><p style="color:#d4af37;letter-spacing:.15em;font-size:12px">PROMETHEUS X</p><h1 style="font-size:24px">Verify your sign-in</h1><p>Use this one-time verification code to finish signing in:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px;color:#d4af37">${code}</p><p>This code expires in 5 minutes. Never share it with anyone.</p><p style="color:#999;font-size:12px">If you did not request this message, ignore it.</p></div>` })

  });

  if (!response.ok) { console.error('Resend error', response.status, (await response.text()).slice(0, 300)); throw new Error('Could not send the verification email. Check the email provider configuration.'); }

}

async function findOrCreateAuthUser(email: string) {

  // Page through Auth users because listUsers is paginated; never assume the first page contains this address.

  for (let page = 1; page <= 20; page++) {

    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 500 });

    if (error) throw new Error('Could not check the authentication account.');

    const found = data.users.find(u => u.email?.toLowerCase() === email);

    if (found) return found;

    if (data.users.length < 500) break;

  }

  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });

  if (error || !data.user) throw new Error('Could not provision the approved account.');

  return data.user;

}

async function ensureAuthorizedAccount(email: string) {

  const { data: approval, error: approvalError } = await db.from('authorized_users').select('id,email,status').eq('email', email).maybeSingle();

  if (approvalError) throw new Error('Could not verify authorization.');

  if (!approval || approval.status !== 'active') throw new Error('This email is not approved for Prometheus X authorized access.');



  const user = await findOrCreateAuthUser(email);

  const { data: existingRole, error: roleLookupError } = await db.from('user_roles').select('role').eq('user_id', user.id).maybeSingle();

  if (roleLookupError) throw new Error('Could not verify account permissions.');

  if (existingRole && existingRole.role !== 'authorized_user') {

    throw new Error('This account is assigned a different role. Contact the administrator.');

  }



  const now = new Date().toISOString();

  const { error: profileError } = await db.from('profiles').upsert({ id: user.id, email, status: 'active', updated_at: now }, { onConflict: 'id' });

  if (profileError) throw new Error('Could not prepare the authorized profile.');

  const { error: roleError } = await db.from('user_roles').upsert({ user_id: user.id, role: 'authorized_user' }, { onConflict: 'user_id' });

  if (roleError) throw new Error('Could not prepare authorized permissions.');

  return user;

}

async function start(email: string) {

  // Return a generic message for missing/inactive addresses to reduce allowlist enumeration.

  const { data: approval, error } = await db.from('authorized_users').select('id,status').eq('email', email).maybeSingle();

  if (error) throw new Error('Could not verify authorization.');

  if (!approval || approval.status !== 'active') return { ok: true, message: 'If this email is approved, a verification code will be sent.' };



  const { data: recent, error: recentError } = await db.from('authorized_login_challenges').select('created_at').eq('email', email).gte('created_at', new Date(Date.now() - RESEND_SECONDS * 1000).toISOString()).order('created_at', { ascending: false }).limit(1);

  if (recentError) throw new Error('Could not verify resend limits.');

  if (recent?.length) throw new Error('Please wait before requesting another code.');



  const user = await ensureAuthorizedAccount(email);

  const challengeId = crypto.randomUUID();

  const code = randomOtp();

  const { error: insertError } = await db.from('authorized_login_challenges').insert({ id: challengeId, user_id: user.id, email, code_hash: await hmac(`${challengeId}:${code}`), expires_at: new Date(Date.now() + OTP_TTL_SECONDS * 1000).toISOString(), attempts: 0, consumed_at: null });

  if (insertError) { console.error('Challenge insert failed', insertError.message); throw new Error('Could not create a verification challenge. Apply the authorized-auth SQL migration.'); }

  try { await sendOtp(email, code); } catch (e) { await db.from('authorized_login_challenges').delete().eq('id', challengeId); throw e; }

  return { ok: true, challenge_id: challengeId, expires_in_seconds: OTP_TTL_SECONDS, resend_after_seconds: RESEND_SECONDS, message: 'Verification code sent.' };

}

async function checkAuthorizedSession(accessToken: string) {
  if (!accessToken) throw new Error('Sign in is required.');
  const { data: userData, error: userError } = await db.auth.getUser(accessToken);
  const user = userData?.user;
  if (userError || !user || !user.email) throw new Error('Your session is invalid. Please sign in again.');
  const email = normalizeEmail(user.email);
  const { data: approval, error: approvalError } = await db.from('authorized_users')
    .select('status').eq('email', email).maybeSingle();
  if (approvalError || approval?.status !== 'active') throw new Error('Authorized access is no longer active.');
  const { data: role, error: roleError } = await db.from('user_roles')
    .select('role').eq('user_id', user.id).maybeSingle();
  if (roleError || role?.role !== 'authorized_user') throw new Error('Authorized account permissions are not active.');
  const { data: profile, error: profileError } = await db.from('profiles')
    .select('status,email').eq('id', user.id).maybeSingle();
  if (profileError || profile?.status !== 'active' || normalizeEmail(profile.email) !== email) {
    throw new Error('Authorized profile is not active.');
  }
  return { user_id: user.id, email, role: 'authorized_user', is_active: true };
}

async function verify(challengeId: string, code: string) {

  const { data: challenge, error } = await db.from('authorized_login_challenges').select('id,user_id,email,code_hash,expires_at,attempts,consumed_at').eq('id', challengeId).maybeSingle();

  if (error || !challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) throw new Error('This code is invalid or expired. Request a new code.');

  if (challenge.attempts >= MAX_ATTEMPTS) throw new Error('Too many attempts. Request a new code.');

  const actual = await hmac(`${challengeId}:${code}`);

  // Atomically consume a correct challenge or increment failed attempts in the database.

  // This prevents two simultaneous requests from both using the same valid code.

  const { data: claimResult, error: claimError } = await db.rpc('consume_authorized_otp_challenge', {

    p_challenge_id: challengeId,

    p_code_hash: actual

  });

  if (claimError) throw new Error('Could not securely verify the code. Apply the updated authorized-auth SQL migration.');

  if (claimResult === 'incorrect') throw new Error('The verification code is incorrect.');

  if (claimResult === 'too_many_attempts') throw new Error('Too many attempts. Request a new code.');

  if (claimResult !== 'verified') throw new Error('This code is invalid or expired. Request a new code.');

  // Recheck allowlist and role immediately before issuing a session.

  const { data: approval, error: approvalError } = await db.from('authorized_users').select('status').eq('email', challenge.email).maybeSingle();

  if (approvalError || approval?.status !== 'active') throw new Error('Authorized access is no longer active.');

  const { data: role, error: roleError } = await db.from('user_roles').select('role').eq('user_id', challenge.user_id).maybeSingle();

  if (roleError || role?.role !== 'authorized_user') throw new Error('Authorized account permissions are not active.');

  const { data: profile, error: profileError } = await db.from('profiles').select('status,email').eq('id', challenge.user_id).maybeSingle();

  if (profileError || profile?.status !== 'active' || profile.email?.toLowerCase() !== challenge.email) throw new Error('Authorized profile is not active.');

  const { data: linkData, error: linkError } = await db.auth.admin.generateLink({ type: 'magiclink', email: challenge.email });

  const tokenHash = linkData.properties?.hashed_token;

  if (linkError || !tokenHash) throw new Error('Could not establish a secure sign-in session.');

  return { token_hash: tokenHash, type: 'magiclink' };

}

Deno.serve(async req => {

  const origin = req.headers.get('origin');

  if (req.method === 'OPTIONS') {
    const headers = new Headers({
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
      'Access-Control-Max-Age': '86400',
    });

    if (origin && ALLOWED_ORIGINS.includes(origin)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Vary', 'Origin');
    }

    return new Response(null, { status: 204, headers });
  }

  if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' }, origin);

  if (origin && !ALLOWED_ORIGINS.includes(origin)) return json(403, { error: 'Origin is not allowed.' }, origin);

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !RESEND_API_KEY || !EMAIL_FROM || !OTP_HMAC_SECRET || OTP_HMAC_SECRET.length < 32) return json(500, { error: 'Authorized authentication is not fully configured.' }, origin);

  try {

    const body = await req.json();

    const action = String(body.action ?? '');

    if (action === 'start') {

      const email = normalizeEmail(body.email);

      return json(200, await start(email), origin);

    }

    if (action === 'check') {
      const authHeader = req.headers.get('authorization') ?? '';
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      if (!match) return json(401, { error: 'Sign in is required.' }, origin);
      return json(200, { access: await checkAuthorizedSession(match[1]) }, origin);
    }

    if (action === 'verify') {

      const id = String(body.challenge_id ?? '');

      const code = String(body.code ?? '');

      if (!/^[0-9a-f-]{36}$/i.test(id) || !/^\d{8}$/.test(code)) return json(400, { error: 'Enter the eight-digit verification code.' }, origin);

      return json(200, await verify(id, code), origin);

    }

    return json(400, { error: 'Unsupported authorized-auth action.' }, origin);

  } catch (error) {

    const message = error instanceof Error ? error.message : 'Authorized authentication failed.';

    const status = /not approved|not active|access is no longer active/i.test(message) ? 403 : 400;

    return json(status, { error: message }, origin);

  }

});
