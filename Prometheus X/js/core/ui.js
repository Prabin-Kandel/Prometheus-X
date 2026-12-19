(() => {
  const $ = (selector, root = document) => root.querySelector(selector);

  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');

    if (
      link &&
      link.origin === location.origin &&
      !link.target &&
      !link.hasAttribute('download')
    ) {
      document.body.classList.add('is-navigating');
    }
  });

  document
    .querySelectorAll('input[inputmode="numeric"], input[data-otp]')
    .forEach(input => {
      input.addEventListener('input', () => {
        input.value = input.value.replace(/\D/g, '').slice(0, 8);
      });
    });

  window.PX_UI = {
    $,

    toast(message, type = 'info') {
      let box = document.querySelector('#px-toast');

      if (!box) {
        box = document.createElement('div');
        box.id = 'px-toast';
        document.body.appendChild(box);
      }

      box.textContent = message;
      box.dataset.type = type;
      box.classList.add('is-visible');
      clearTimeout(box._t);
      box._t = setTimeout(() => box.classList.remove('is-visible'), 3200);
    }
  };
})();
