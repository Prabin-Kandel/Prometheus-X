(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = (message, state = 'info') => { $('device-status').textContent = message; $('device-status').dataset.state = state; };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let modules = [];
  async function loadModules() {
    const result = await PX_MODULE_API.list(); modules = result.modules || [];
    const select = $('device-module'); const previous = select.value;
    select.innerHTML = '<option value="">Choose a module</option>' + modules.filter(m => m.status !== 'retired').map(m => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.module_code)}) — ${esc(m.status)}</option>`).join('');
    if ([...select.options].some(o => o.value === previous)) select.value = previous;
    if (select.value) await loadDevices();
  }
  async function loadDevices() {
    const moduleId = $('device-module').value;
    if (!moduleId) { $('device-list').innerHTML = '<div class="module-empty">Choose a module to view its registered devices.</div>'; return; }
    $('device-list').innerHTML = '<div class="module-empty">Loading devices…</div>';
    const result = await PX_MODULE_API.devices(moduleId);
    const devices = result.devices || [];
    $('device-list').innerHTML = devices.length ? devices.map(d => `<article class="module-row"><div class="module-row-main"><strong>${esc(d.device_code)}</strong><span>${esc(d.status)} · credential version ${esc(d.credential_version)} · last seen ${d.last_seen_at ? esc(new Date(d.last_seen_at).toLocaleString()) : 'never'}</span></div><div class="module-row-actions"><button class="btn ghost" type="button" data-device-action="rotate" data-id="${esc(d.id)}">Rotate secret</button>${d.status === 'active' ? `<button class="btn ghost" type="button" data-device-action="disable" data-id="${esc(d.id)}">Disable</button>` : d.status === 'disabled' ? `<button class="btn ghost" type="button" data-device-action="activate" data-id="${esc(d.id)}">Activate</button>` : '<span>Revoked · rotate to issue a new secret</span>'}${d.status !== 'revoked' ? `<button class="btn ghost" type="button" data-device-action="revoke" data-id="${esc(d.id)}">Revoke</button>` : ''}</div></article>`).join('') : '<div class="module-empty">No devices registered for this module.</div>';
  }
  function showSecret(secret) { $('device-token-value').value = secret; $('device-token-panel').hidden = false; $('device-token-value').focus(); $('device-token-value').select(); }
  (async () => {
    if (!await PX_MODULE_API.requireSession()) return;
    try { await loadModules(); status('Device management connected to Project B.', 'success'); }
    catch (e) { status(e.message || 'Unable to load device management.', 'error'); $('device-list').innerHTML = `<div class="module-empty">${esc(e.message)}</div>`; }
    $('device-module').addEventListener('change', () => loadDevices().catch(e => status(e.message, 'error')));
    $('device-refresh').addEventListener('click', () => loadDevices().catch(e => status(e.message, 'error')));
    $('device-provision-form').addEventListener('submit', async event => {
      event.preventDefault(); $('device-provision-submit').disabled = true; $('device-token-panel').hidden = true;
      try { const result = await PX_MODULE_API.provisionDevice($('device-module').value, $('device-code').value.trim()); showSecret(result.device_secret); $('device-code').value = ''; status('Device registered. Copy the secret now; it will not be shown again.', 'success'); await loadDevices(); }
      catch (e) { status(e.message || 'Could not register device.', 'error'); }
      finally { $('device-provision-submit').disabled = false; }
    });
    $('device-list').addEventListener('click', async event => {
      const btn = event.target.closest('[data-device-action]'); if (!btn) return;
      const action = btn.dataset.deviceAction, id = btn.dataset.id;
      const labels = {rotate:'Rotate this device credential? The old secret will stop working.',disable:'Disable this device?',activate:'Activate this device?',revoke:'Revoke this device credential? This should be treated as permanent.'};
      if (!confirm(labels[action] || 'Continue?')) return;
      btn.disabled = true; $('device-token-panel').hidden = true;
      try {
        if (action === 'rotate') { const result = await PX_MODULE_API.rotateDevice(id); showSecret(result.device_secret); status('Credential rotated. Copy the new secret now.', 'success'); }
        else { const state = action === 'disable' ? 'disabled' : action === 'activate' ? 'active' : 'revoked'; await PX_MODULE_API.setDeviceStatus(id, state); status(`Device ${state}.`, 'success'); }
        await loadDevices();
      } catch (e) { status(e.message || 'Device operation failed.', 'error'); }
      finally { btn.disabled = false; }
    });
    $('device-token-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('device-token-value').value); status('Credential copied. Store it securely.', 'success'); } catch { status('Clipboard access failed. Select and copy the credential manually.', 'error'); } });
  })();
})();
