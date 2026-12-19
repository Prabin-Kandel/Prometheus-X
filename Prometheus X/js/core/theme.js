(() => {
  'use strict';

  const root = document.documentElement;
  const storageKey = window.PX_THEME_STORAGE_KEY || (location.pathname.toLowerCase().includes('/authorized/') ? 'px-theme-authorized' : (location.pathname.toLowerCase().includes('/admin/') ? 'px-theme-admin' : 'px-theme-public'));
  const validTheme = value => value === 'light' || value === 'dark';

  function readSavedTheme() {
    try {
      const value = localStorage.getItem(storageKey);
      return validTheme(value) ? value : null;
    } catch (_) {
      return null;
    }
  }

  function updateButton(button) {
    const isLight = root.dataset.theme === 'light';
    const icon = button.querySelector('.px-theme-icon');
    if (icon) icon.textContent = isLight ? '☾' : '☼';
    button.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
    button.setAttribute('aria-pressed', String(isLight));
    button.title = isLight ? 'Switch to dark mode' : 'Switch to light mode';
  }

  function applyTheme(theme, animate = true) {
    const nextTheme = validTheme(theme) ? theme : 'light';
    if (root.dataset.theme === nextTheme) return;

    // Change theme tokens immediately. Suppress CSS transitions for the repaint
    // that applies the new tokens, preventing the slow full-page fade-up effect.
    root.classList.add('px-theme-instant');

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (animate && !reduceMotion) {
      document.querySelectorAll('[data-theme-toggle] .px-theme-icon').forEach(icon => {
        icon.classList.remove('px-theme-icon-spin');
        // Restart only the tiny icon animation; do not animate the page itself.
        void icon.offsetWidth;
        icon.classList.add('px-theme-icon-spin');
      });
    }

    root.dataset.theme = nextTheme;
    try { localStorage.setItem(storageKey, nextTheme); } catch (_) {}
    document.querySelectorAll('[data-theme-toggle]').forEach(updateButton);

    // Keep transition suppression through the repaint, then restore normal
    // hover/focus transitions. Theme values do not change when this class ends.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => root.classList.remove('px-theme-instant'));
    });
  }

  const savedTheme = readSavedTheme();
  if (savedTheme) root.dataset.theme = savedTheme;

  document.querySelectorAll('[data-theme-toggle]').forEach(button => {
    if (button.dataset.pxThemeBound === 'true') {
      updateButton(button);
      return;
    }
    button.dataset.pxThemeBound = 'true';
    updateButton(button);
    button.addEventListener('click', () => {
      applyTheme(root.dataset.theme === 'light' ? 'dark' : 'light');
    });
  });
})();
