(() => {
  const login = document.querySelector('#authorized-login');
  const otp = document.querySelector('#authorized-otp');
  const emailKey = 'px_authorized_email_pending';

  const error = message => {
    const element = document.querySelector('#form-error');
    if (element) element.textContent = message || '';
  };

  const status = message => {
    const element = document.querySelector('#auth-status');
    if (element) element.textContent = message || '';
  };

  const busy = value => {
    document.querySelectorAll('button[type="submit"], button[data-auth-action]')
      .forEach(button => { button.disabled = value; });
  };

  const validEmail = value => /^\S+@\S+\.\S+$/.test(value);
  const getPendingEmail = () => sessionStorage.getItem(emailKey)?.trim().toLowerCase() || '';

  if (otp && !getPendingEmail()) {
    location.replace('login.html');
    return;
  }

  async function requestOtp(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!validEmail(normalized)) throw new Error('Enter a valid email address.');

    const approved = await PX_AUTH.isAuthorizedEmail(normalized);
    if (!approved) throw new Error('This email is not approved for Prometheus X authorized access.');

    await PX_AUTH.sendAuthorizedOtp(normalized);
    sessionStorage.setItem(emailKey, normalized);
  }

  login?.addEventListener('submit', async event => {
    event.preventDefault();
    error('');
    status('');
    const email = document.querySelector('#email')?.value.trim().toLowerCase();

    if (!validEmail(email)) {
      error('Enter a valid email address.');
      return;
    }

    busy(true);
    status('Checking access approval…');

    try {
      await requestOtp(email);
      status('8-digit verification code sent. Check the approved email address.');
      location.replace('otp.html');
    } catch (err) {
      error(err.message || 'This email cannot start an authorized session.');
      status('');
      busy(false);
    }
  });

  otp?.addEventListener('submit', async event => {
    event.preventDefault();
    error('');
    status('');
    const email = getPendingEmail();
    const code = document.querySelector('#otp-code')?.value.replace(/\D/g, '').trim();

    if (!email) return location.replace('login.html');
    if (!/^\d{8}$/.test(code)) {
      error('Enter the 8-digit verification code.');
      return;
    }

    busy(true);
    status('Verifying code and checking authorization…');

    try {
      await PX_AUTH.verifyAuthorizedOtp(email, code);
      const access = await PX_AUTH.requireRole('authorized_user');
      if (!access) {
        await PX_AUTH.signOut();
        throw new Error('Access denied. This account is not an active authorized user.');
      }

      sessionStorage.removeItem(emailKey);
      sessionStorage.setItem('px_post_otp_loader', '1');
      location.replace('overview.html');
    } catch (err) {
      error(err.message || 'Invalid or expired verification code.');
      status('');
      busy(false);
    }
  });

  document.querySelector('[data-change-email]')?.addEventListener('click', async event => {
    event.preventDefault();
    await PX_AUTH.signOut().catch(() => {});
    sessionStorage.removeItem(emailKey);
    location.replace('login.html');
  });

  document.querySelector('[data-resend-otp]')?.addEventListener('click', async event => {
    event.preventDefault();
    const email = getPendingEmail();
    if (!email) return location.replace('login.html');

    const button = event.currentTarget;
    button.disabled = true;
    error('');
    status('Checking approval and sending a new code…');

    try {
      await requestOtp(email);
      status('A new 8-digit verification code was sent.');
      window.PX_OTP_UI?.startResendCountdown(15);
    } catch (err) {
      error(err.message || 'Unable to resend the verification code.');
      status('');
      button.disabled = false;
    }
  });

  window.PX_LOGIN = Object.freeze({
    requestOTP: async email => {
      try {
        await requestOtp(email);
        return { ok: true, message: '8-digit OTP sent to the approved email.' };
      } catch (err) {
        return { ok: false, message: err.message };
      }
    },
    verifyOTP: async (email, otpCode) => {
      try {
        await PX_AUTH.verifyAuthorizedOtp(email, otpCode);
        const access = await PX_AUTH.requireRole('authorized_user');
        if (!access) {
          await PX_AUTH.signOut();
          return { ok: false, message: 'Access denied.' };
        }
        return { ok: true, message: 'Login successful.' };
      } catch (err) {
        return { ok: false, message: err.message };
      }
    },
    isLoggedIn: async () => Boolean(await PX_AUTH.getSession()),
    getUser: () => PX_AUTH.getUser()
  });
})();
