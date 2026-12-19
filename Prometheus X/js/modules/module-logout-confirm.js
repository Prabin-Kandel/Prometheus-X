(() => {
  'use strict';
  const logoutButton = document.getElementById('module-logout');
  if (!logoutButton || !window.PX_MODULE_API) return;

  let backdrop;
  let previousFocus;
  let busy = false;

  function createDialog() {
    if (backdrop) return backdrop;
    backdrop = document.createElement('div');
    backdrop.className = 'px-module-exit-backdrop';
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <section class="px-module-exit-dialog" role="dialog" aria-modal="true" aria-labelledby="px-module-exit-title" aria-describedby="px-module-exit-description" tabindex="-1">
        <div class="px-module-exit-kicker">Prometheus X / Modules workspace</div>
        <h2 id="px-module-exit-title">Do you want to sign out?</h2>
        <p id="px-module-exit-description">Your Modules administrator session will end if you continue.</p>
        <div class="px-module-exit-actions">
          <button type="button" class="px-module-exit-confirm" data-module-exit-yes>Yes, sign out</button>
          <button type="button" data-module-exit-no>No, stay here</button>
        </div>
        <div class="px-module-exit-error" role="status" aria-live="polite"></div>
      </section>`;
    document.body.appendChild(backdrop);

    const dialog = backdrop.querySelector('.px-module-exit-dialog');
    const yes = backdrop.querySelector('[data-module-exit-yes]');
    const no = backdrop.querySelector('[data-module-exit-no]');
    const message = backdrop.querySelector('.px-module-exit-error');

    function close() {
      if (busy) return;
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
      if (busy) return;
      busy = true;
      yes.disabled = true;
      no.disabled = true;
      yes.textContent = 'Signing out…';
      message.textContent = '';
      try {
        await window.PX_MODULE_API.logout();
      } catch (error) {
        busy = false;
        yes.disabled = false;
        no.disabled = false;
        yes.textContent = 'Yes, sign out';
        message.textContent = error?.message || 'Sign-out could not be completed. Please try again.';
      }
    });

    return backdrop;
  }

  function openModuleExitConfirmation() {
    const modal = createDialog();
    previousFocus = document.activeElement;
    modal.querySelector('.px-module-exit-error').textContent = '';
    const yes = modal.querySelector('[data-module-exit-yes]');
    const no = modal.querySelector('[data-module-exit-no]');
    busy = false;
    yes.disabled = false;
    no.disabled = false;
    yes.textContent = 'Yes, sign out';
    modal.hidden = false;
    window.requestAnimationFrame(() => {
      modal.classList.add('is-open');
      modal.querySelector('.px-module-exit-dialog').focus();
      no.focus();
    });
  }
  window.PX_OPEN_MODULE_EXIT = openModuleExitConfirmation;
  logoutButton.addEventListener('click', event => {
    event.preventDefault();
    openModuleExitConfirmation();
  });
})();
