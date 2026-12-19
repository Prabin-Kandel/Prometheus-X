(() => {
  const getConfig = () => window.PX_CONFIG || {};

  async function send(params) {
    const emailjs = getConfig().emailjs || {};

    if (!emailjs.publicKey) {
      return {
        ok: false,
        error: 'EmailJS is not configured yet. Add your service ID, template ID and public key in js/core/config.js.'
      };
    }

    if (!window.emailjs) {
      return {
        ok: false,
        error: 'EmailJS library is unavailable.'
      };
    }

    try {
      const result = await window.emailjs.send(
        emailjs.serviceId,
        emailjs.templateId,
        params,
        emailjs.publicKey
      );

      return { ok: true, result };
    } catch (error) {
      return {
        ok: false,
        error:
          error?.text || error?.message || 'EmailJS delivery failed.'
      };
    }
  }

  window.PX_EMAIL = { send };
})();
