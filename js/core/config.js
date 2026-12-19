(() => {
  window.PX_CONFIG = Object.assign(
    {
      environment: 'production',
      apiBase: '',
      authBase: '',
      emailjs: {
        serviceId: '',
        templateId: '',
        publicKey: ''
      }
    },
    window.PX_CONFIG || {}
  );
})();