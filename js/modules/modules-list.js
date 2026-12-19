(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let modules = [];
  let busy = false;

  function setMessage(text, state = '') {
    $('module-list-status').textContent = text || '';
    $('module-list-status').dataset.state = state;
  }
  function factorName(value) {
    const names = {
      temperature: 'Temperature', relative_humidity: 'Relative humidity', wind_speed: 'Wind speed',
      wind_direction: 'Wind direction', atmospheric_pressure: 'Atmospheric pressure',
      soil_moisture: 'Soil moisture', pm1: 'PM1.0', pm25: 'PM2.5', pm10: 'PM10', mq2_raw: 'MQ-2 raw ADC'
    };
    return names[value] || value;
  }
  function formatDate(value) {
    if (!value) return 'Not available';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
  }
  function render() {
    $('module-total').textContent = String(modules.length);
    $('module-active').textContent = String(modules.filter(m => m.status === 'active').length);
    $('module-inactive').textContent = String(modules.filter(m => ['disabled', 'retired'].includes(m.status)).length);
    if (!modules.length) {
      $('module-list').innerHTML = '<div class="module-empty"><strong>No modules registered yet</strong>Create your first module to add its identity and supported measurement factors.</div>';
      return;
    }
    $('module-list').innerHTML = modules.map(module => {
      const factorValues = Array.isArray(module.factors) ? module.factors.map(f => typeof f === 'string' ? f : f.factor_key).filter(Boolean) : [];
      const factorMarkup = factorValues.length
        ? factorValues.map(f => `<span class="module-factor-pill">${esc(factorName(f))}</span>`).join('')
        : '<span class="module-muted">No factors configured</span>';
      const statusActions = module.status === 'retired'
        ? '<span class="module-muted">Retired modules are read-only.</span>'
        : `<button class="btn ghost" type="button" data-edit-module="${esc(module.id)}">Edit</button>
           ${module.status === 'active'
             ? `<button class="btn ghost" type="button" data-module-status="disabled" data-module-id="${esc(module.id)}">Disable</button>`
             : `<button class="btn ghost" type="button" data-module-status="active" data-module-id="${esc(module.id)}">Set active</button>`}
           <button class="btn ghost" type="button" data-module-status="retired" data-module-id="${esc(module.id)}">Retire</button>`;
      return `<article class="module-registry-item">
        <div class="module-registry-top"><div><span class="module-id-label">${esc(module.module_code)}</span><h2>${esc(module.name)}</h2></div><span class="module-state" data-status="${esc(module.status)}">${esc(module.status)}</span></div>
        <p class="module-description">${esc(module.description || 'No description provided.')}</p>
        <p><strong>Location:</strong> ${esc(module.location || 'Not specified')}</p>
        <p><strong>Created:</strong> ${esc(formatDate(module.created_at))}</p>
        <div class="module-factor-list">${factorMarkup}</div>
        <div class="module-registry-actions">${statusActions}</div>
      </article>`;
    }).join('');
  }
  async function load() {
    if (busy) return;
    busy = true;
    $('module-refresh').disabled = true;
    setMessage('Loading modules from Project B…');
    try {
      const result = await window.PX_MODULE_API.list();
      modules = Array.isArray(result.modules) ? result.modules : [];
      render();
      setMessage(`${modules.length} module${modules.length === 1 ? '' : 's'} loaded from Project B.`, 'success');
    } catch (error) {
      setMessage(error?.message || 'Could not load modules from Project B.', 'error');
      $('module-list').innerHTML = '<div class="module-empty"><strong>Could not load the registry</strong>Check the message above. Your existing module records have not been changed.</div>';
    } finally {
      busy = false;
      $('module-refresh').disabled = false;
    }
  }
  $('module-refresh').addEventListener('click', load);
  $('module-list').addEventListener('click', async event => {
    const editButton = event.target.closest('[data-edit-module]');
    if (editButton) {
      location.href = `module-add.html?id=${encodeURIComponent(editButton.dataset.editModule)}`;
      return;
    }
    const statusButton = event.target.closest('[data-module-status]');
    if (!statusButton || statusButton.disabled) return;
    const nextStatus = statusButton.dataset.moduleStatus;
    const moduleId = statusButton.dataset.moduleId;
    if (nextStatus === 'retired' && !window.confirm('Retire this module? Retired modules become read-only and cannot be reactivated.')) return;
    statusButton.disabled = true;
    setMessage(`Updating module status to ${nextStatus}…`);
    try {
      await window.PX_MODULE_API.setStatus(moduleId, nextStatus);
      setMessage('Module status updated.', 'success');
      await load();
    } catch (error) {
      setMessage(error?.message || 'Could not update module status.', 'error');
      statusButton.disabled = false;
    }
  });
  (async () => { if (await window.PX_MODULE_API.requireSession()) await load(); })();
})();
