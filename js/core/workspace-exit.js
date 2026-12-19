(() => {
  const EXIT_SELECTORS = '#exit-link, #admin-exit, #admin-logout, #logout-button, [data-workspace-exit]';
  let modal;
  let previousFocus;

  function clearAuthorizedLocalSession() {
    try {
      const url = window.PX_SUPABASE_CONFIG?.url;
      if (url) {
        const projectRef = new URL(url).hostname.split('.')[0];
        localStorage.removeItem(`sb-${projectRef}-auth-token`);
      }
    } catch (_) {}
    for (const key of ['px_authorized_email_pending', 'px_authorized_challenge_id', 'px_post_otp_loader']) {
      try { sessionStorage.removeItem(key); } catch (_) {}
    }
    window.PX_AUTH_SESSION = null;
  }

  async function finishAuthorizedSignOut() {
    window.PX_WORKSPACE_EXITING = true;
    const client = window.PX_AUTH?.client?.();
    if (client?.auth?.signOut) {
      let timeout;
      try {
        await Promise.race([
          client.auth.signOut({ scope: 'local' }),
          new Promise((_, reject) => { timeout = window.setTimeout(() => reject(new Error('Local sign-out timed out.')), 2500); })
        ]);
      } catch (err) {
        console.warn('[Prometheus X] Completing local logout after sign-out issue:', err?.message || err);
      } finally {
        window.clearTimeout(timeout);
      }
    }
    // Clear only this Supabase project's local auth session, then leave the
    // protected workspace. Logout must not leave the user trapped in this page.
    clearAuthorizedLocalSession();
  }

  function buildModal() {
    if (modal) return modal;
    const backdrop = document.createElement('div');
    backdrop.className = 'px-exit-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <section class="px-exit-dialog" role="dialog" aria-modal="true" aria-labelledby="px-exit-title" aria-describedby="px-exit-description" tabindex="-1">
        <div class="px-exit-kicker">Prometheus X / Secure workspace</div>
        <h2 id="px-exit-title">Do you want to log out?</h2>
        <p id="px-exit-description">Your current workspace session will end if you continue.</p>
        <div class="px-exit-actions">
          <button type="button" class="px-exit-confirm" data-exit-yes>Yes, log out</button>
          <button type="button" data-exit-no>No, stay here</button>
        </div>
        <div class="px-exit-error" role="alert" aria-live="polite"></div>
      </section>`;
    document.body.appendChild(backdrop);
    const dialog = backdrop.querySelector('.px-exit-dialog');
    const yes = backdrop.querySelector('[data-exit-yes]');
    const no = backdrop.querySelector('[data-exit-no]');
    const error = backdrop.querySelector('.px-exit-error');

    function close() {
      if (yes.disabled) return;
      backdrop.classList.remove('is-open');
      window.setTimeout(() => { backdrop.hidden = true; }, 170);
      previousFocus?.focus?.();
    }
    no.addEventListener('click', close);
    backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
    document.addEventListener('keydown', event => {
      if (backdrop.hidden) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      if (event.key === 'Tab') {
        event.preventDefault();
        (document.activeElement === yes ? no : yes).focus();
      }
    });

    yes.addEventListener('click', async () => {
      yes.disabled = true;
      no.disabled = true;
      error.textContent = '';
      yes.textContent = 'Signing out…';
      try {
        const gate = document.body?.dataset?.authGate;
        if (gate === 'admin') {
          if (typeof window.PX_ADMIN_END_SESSION === 'function') {
            await window.PX_ADMIN_END_SESSION();
          } else {
            // Fail closed locally if the admin gate did not initialize in time.
            sessionStorage.removeItem('px_admin_session');
            sessionStorage.removeItem('px_admin_session_expires');
          }
        } else {
          await finishAuthorizedSignOut();
        }
        location.replace(new URL('../public/index.html', location.href).href);
      } catch (err) {
        // Never strand an authorized user in a protected page if local sign-out
        // fails unexpectedly; clear this project's browser session and redirect.
        if (document.body?.dataset?.authGate !== 'admin') {
          clearAuthorizedLocalSession();
          location.replace(new URL('../public/index.html', location.href).href);
          return;
        }
        window.PX_WORKSPACE_EXITING = false;
        yes.disabled = false;
        no.disabled = false;
        yes.textContent = 'Yes, log out';
        error.textContent = err?.message || 'Sign out could not be completed. Please try again.';
      }
    });

    modal = { backdrop, dialog, yes, no, error };
    return modal;
  }

  function openModal() {
    const view = buildModal();
    previousFocus = document.activeElement;
    view.error.textContent = '';
    view.yes.disabled = false;
    view.no.disabled = false;
    view.yes.textContent = 'Yes, log out';
    view.backdrop.hidden = false;
    requestAnimationFrame(() => {
      view.backdrop.classList.add('is-open');
      view.dialog.focus();
      view.no.focus();
    });
  }

  // Mobile navigation calls this directly so it cannot trigger the original link's default navigation.
  window.PX_OPEN_WORKSPACE_EXIT = openModal;

  document.addEventListener('click', event => {
    const control = event.target.closest(EXIT_SELECTORS);
    if (!control) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openModal();
  }, true);
})();
