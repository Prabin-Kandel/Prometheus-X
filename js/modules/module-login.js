(() => {
  const form = document.getElementById('module-login-form');
  if (!form) return;
  const error = document.getElementById('module-login-error');
  const status = document.getElementById('module-login-status');
  const button = document.getElementById('module-login-submit');
  const passwordInput = document.getElementById('module-admin-password');
  const passwordToggle = document.getElementById('module-password-toggle');
  passwordToggle?.addEventListener('click', () => {
    const reveal = passwordInput.type === 'password';
    passwordInput.type = reveal ? 'text' : 'password';
    passwordToggle.textContent = reveal ? 'Hide' : 'Show';
    passwordToggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
    passwordToggle.setAttribute('aria-pressed', String(reveal));
    passwordInput.focus();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault(); error.textContent = ''; status.textContent = '';
    const adminEmail = document.getElementById('module-admin-id').value.trim();
    const password = passwordInput.value;
    if (!adminEmail || !password) { error.textContent = 'Enter the administrator email and password.'; return; }
    button.disabled = true; status.textContent = 'Verifying credentials with Project B Supabase Auth…';
    try { await window.PX_MODULE_API.login(adminEmail, password); location.replace('modules.html'); }
    catch (e) { error.textContent = e.message || 'Module administrator sign-in failed.'; status.textContent = ''; button.disabled = false; }
  });
})();
