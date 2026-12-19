/* Apply the correct saved theme before paint. Preferences stay separate by workspace. */
(function () {
  try {
    var path = window.location.pathname.toLowerCase();
    var key = path.indexOf('/authorized/') >= 0 ? 'px-theme-authorized' :
      (path.indexOf('/admin/') >= 0 && /module-(?:add|devices|login|settings)|modules\.html/.test(path) ? 'px-theme-modules' :
      (path.indexOf('/admin/') >= 0 ? 'px-theme-admin' : 'px-theme-public'));
    window.PX_THEME_STORAGE_KEY = key;
    var saved = window.localStorage.getItem(key);
    document.documentElement.dataset.theme = saved === 'dark' || saved === 'light' ? saved : 'light';
  } catch (_) { document.documentElement.dataset.theme = 'light'; }
}());
