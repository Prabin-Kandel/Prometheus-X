(() => {
  const form = document.querySelector('#report-form');
  const status = document.querySelector('#report-status');
  const nameField = document.querySelector('#report-name');
  const emailField = document.querySelector('#report-email');
  const submitButton = form?.querySelector('button[type="submit"]');
  const config = () => window.PX_SUPABASE_CONFIG || {};
  const SESSION_WAIT_MS = 12000;
  const REQUEST_TIMEOUT_MS = 20000;
  let waitingSession = null;

  const setStatus = (message, type = '') => {
    if (!status) return;
    status.textContent = message;
    status.dataset.state = type;
  };

  function waitForAuthorizedSession() {
    const current = window.PX_AUTH_SESSION;
    if (current?.access_token) return Promise.resolve(current);
    if (waitingSession) return waitingSession;

    waitingSession = new Promise((resolve, reject) => {
      let timer;
      const finish = (error, session) => {
        window.removeEventListener('px-auth-session-ready', onReady);
        window.clearTimeout(timer);
        waitingSession = null;
        if (error) reject(error); else resolve(session);
      };
      const onReady = event => {
        const session = event?.detail?.session || window.PX_AUTH_SESSION || null;
        if (session?.access_token) finish(null, session);
      };
      window.addEventListener('px-auth-session-ready', onReady);
      timer = window.setTimeout(async () => {
        // Fallback only after the page's auth guard has finished, avoiding a
        // second getSession call racing the guard's initial storage-lock read.
        if (document.documentElement.classList.contains('px-auth-ready')) {
          try {
            const session = await window.PX_AUTH?.getSession?.();
            if (session?.access_token) {
              window.PX_AUTH_SESSION = session;
              finish(null, session);
              return;
            }
          } catch (_) {}
        }
        finish(new Error('Your authorized session is unavailable. Please sign in again.'));
      }, SESSION_WAIT_MS);
    });
    return waitingSession;
  }

  function withTimeout(promise, message, ms) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(message)), ms);
      })
    ]).finally(() => window.clearTimeout(timer));
  }

  function fillIdentity(session) {
    const user = session?.user || null;
    if (emailField) emailField.value = user?.email || '';
    if (nameField && !nameField.value.trim()) {
      nameField.value = user?.user_metadata?.full_name || user?.user_metadata?.name || '';
    }
  }

  async function getSessionForSubmit() {
    let session = window.PX_AUTH_SESSION;
    if (!session?.access_token) session = await waitForAuthorizedSession();
    const expiresAt = Number(session?.expires_at || 0) * 1000;
    if (expiresAt && expiresAt <= Date.now() + 30000) {
      try {
        const refreshed = await withTimeout(
          Promise.resolve().then(() => window.PX_AUTH?.getSession?.()),
          'Refreshing your authorized session timed out. Please sign in again.',
          8000
        );
        if (refreshed?.access_token) {
          session = refreshed;
          window.PX_AUTH_SESSION = refreshed;
        }
      } catch (_) {
        // Keep the existing token; the server will reject it if it is expired.
      }
    }
    if (!session?.access_token) throw new Error('Your authorized session has expired. Please sign in again.');
    return session;
  }

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity() || submitButton?.disabled) return;

    const fields = event.currentTarget.elements;
    const payload = {
      action: 'submit',
      name: fields.namedItem('name')?.value.trim() || '',
      category: fields.namedItem('category')?.value || '',
      subject: fields.namedItem('subject')?.value.trim() || '',
      message: fields.namedItem('message')?.value.trim() || ''
    };

    if (submitButton) submitButton.disabled = true;
    setStatus('Submitting your report securely…');

    try {
      const session = await getSessionForSubmit();
      const settings = config();
      if (!settings.url || !settings.publishableKey) throw new Error('Supabase configuration is missing.');

      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      let response;
      try {
        response = await fetch(`${settings.url.replace(/\/$/, '')}/functions/v1/px-reports`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: settings.publishableKey,
            Authorization: `Bearer ${session.access_token}`
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
      } catch (error) {
        if (error?.name === 'AbortError') throw new Error('Report submission timed out. Check the px-reports function and allowed website origin.');
        throw new Error('Could not reach px-reports. Check your connection and the function allowed-origin setting.');
      } finally {
        window.clearTimeout(timer);
      }

      let result;
      try {
        result = await withTimeout(response.json(), 'The report service response timed out.', 8000);
      } catch (error) {
        throw new Error(error?.message || 'The report service returned an unreadable response.');
      }
      if (!response.ok || result?.error) throw new Error(result?.error || 'Unable to submit the report.');

      setStatus(`Report submitted successfully. Reference: ${result?.report?.id || 'saved'}. The admin can now review it in the Control Center.`, 'success');
      form.reset();
      fillIdentity(session);
    } catch (error) {
      setStatus(error?.message || 'Unable to submit the report right now.', 'error');
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });

  // Identity prefill waits for the guard's already-validated session instead of
  // initiating a competing Supabase getSession call during startup.
  waitForAuthorizedSession().then(fillIdentity).catch(() => {});
})();
