(() => {
  const pageSegment = decodeURIComponent(location.pathname).replace(/\/+$/, '').split('/').pop() || '';
  const page = /\.html$/i.test(pageSegment) ? pageSegment.toLowerCase() : `${pageSegment.toLowerCase()}.html`;
  const $ = (selector, root = document) => root.querySelector(selector);
  const toast = (message, type = 'info') => window.PX_UI?.toast(message, type);
  const escapeHtml = value =>
    String(value ?? '').replace(/[&<>'"]/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    })[character]);

  const tableMap = {
    users: 'authorized_users',
    modules: 'modules'
  };

  const cache = {
    users: [],
    modules: []
  };

  async function authorizedUsersRequest(action, payload = {}) {
    const token = sessionStorage.getItem('px_admin_session');
    if (!token || token.length < 32) throw new Error('Admin session missing. Sign in again.');
    const config = window.PX_SUPABASE_CONFIG || {};
    if (!config.url || !config.publishableKey) throw new Error('Supabase configuration is missing.');
    const response = await fetch(`${config.url}/functions/v1/px-authorized-users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}` },
      body: JSON.stringify({ action, session_token: token, ...payload })
    });
    let body;
    try { body = await response.json(); } catch { throw new Error('Authorized-user service returned an invalid response.'); }
    if (!response.ok || body.error) throw new Error(body.error || 'Authorized-user operation failed.');
    return body;
  }

  async function load(kind) {
    if (kind === 'users') {
      const result = await authorizedUsersRequest('list');
      cache.users = Array.isArray(result.users) ? result.users : [];
      return cache.users;
    }
    const table = tableMap[kind];
    const ordered = await PX_API.table(table, 'select=*&order=created_at.desc');

    if (ordered.ok) {
      cache[kind] = Array.isArray(ordered.data) ? ordered.data : [];
      return cache[kind];
    }

    const fallback = await PX_API.table(table, 'select=*');

    if (fallback.ok) {
      cache[kind] = Array.isArray(fallback.data) ? fallback.data : [];
      return cache[kind];
    }

    throw new Error(fallback.error || `Unable to load ${table}`);
  }

  function setPanel(html) {
    const card = $('.admin-card.card');
    if (card) card.innerHTML = html;
  }

  function openModal(title, subtitle, fields, onSubmit) {
    const backdrop = document.createElement('div');
    backdrop.className = 'px-modal-backdrop';

    const modal = document.createElement('section');
    modal.className = 'px-modal';
    modal.innerHTML = `
      <div class="px-modal-head">
        <div>
          <h2>${escapeHtml(title)}</h2>
          <p>${escapeHtml(subtitle)}</p>
        </div>
        <button type="button" class="px-modal-close" aria-label="Close">×</button>
      </div>
      <form class="px-form">
        ${fields
          .map(field => {
            const required = field.required ? 'required' : '';
            const placeholder = escapeHtml(field.placeholder || '');

            if (field.type === 'textarea') {
              return `
                <label>
                  ${escapeHtml(field.label)}
                  <textarea name="${escapeHtml(field.name)}" ${required} placeholder="${placeholder}"></textarea>
                </label>
              `;
            }

            if (field.type === 'select') {
              const options = (field.options || [])
                .map(option => {
                  const value = option[0] ?? option;
                  const label = option[1] ?? option;
                  return `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;
                })
                .join('');

              return `
                <label>
                  ${escapeHtml(field.label)}
                  <select name="${escapeHtml(field.name)}" ${required}>
                    ${options}
                  </select>
                </label>
              `;
            }

            return `
              <label>
                ${escapeHtml(field.label)}
                <input
                  type="${escapeHtml(field.type || 'text')}"
                  name="${escapeHtml(field.name)}"
                  ${required}
                  placeholder="${placeholder}"
                >
              </label>
            `;
          })
          .join('')}
        <div class="px-form-error"></div>
        <div class="px-form-actions">
          <button type="button" class="btn ghost px-cancel">Cancel</button>
          <button class="btn primary" type="submit">Save</button>
        </div>
      </form>
    `;

    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    const close = () => backdrop.remove();
    modal.querySelector('.px-modal-close').onclick = close;
    modal.querySelector('.px-cancel').onclick = close;

    modal.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();

      const form = event.currentTarget;
      const error = form.querySelector('.px-form-error');
      const button = form.querySelector('button[type="submit"]');
      const values = Object.fromEntries(new FormData(form).entries());

      button.disabled = true;

      try {
        const result = await onSubmit(values);

        if (result === true) {
          close();
          await render();
          toast('Saved to Supabase.', 'success');
          return;
        }

        error.textContent = result || 'Unable to save.';
      } catch (submitError) {
        error.textContent = submitError.message || 'Unable to save.';
      }

      button.disabled = false;
    });

    modal.querySelector('input, select, textarea')?.focus();
  }

  const created = item =>
    item.created_at ? new Date(item.created_at).toLocaleDateString() : '—';

  const rows = kind => cache[kind] || [];

  function renderUsers() {
    const records = rows('users');
    const html = records
      .map((user, index) => {
        const active =
          String(user.status || '').toLowerCase() === 'active' ||
          user.is_active === true;

        return `
          <tr>
            <td>${escapeHtml(user.email)}</td>
            <td><span class="px-badge">${escapeHtml(user.status || 'inactive')}</span></td>
            <td>${escapeHtml(created(user))}</td>
            <td>
              <div class="px-row-actions">
                <button class="px-mini-btn" data-action="toggle-user" data-i="${index}">
                  ${active ? 'Deactivate' : 'Reactivate'}
                </button>
                <button class="px-mini-btn" data-action="remove-user" data-i="${index}">
                  Remove
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    setPanel(`
      <div class="panel-head">
        <div>
          <div class="panel-title">Authorized identities</div>
          <div class="panel-sub">Supabase-backed authorization registry. Database RLS remains the security boundary.</div>
        </div>
        <button class="btn primary" data-action="add-user">Add authorized email</button>
      </div>
      ${
        html
          ? `
            <table class="px-demo-table">
              <thead>
                <tr><th>Email</th><th>Status</th><th>Created</th><th>Actions</th></tr>
              </thead>
              <tbody>${html}</tbody>
            </table>
          `
          : '<div class="px-empty">No authorized users returned by Supabase.</div>'
      }
    `);
  }

  async function render() {
    try {
      if (page === 'users.html') {
        await load('users');
        renderUsers();
      } else if (page === 'modules.html') {
        await load('modules');
        renderModules();
      }
    } catch (error) {
      setPanel(
        `<div class="px-empty">Unable to load backend data: ${escapeHtml(error.message)}</div>`
      );
    }
  }

  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;

    const index = Number(button.dataset.i);
    const kind =
      page === 'users.html'
        ? 'users'
        : 'modules';
    const item = cache[kind]?.[index];
    const action = button.dataset.action;

    if (action === 'add-user') {
      openModal(
        'Add authorized email',
        'Only an active Admin can create an approved identity.',
        [
          {
            name: 'email',
            label: 'Email address',
            type: 'email',
            required: true,
            placeholder: 'operator@example.com'
          }
        ],
        async values => {
          const email = values.email.trim().toLowerCase();

          if (!/^\S+@\S+\.\S+$/.test(email)) {
            return 'Enter a valid email address.';
          }

          await authorizedUsersRequest('add', { email });
          return true;
        }
      );
      return;
    }

    if (action === 'toggle-user' && item) {
      const active = String(item.status || '').toLowerCase() === 'active';
      try {
        await authorizedUsersRequest('set_status', { email: item.email, status: active ? 'inactive' : 'active' });
        await render();
        toast('User status updated.', 'success');
      } catch (error) { toast(error.message || 'Update failed.', 'error'); }
      return;
    }

    if (action === 'remove-user' && item && confirm('Remove this authorized email?')) {
      try {
        await authorizedUsersRequest('remove', { email: item.email });
        await render();
        toast('Authorized email removed.', 'success');
      } catch (error) { toast(error.message || 'Remove failed.', 'error'); }
      return;
    }

    if (action === 'add-module') {
      openModal(
        'Register module',
        'Registers a real module record; telemetry remains separate.',
        [
          {
            name: 'module_code',
            label: 'Module code',
            required: true,
            placeholder: 'MODULE 01'
          },
          {
            name: 'name',
            label: 'Display name',
            required: true,
            placeholder: 'Field Module 01'
          },
          {
            name: 'type',
            label: 'Module type',
            type: 'select',
            options: [
              ['field', 'Field module'],
              ['receiver', 'Receiver / gateway']
            ]
          },
          {
            name: 'location',
            label: 'Location metadata',
            placeholder: 'Site label or area'
          },
          {
            name: 'status',
            label: 'Initial status',
            type: 'select',
            options: [
              ['active', 'Active'],
              ['inactive', 'Inactive'],
              ['maintenance', 'Maintenance']
            ]
          }
        ],
        async values => {
          const code = values.module_code.trim().toUpperCase();

          if (!['MODULE 01', 'MODULE 02', 'RECEIVER'].includes(code)) {
            return 'Use MODULE 01, MODULE 02, or RECEIVER.';
          }

          const r = await PX_API.insert('modules', {
            module_code: code,
            name: values.name.trim(),
            type: values.type,
            location: values.location?.trim() || null,
            status: values.status
          });

          return r.ok ? true : r.error || 'Unable to register module.';
        }
      );
      return;
    }

    if (action === 'remove-module' && item && confirm('Remove this module?')) {
      const query = `id=eq.${encodeURIComponent(item.id)}`;
      const r = await PX_API.remove('modules', query);

      if (r.ok) {
        await render();
        toast('Module removed.', 'success');
      } else {
        toast(r.error || 'Remove failed.', 'error');
      }
      return;
    }

  });

  render();
})();

// Backend Stage 2 dashboard/monitoring data layer.
(async () => {
  const pageSegment = decodeURIComponent(location.pathname).replace(/\/+$/, '').split('/').pop() || '';
  const page = /\.html$/i.test(pageSegment) ? pageSegment.toLowerCase() : `${pageSegment.toLowerCase()}.html`;
  const $ = (selector, root = document) => root.querySelector(selector);

  if (page === 'dashboard.html') {
    const result = await PX_API.backend.summary();

    if (!result.ok || !result.data) return;

    const summary = Array.isArray(result.data) ? result.data[0] : result.data;
    if (!summary) return;

    const values = [...document.querySelectorAll('.metric .value')];
    const subs = [...document.querySelectorAll('.metric .sub')];

    if (values[0]) values[0].textContent = String(summary.authorized_users ?? 0);
    if (values[1]) values[1].textContent = String(summary.registered_modules ?? 0);
    if (values[2]) values[2].textContent = String(summary.open_alerts ?? 0);

    if (subs[0]) {
      subs[0].textContent = `${summary.active_authorized_users ?? 0} active`;
    }

    if (subs[1]) {
      subs[1].textContent = `${summary.telemetry_records ?? 0} stored readings`;
    }

    if (subs[2]) {
      subs[2].textContent = summary.open_alerts
        ? 'Requires review'
        : 'No open alert state';
    }
  }

  if (page === 'alerts.html') {
    const result = await PX_API.backend.alerts(null, 100);
    const card = $('.admin-card.card');

    if (!result.ok || !card) return;

    const alerts = Array.isArray(result.data) ? result.data : [];

    if (!alerts.length) return;

    const escapeHtml = value =>
      String(value ?? '').replace(/[&<>'"]/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
      })[character]);

    card.innerHTML = `
      <div class="panel-head">
        <div>
          <div class="panel-title">Alert registry</div>
          <div class="panel-sub">Real alert records stored in Supabase.</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Module</th>
              <th>Severity</th>
              <th>Status</th>
              <th>Message</th>
            </tr>
          </thead>
          <tbody>
            ${alerts
              .map(
                alert => `
                  <tr>
                    <td>${escapeHtml(
                      new Date(alert.occurred_at).toLocaleString()
                    )}</td>
                    <td>${escapeHtml(alert.module_id || '—')}</td>
                    <td>${escapeHtml(alert.severity)}</td>
                    <td>${escapeHtml(alert.status)}</td>
                    <td>${escapeHtml(alert.message || alert.title)}</td>
                  </tr>
                `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }
})();
