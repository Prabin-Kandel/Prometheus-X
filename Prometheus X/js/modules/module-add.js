(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search); const editId = params.get('id'); let existing = null;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const err = text => { $('module-form-error').textContent = text || ''; };
  const status = text => { $('module-form-status').textContent = text || ''; };
  function factors() { return [...document.querySelectorAll('input[name="factor"]:checked')].map(input=>input.value); }
  function setFactors(keys) { document.querySelectorAll('input[name="factor"]').forEach(input=>input.checked=keys.includes(input.value)); }
  async function init() {
    if (!await window.PX_MODULE_API.requireSession()) return;
    if (!editId) return;
    status('Loading module…');
    try {
      const result = await window.PX_MODULE_API.list();
      existing = (result.modules || []).find(m=>String(m.id)===editId);
      if (!existing) throw new Error('Module not found or no longer available.');
      if (existing.status === 'retired') throw new Error('Retired modules are read-only so their history stays intact.');
      $('module-form-heading').textContent = 'Edit module'; $('module-code').value = existing.module_code || ''; $('module-code').readOnly = true;
      $('module-name').value = existing.name || ''; $('module-location').value = existing.location || ''; $('module-description').value = existing.description || ''; $('module-status').value = existing.status === 'retired' ? 'disabled' : existing.status;
      const keys = (existing.factors || []).map(f=>typeof f==='string'?f:f.factor_key); setFactors(keys); status('Module loaded.');
    } catch (e) { err(e.message || 'Could not load module.'); $('module-save').disabled = true; }
  }
  $('module-form').addEventListener('submit', async event => {
    event.preventDefault(); err(''); status('');
    const module = { module_code: $('module-code').value.trim(), name: $('module-name').value.trim(), location: $('module-location').value.trim() || null, description: $('module-description').value.trim() || null, status: $('module-status').value, factors: factors() };
    if (!module.module_code || !module.name) { err('Enter a module code and display name.'); return; }
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/.test(module.module_code)) { err('Module code must be 3–40 letters, numbers, hyphens or underscores.'); return; }
    if (!module.factors.length) { err('Select at least one measurement factor.'); return; }
    $('module-save').disabled = true; status('Saving to Project B…');
    try { if (existing) await window.PX_MODULE_API.update(existing.id, module); else await window.PX_MODULE_API.create(module); location.replace('modules.html'); }
    catch (e) { err(e.message || 'Could not save module.'); status(''); $('module-save').disabled = false; }
  });
  init();
})();
