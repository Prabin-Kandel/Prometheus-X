(() => {
  const OTP_LENGTH = 8;
  const OTP_TYPE = 'email';
  const getClient = () => window.PX_SUPABASE || null;

  const friendlyError = error => {
    const message = String(error?.message || '').trim();
    const lower = message.toLowerCase();

    if (!message) return 'The authentication request could not be completed.';
    if (lower.includes('invalid login credentials')) return 'The email or password is incorrect.';
    if (lower.includes('email not confirmed')) return 'This account has not completed email verification.';
    if (lower.includes('rate limit') || lower.includes('too many')) return 'Too many attempts. Please wait and try again.';
    if (lower.includes('expired')) return 'The verification code has expired. Request a new code.';
    if (lower.includes('invalid') && lower.includes('otp')) return 'The verification code is incorrect or expired.';
    if (lower.includes('signups are not allowed') || lower.includes('signup is disabled')) {
      return 'This email does not have a provisioned Prometheus X account.';
    }
    if (lower.includes('network') || lower.includes('fetch')) return 'Network error. Check your connection and try again.';
    return message;
  };

  const requireClient = () => {
    const client = getClient();
    if (!client) throw new Error('Supabase is not configured.');
    return client;
  };

  const normalizeEmail = email => String(email || '').trim().toLowerCase();
  const normalizeOtp = token => String(token || '').replace(/\D/g, '');

  async function getSession() {
    const { data, error } = await requireClient().auth.getSession();
    if (error) throw new Error(friendlyError(error));
    return data.session;
  }

  async function getUser() {
    const { data, error } = await requireClient().auth.getUser();
    if (error) return null;
    return data.user;
  }

  // This RPC is SECURITY DEFINER and only answers the allow-list question.
  // It does not expose the authorized_users table to unauthenticated clients.
  async function isAuthorizedEmail(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return false;

    const { data, error } = await requireClient().rpc('is_authorized_email', {
      p_email: normalized
    });

    if (error) throw new Error(friendlyError(error));
    return data === true;
  }

  async function sendEmailOtp(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) throw new Error('Enter a valid email address.');

    const { error } = await requireClient().auth.signInWithOtp({
      email: normalized,
      options: {
        shouldCreateUser: false
      }
    });

    if (error) throw new Error(friendlyError(error));
  }

  async function sendAuthorizedOtp(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) throw new Error('Enter a valid email address.');

    // Authorized OTPs are handled by the dedicated server-side function.
    // Admin OTP continues using the existing Supabase Auth flow below.
    const { data, error } = await requireClient().functions.invoke('px-authorized-auth', {
      body: { action: 'start', email: normalized }
    });
    if (error) {
      const detail = data?.error || error.message;
      throw new Error(friendlyError({ message: detail }));
    }
    if (data?.error) throw new Error(friendlyError({ message: data.error }));
    if (data?.challenge_id) sessionStorage.setItem('px_authorized_challenge_id', data.challenge_id);
    if (!data?.challenge_id) throw new Error('If this email is approved, a verification code will be sent. If it is active and you do not receive a code, contact the administrator.');
    return data;
  }

  async function edgeFunctionErrorMessage(error, data) {
    if (data?.error) return String(data.error);
    const context = error?.context;
    if (context && typeof context.clone === 'function') {
      try {
        const response = context.clone();
        const contentType = response.headers?.get?.('content-type') || '';
        if (contentType.includes('application/json')) {
          const body = await response.json();
          if (body?.error) return String(body.error);
          if (body?.message) return String(body.message);
        } else {
          const bodyText = (await response.text()).trim();
          if (bodyText) {
            try {
              const body = JSON.parse(bodyText);
              if (body?.error) return String(body.error);
              if (body?.message) return String(body.message);
            } catch (_) {
              return bodyText.slice(0, 400);
            }
          }
        }
      } catch (_) {}
    }
    return String(error?.message || 'The verification service could not complete the request.');
  }

  async function verifyAuthorizedOtp(email, token) {
    const normalizedEmail = normalizeEmail(email);
    const normalizedToken = normalizeOtp(token);
    const challengeId = sessionStorage.getItem('px_authorized_challenge_id') || '';
    if (!challengeId) throw new Error('Your verification request is missing. Request a new code.');
    if (!/^\d{8}$/.test(normalizedToken)) throw new Error(`Enter the ${OTP_LENGTH}-digit verification code.`);

    const { data, error } = await requireClient().functions.invoke('px-authorized-auth', {
      body: { action: 'verify', challenge_id: challengeId, code: normalizedToken, email: normalizedEmail }
    });
    if (error) {
      const detail = await edgeFunctionErrorMessage(error, data);
      throw new Error(friendlyError({ message: detail }));
    }
    if (data?.error) throw new Error(friendlyError({ message: data.error }));
    if (!data?.token_hash || data?.type !== 'magiclink') throw new Error('The verification service returned an invalid response.');

    const { data: sessionData, error: sessionError } = await requireClient().auth.verifyOtp({
      token_hash: data.token_hash,
      type: data.type
    });
    if (sessionError) throw new Error(friendlyError(sessionError));
    sessionStorage.removeItem('px_authorized_challenge_id');
    return sessionData.session;
  }

  async function verifyEmailOtp(email, token) {
    const normalizedEmail = normalizeEmail(email);
    const normalizedToken = normalizeOtp(token);

    if (!/^\d{8}$/.test(normalizedToken)) {
      throw new Error(`Enter the ${OTP_LENGTH}-digit verification code.`);
    }

    const { data, error } = await requireClient().auth.verifyOtp({
      email: normalizedEmail,
      token: normalizedToken,
      type: OTP_TYPE
    });

    if (error) throw new Error(friendlyError(error));
    return data.session;
  }

  async function signInAdminPassword(email, password) {
    const { data, error } = await requireClient().auth.signInWithPassword({
      email: normalizeEmail(email),
      password
    });

    if (error) throw new Error(friendlyError(error));
    return data.session;
  }

  async function sendAdminOtp(email) {
    const normalized = normalizeEmail(email);
    const access = await getAccessRecord();

    if (!access || access.role !== 'admin' || access.is_active !== true) {
      throw new Error('Access denied. This account is not an active administrator.');
    }

    // The password session is intentionally removed before the OTP is issued.
    // Supabase Auth generates, stores, expires and verifies the OTP server-side.
    await requireClient().auth.signOut();
    await sendEmailOtp(normalized);
  }

  async function verifyAdminOtp(email, token) {
    const session = await verifyEmailOtp(email, token);
    if (!session) throw new Error('Administrator verification did not create a session.');

    const access = await getAccessRecord();
    if (!access || access.role !== 'admin' || access.is_active !== true) {
      await signOut();
      throw new Error('Access denied. This account is not an active administrator.');
    }

    return session;
  }

  async function signOut() {
    const client = getClient();
    if (!client) return;
    await client.auth.signOut();
  }

  async function getAccessRecord() {
    const user = await getUser();
    if (!user) return null;

    const { data: role, error: roleError } = await requireClient()
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (roleError) throw new Error(friendlyError(roleError));
    if (!role) return null;

    const { data: profile, error: profileError } = await requireClient()
      .from('profiles')
      .select('id,email,status')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) throw new Error(friendlyError(profileError));

    return {
      user_id: user.id,
      email: user.email,
      role: role.role,
      is_active: profile?.status === 'active'
    };
  }

  async function getProfile() {
    const user = await getUser();
    if (!user) return null;

    const { data, error } = await requireClient()
      .from('profiles')
      .select('id,email,display_name,status,created_at,updated_at')
      .eq('id', user.id)
      .maybeSingle();

    if (error) throw new Error(friendlyError(error));
    return data;
  }

  async function requireRole(role) {
    // Authorized-user role/profile/allowlist checks run server-side because direct
    // browser access to user_roles and profiles is intentionally revoked by RLS.
    // Keep the existing administrator path untouched.
    if (role === 'authorized_user' || role === 'authorized') {
      const session = await getSession();
      if (!session?.access_token) return null;
      const { data, error } = await requireClient().functions.invoke('px-authorized-auth', {
  body: { action: 'check' },
  headers: {
    Authorization: `Bearer ${session.access_token}`
  }
});
      if (error) throw new Error(friendlyError({ message: data?.error || error.message }));
      if (data?.error) throw new Error(friendlyError({ message: data.error }));
      const access = data?.access;
      if (!access || access.role !== 'authorized_user' || access.is_active !== true) return null;
      return access;
    }

    // Existing admin verification remains as it was; do not change admin login here.
    const access = await getAccessRecord();
    if (!access || access.role !== role || access.is_active !== true) return null;
    return access;
  }

  window.PX_AUTH = Object.freeze({
    client: requireClient,
    getSession,
    getUser,
    getProfile,
    getAccessRecord,
    requireRole,
    sendAuthorizedOtp,
    verifyAuthorizedOtp,
    isAuthorizedEmail,
    sendEmailOtp,
    verifyEmailOtp,
    verifyAdminOtp,
    signInAdminPassword,
    sendAdminOtp,
    signOut,
    friendlyError,
    otpLength: OTP_LENGTH
  });
})();
