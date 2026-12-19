(() => {
  const OTP_LENGTH = 8;
  const input = document.querySelector('[data-otp-input], #otp-code');
  const resend = document.querySelector('[data-resend-otp]');
  const form = input?.closest('form');
  const normalize = value => String(value || '').replace(/\D/g, '').slice(0, OTP_LENGTH);

  if (input) {
    input.inputMode = 'numeric';
    input.maxLength = OTP_LENGTH;
    input.autocomplete = 'one-time-code';
    input.addEventListener('input', () => {
      input.value = normalize(input.value);
    });
    input.addEventListener('paste', event => {
      event.preventDefault();
      const text = event.clipboardData?.getData('text') || '';
      input.value = normalize(text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') return;
      if (event.key.length === 1 && !/\d/.test(event.key)) {
        event.preventDefault();
      }
    });
    requestAnimationFrame(() => input.focus());
  }

  let resendTimer = null;
  const startResendCountdown = seconds => {
    if (!resend) return;

    let remaining = seconds;
    resend.disabled = true;
    resend.textContent = `Resend code (${remaining}s)`;
    clearInterval(resendTimer);

    resendTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(resendTimer);
        resend.disabled = false;
        resend.textContent = 'Resend code';
        return;
      }
      resend.textContent = `Resend code (${remaining}s)`;
    }, 1000);
  };

  if (form) {
    form.addEventListener('submit', () => {
      if (input) input.value = normalize(input.value);
    });
  }

  resend?.addEventListener('click', () => {
    startResendCountdown(15);
  });

  window.PX_OTP_UI = Object.freeze({
    length: OTP_LENGTH,
    normalize,
    startResendCountdown
  });
})();
