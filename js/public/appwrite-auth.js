import { Client, Account, ID } from 'https://sdk.appwrite.io/web/29.2.0/index.js';

(() => {
  'use strict';

  const config = window.PX_APPWRITE_CONFIG || {};
  const form = document.querySelector('#request-form');
  const emailInput = document.querySelector('#request-email');
  const sendButton = document.querySelector('#send-email-code');
  const verifyButton = document.querySelector('#verify-email-code');
  const resendButton = document.querySelector('#resend-email-code');
  const otpStep = document.querySelector('#email-otp-step');
  const otpInput = document.querySelector('#email-otp-code');
  const verificationStatus = document.querySelector('#email-verification-status');
  const submitButton = document.querySelector('#submit-request');

  if (!form || !emailInput || !sendButton || !verifyButton || !otpInput || !submitButton) return;

  const client = new Client().setEndpoint(config.endpoint).setProject(config.projectId);
  const account = new Account(client);

  let pendingUserId = '';
  let pendingEmail = '';
  let verifiedEmail = '';
  let sending = false;
  let verifying = false;
  let cooldownUntil = 0;
  let cooldownTimer = null;

  const normalizeEmail = value => String(value || '').trim().toLowerCase();

  function setStatus(message, state = '') {
    verificationStatus.textContent = message;
    verificationStatus.dataset.state = state;
  }

  function setVerified(email) {
    verifiedEmail = normalizeEmail(email);
    pendingUserId = '';
    pendingEmail = verifiedEmail;
    otpStep.hidden = true;
    sendButton.hidden = true;
    submitButton.disabled = false;
    submitButton.textContent = 'Submit request ↗';
    setStatus(`Email verified: ${verifiedEmail}`, 'success');
  }

  function setUnverified(message = 'Email verification is required before submitting a request.') {
    verifiedEmail = '';
    submitButton.disabled = true;
    submitButton.textContent = 'Verify email to continue';
    sendButton.hidden = Boolean(pendingUserId);
    otpStep.hidden = !pendingUserId;
    setStatus(message);
  }

  function startCooldown(seconds = Number(config.resendCooldownSeconds) || 60) {
    cooldownUntil = Date.now() + seconds * 1000;
    resendButton.disabled = true;
    sendButton.disabled = true;
    clearInterval(cooldownTimer);

    const update = () => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      resendButton.textContent = remaining ? `Resend code in ${remaining}s` : 'Resend code';
      if (!remaining) {
        clearInterval(cooldownTimer);
        resendButton.disabled = false;
        sendButton.disabled = false;
      }
    };

    update();
    cooldownTimer = setInterval(update, 1000);
  }

  function friendlyError(error) {
    const message = String(error?.message || '').trim();
    const lower = message.toLowerCase();

    if (error?.code === 429 || lower.includes('rate limit') || lower.includes('too many')) {
      return 'Too many verification attempts. Please wait before requesting another code.';
    }
    if (lower.includes('user_invalid_token') || lower.includes('invalid token') || lower.includes('invalid secret')) {
      return 'That code is incorrect, expired or already used. Request a new code and try again.';
    }
    if (lower.includes('network') || lower.includes('fetch')) {
      return 'A network error occurred. Check your connection and try again.';
    }
    if (lower.includes('platform') || lower.includes('cors')) {
      return 'This website hostname is not registered in the Appwrite Web platform settings yet.';
    }
    return message || 'The verification service could not complete the request.';
  }

  async function clearCurrentSession() {
    try {
      await account.deleteSession({ sessionId: 'current' });
    } catch (_) {
      // No active session is an expected state.
    }
  }

  async function requestCode() {
    const email = normalizeEmail(emailInput.value);
    if (!emailInput.checkValidity() || !email) {
      emailInput.reportValidity();
      return;
    }
    if (sending || Date.now() < cooldownUntil) return;

    sending = true;
    sendButton.disabled = true;
    resendButton.disabled = true;
    sendButton.textContent = 'Sending code…';
    setStatus('Requesting a verification code…');

    try {
      const token = await account.createEmailToken({
        userId: ID.unique(),
        email,
        phrase: false
      });

      pendingUserId = token.userId;
      pendingEmail = email;
      verifiedEmail = '';
      sendButton.hidden = true;
      otpStep.hidden = false;
      otpInput.value = '';
      otpInput.focus();
      setStatus(`A six-digit code has been sent to ${email}. It expires after 15 minutes.`, 'success');
      startCooldown();
    } catch (error) {
      setStatus(friendlyError(error), 'error');
      sendButton.disabled = false;
      resendButton.disabled = false;
    } finally {
      sending = false;
      sendButton.textContent = 'Send verification code';
    }
  }

  async function verifyCode() {
    const code = String(otpInput.value || '').replace(/\D/g, '');
    const email = normalizeEmail(emailInput.value);

    if (!pendingUserId || !pendingEmail || email !== pendingEmail) {
      setUnverified('Request a new code for the email address you want to verify.');
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setStatus('Enter the complete six-digit code.', 'error');
      otpInput.focus();
      return;
    }
    if (verifying) return;

    verifying = true;
    verifyButton.disabled = true;
    verifyButton.textContent = 'Verifying…';
    setStatus('Checking your verification code…');

    try {
      await account.createSession({ userId: pendingUserId, secret: code });
      const user = await account.get();

      if (normalizeEmail(user.email) !== email || user.emailVerification !== true) {
        await clearCurrentSession();
        throw new Error('Appwrite did not confirm this email address. Request a new code and try again.');
      }

      setVerified(email);
    } catch (error) {
      setStatus(friendlyError(error), 'error');
    } finally {
      verifying = false;
      verifyButton.disabled = false;
      verifyButton.textContent = 'Verify email';
    }
  }

  async function assertVerifiedFor(emailValue) {
    const email = normalizeEmail(emailValue);
    if (!verifiedEmail || email !== verifiedEmail) {
      throw new Error('Verify the same email address entered in the request form before submitting.');
    }

    try {
      const user = await account.get();
      if (
        normalizeEmail(user.email) !== email ||
        user.emailVerification !== true
      ) {
        verifiedEmail = '';
        setUnverified('Your verification session is no longer valid. Please verify your email again.');
        throw new Error('Your email verification session has expired. Please verify your email again.');
      }
    } catch (error) {
      if (error?.message?.includes('verification session has expired')) throw error;
      verifiedEmail = '';
      setUnverified('Your verification session is no longer valid. Please verify your email again.');
      throw new Error('Your email verification session is no longer valid. Please verify your email again.');
    }

    return true;
  }

  sendButton.addEventListener('click', requestCode);
  resendButton?.addEventListener('click', requestCode);
  verifyButton.addEventListener('click', verifyCode);

  otpInput.addEventListener('input', () => {
    otpInput.value = otpInput.value.replace(/\D/g, '').slice(0, 6);
  });

  emailInput.addEventListener('input', () => {
    const current = normalizeEmail(emailInput.value);
    if (verifiedEmail && current !== verifiedEmail) {
      clearCurrentSession();
      pendingUserId = '';
      pendingEmail = '';
      clearInterval(cooldownTimer);
      setUnverified('The email address changed. Verify the new address before submitting.');
      sendButton.disabled = false;
      resendButton.disabled = false;
      resendButton.textContent = 'Resend code';
    } else if (pendingEmail && current !== pendingEmail) {
      pendingUserId = '';
      pendingEmail = '';
      sendButton.hidden = false;
      otpStep.hidden = true;
      setStatus('The email address changed. Request a new code for this address.');
    }
  });

  form.addEventListener('reset', () => {
    clearInterval(cooldownTimer);
    clearCurrentSession();
    pendingUserId = '';
    pendingEmail = '';
    verifiedEmail = '';
    cooldownUntil = 0;
    sendButton.hidden = false;
    sendButton.disabled = false;
    sendButton.textContent = 'Send verification code';
    resendButton.disabled = true;
    resendButton.textContent = 'Resend code';
    otpStep.hidden = true;
    otpInput.value = '';
    setUnverified();
  });

  window.PX_PUBLIC_EMAIL_VERIFICATION = Object.freeze({
    assertVerifiedFor,
    isVerifiedFor: email => Boolean(verifiedEmail && verifiedEmail === normalizeEmail(email)),
    getVerifiedEmail: () => verifiedEmail
  });

  (async () => {
    try {
      const user = await account.get();
      if (user.emailVerification === true && user.email) {
        emailInput.value = user.email;
        setVerified(user.email);
      }
    } catch (_) {
      setUnverified();
    }
  })();
})();
