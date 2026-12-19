(() => {
  const gate = document.body?.dataset?.authGate;

  if (!gate) {
    return;
  }

  document.documentElement.classList.add('px-auth-pending');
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
  const hidePostOtpLoader = () => {
    if (!postOtpLoader) return;
    postOtpLoader.classList.add('is-leaving');
    window.setTimeout(() => postOtpLoader.remove(), 200);
  };

  const publishSession = session => {
    window.PX_AUTH_SESSION = session || null;
    window.dispatchEvent(new CustomEvent('px-auth-session-ready', { detail: { session: window.PX_AUTH_SESSION } }));
  };

  const goLogin = role => {
    const target =
      role === 'admin' ? '../admin/login.html' : '../authorized/login.html';
    location.replace(target);
  };

  const run = async () => {
    try {
      if (!window.PX_AUTH?.client()) {
        throw new Error('Supabase is not configured.');
      }

      const session = await PX_AUTH.getSession();

      if (!session) {
        return goLogin(gate);
      }

      const access = await PX_AUTH.requireRole(gate);

      if (!access) {
        await PX_AUTH.signOut();
        return goLogin(gate);
      }

      publishSession(session);
      document.documentElement.classList.remove('px-auth-pending');
      document.documentElement.classList.add('px-auth-ready');
      hidePostOtpLoader();

      PX_AUTH.client().auth.onAuthStateChange(async (event, nextSession) => {
        if (event === 'SIGNED_OUT') {
          publishSession(null);
          if (window.PX_WORKSPACE_EXITING) return;
          goLogin(gate);
          return;
        }

        if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED' || event === 'SIGNED_IN') {
          if (nextSession?.access_token) publishSession(nextSession);
          try {
            const current = await PX_AUTH.requireRole(gate);

            if (!current) {
              await PX_AUTH.signOut();
              goLogin(gate);
            }
          } catch (_) {
            await PX_AUTH.signOut();
            goLogin(gate);
          }
        }
      });
    } catch (error) {
      console.error('[Prometheus X] Auth guard:', error);
      publishSession(null);
      await PX_AUTH?.signOut?.();
      goLogin(gate);
    }
  };

  run();
})();
