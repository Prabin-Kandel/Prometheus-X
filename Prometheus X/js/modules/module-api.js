(() => {
  'use strict';
  const cfg = window.PX_MODULES_CONFIG || {};
  const ACCESS_KEY = 'px_modules_auth_access_token';
  const REFRESH_KEY = 'px_modules_auth_refresh_token';
  const EXPIRY_KEY = 'px_modules_auth_expires_at';

  const authAccessToken = () => sessionStorage.getItem(ACCESS_KEY) || '';
  const authHeaders = (accessToken = '') => {
    const headers = { apikey: cfg.publishableKey, 'Content-Type': 'application/json' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    return headers;
  };
  const clearAuth = () => {
    sessionStorage.removeItem(ACCESS_KEY);
    sessionStorage.removeItem(REFRESH_KEY);
    sessionStorage.removeItem(EXPIRY_KEY);
  };

  function ensureConfig() {
    if (!cfg.supabaseUrl || !cfg.publishableKey) {
      throw new Error('Project B is not configured. Check js/modules/project-b-config.js.');
    }
  }

  async function authRequest(path, options = {}) {
    ensureConfig();
    const response = await fetch(`${cfg.supabaseUrl}/auth/v1/${path}`, {
      ...options,
      headers: { ...authHeaders(options.accessToken || ''), ...(options.headers || {}) }
    });
    let result = {};
    try { result = await response.json(); } catch { /* Logout may return no JSON. */ }
    if (!response.ok) {
      const message = result.msg || result.message || result.error_description || result.error || 'Supabase Auth rejected the request.';
      throw new Error(message);
    }
    return result;
  }

  async function validAccessToken() {
    let accessToken = authAccessToken();
    if (!accessToken) return '';
    const expiresAt = Number(sessionStorage.getItem(EXPIRY_KEY) || 0);
    if (expiresAt && Date.now() > expiresAt - 60_000) {
      const refreshToken = sessionStorage.getItem(REFRESH_KEY) || '';
      if (!refreshToken) { clearAuth(); return ''; }
      try {
        const refreshed = await authRequest('token?grant_type=refresh_token', {
          method: 'POST', body: JSON.stringify({ refresh_token: refreshToken })
        });
        if (!refreshed.access_token || !refreshed.refresh_token) throw new Error('Session refresh failed.');
        sessionStorage.setItem(ACCESS_KEY, refreshed.access_token);
        sessionStorage.setItem(REFRESH_KEY, refreshed.refresh_token);
        sessionStorage.setItem(EXPIRY_KEY, String(refreshed.expires_at ? refreshed.expires_at * 1000 : Date.now() + (refreshed.expires_in || 3600) * 1000));
        accessToken = refreshed.access_token;
      } catch {
        clearAuth();
        return '';
      }
    }
    return accessToken;
  }

  // The deployed px-modules-registry function accepts the real Project B Auth
  // access token. It does not use a separate x-px-module-session token.
  async function call(action, payload = {}, needsSession = true) {
    ensureConfig();
    const accessToken = needsSession ? await validAccessToken() : '';
    if (needsSession && !accessToken) {
      location.replace('module-login.html');
      throw new Error('Your Modules session expired. Please sign in again.');
    }
    const headers = {
      apikey: cfg.publishableKey,
      'Content-Type': 'application/json'
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const functionName = cfg.functionName || 'px-modules-registry';
    const response = await fetch(`${cfg.supabaseUrl}/functions/v1/${functionName}`, {
      method: 'POST', headers, body: JSON.stringify({ action, ...payload })
    });
    let result;
    try { result = await response.json(); }
    catch { throw new Error('Project B returned an unreadable response.'); }
    if (!response.ok || result?.error) {
      if (response.status === 401) {
        clearAuth();
        if (needsSession) location.replace('module-login.html');
      }
      throw new Error(result?.error || `Modules backend request failed (HTTP ${response.status}).`);
    }
    return result;
  }

  async function deviceCall(action, payload = {}) {
    ensureConfig();
    const accessToken = await validAccessToken();
    if (!accessToken) { location.replace('module-login.html'); throw new Error('Your Modules session expired. Please sign in again.'); }
    const response = await fetch(`${cfg.supabaseUrl}/functions/v1/${cfg.deviceFunctionName || 'px-device-admin'}`, {
      method: 'POST', headers: { apikey: cfg.publishableKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.error) throw new Error(result?.error || `Device request failed (HTTP ${response.status}).`);
    return result;
  }

  async function requireSession() {
    const accessToken = await validAccessToken();
    if (!accessToken) { location.replace('module-login.html'); return false; }
    try {
      await authRequest('user', { method: 'GET', accessToken });
      return true;
    } catch {
      clearAuth();
      location.replace('module-login.html');
      return false;
    }
  }

  async function logout() {
    const accessToken = await validAccessToken();
    try {
      if (accessToken) await authRequest('logout', { method: 'POST', accessToken });
    } catch (e) {
      console.warn('Project B Auth logout could not be confirmed:', e);
    } finally {
      clearAuth();
      // Leave Project A's administrator session untouched.
      location.replace('dashboard.html');
    }
  }

  const notDeployed = feature => Promise.reject(new Error(`${feature} is not supported by the currently deployed px-modules-registry function yet.`));

  window.PX_MODULE_API = Object.freeze({
    login: async (adminEmail, password) => {
      const result = await authRequest('token?grant_type=password', {
        method: 'POST', body: JSON.stringify({ email: adminEmail, password })
      });
      if (!result.access_token || !result.refresh_token) {
        throw new Error('Supabase Auth did not return a session. Check that the account is confirmed.');
      }
      sessionStorage.setItem(ACCESS_KEY, result.access_token);
      sessionStorage.setItem(REFRESH_KEY, result.refresh_token);
      sessionStorage.setItem(EXPIRY_KEY, String(result.expires_at ? result.expires_at * 1000 : Date.now() + (result.expires_in || 3600) * 1000));
      return result;
    },
    call, requireSession, logout, clearSession: clearAuth,
    list: () => call('list_modules'),
    create: module => call('create_module', { module }),
    update: (moduleId, module) => call('update_module', { module_id: moduleId, module }),
    setStatus: (moduleId, status) => call('set_module_status', { module_id: moduleId, status }),
    factors: () => notDeployed('Measurement-factor catalogue'),
    devices: moduleId => deviceCall('list_devices', { module_id: moduleId }),
    provisionDevice: (moduleId, deviceCode) => deviceCall('provision_device', { module_id: moduleId, device_code: deviceCode }),
    rotateDevice: deviceId => deviceCall('rotate_device', { device_id: deviceId }),
    setDeviceStatus: (deviceId, status) => deviceCall('set_device_status', { device_id: deviceId, status })
  });
})();
