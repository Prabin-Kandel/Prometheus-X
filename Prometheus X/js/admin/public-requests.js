(() => {
  'use strict';
  const cfg = window.PX_MODULES_CONFIG || {};
  const list = document.querySelector('#public-request-list');
  const statusLine = document.querySelector('#public-request-status');
  const filter = document.querySelector('#public-request-filter');
  const refresh = document.querySelector('#public-request-refresh');
  const count = document.querySelector('#public-request-count');
  let requests = [];
  let busy = false;

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const date = value => { const d = new Date(value); return value && !Number.isNaN(d.getTime()) ? d.toLocaleString() : '—'; };
  const setStatus = (message, state = '') => { if (statusLine) { statusLine.textContent = message; statusLine.dataset.state = state; } };

  async function request(action, extra = {}) {
    if (!cfg.supabaseUrl || !cfg.publishableKey) throw new Error('Project B configuration is missing.');
    const token = sessionStorage.getItem('px_admin_session') || '';
    if (token.length < 32) throw new Error('Admin session missing. Sign in again.');
    const response = await fetch(`${cfg.supabaseUrl}/functions/v1/px-public-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.publishableKey, Authorization: `Bearer ${cfg.publishableKey}` },
      body: JSON.stringify({ action, session_token: token, ...extra })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.error) throw new Error(body.error || `Public request service failed (HTTP ${response.status}).`);
    return body;
  }

  function render() {
    const selected = String(filter?.value || 'all');
    const shown = requests.filter(item => selected === 'all' || item.status === selected);
    if (count) count.textContent = `${requests.filter(item => item.status === 'pending').length} PENDING`;
    if (!shown.length) {
      list.innerHTML = `<div class="empty"><div><strong>${requests.length ? 'No matching requests' : 'No public requests yet'}</strong>${requests.length ? 'Choose another status filter.' : 'New public access requests will appear here after the Project B function and migration are deployed.'}</div></div>`;
      return;
    }
    list.innerHTML = shown.map(item => {
      const status = ['pending','approved','rejected'].includes(item.status) ? item.status : 'pending';
      return `<article class="px-public-request" data-request-id="${escapeHtml(item.id)}">
        <header class="px-public-request-head"><div><span class="px-public-request-status status-${status}">${escapeHtml(status)}</span><h3>${escapeHtml(item.name)}</h3></div><time>${escapeHtml(date(item.created_at))}</time></header>
        <div class="px-public-request-meta"><span><b>Email</b><a href="mailto:${escapeHtml(item.email)}">${escapeHtml(item.email)}</a></span><span><b>Purpose</b>${escapeHtml(item.purpose)}</span></div>
        <p class="px-public-request-message">${escapeHtml(item.message)}</p>
        <details><summary>Request details</summary><p>Request ID: ${escapeHtml(item.id)}</p><p>Last updated: ${escapeHtml(date(item.updated_at))}</p>${item.reviewed_by ? `<p>Reviewed by: ${escapeHtml(item.reviewed_by)}</p>` : ''}</details>
        <div class="px-public-request-actions">${status !== 'pending' ? `<button class="px-mini-btn" data-next-status="pending" data-id="${escapeHtml(item.id)}">Mark pending</button>` : ''}${status !== 'approved' ? `<button class="px-mini-btn" data-next-status="approved" data-id="${escapeHtml(item.id)}">Approve request</button>` : ''}${status !== 'rejected' ? `<button class="px-mini-btn" data-next-status="rejected" data-id="${escapeHtml(item.id)}">Reject request</button>` : ''}</div>
      </article>`;
    }).join('');
  }

  async function load() {
    if (busy) return;
    busy = true; if (refresh) refresh.disabled = true;
    setStatus('Loading public requests…');
    try {
      const result = await request('list');
      requests = Array.isArray(result.requests) ? result.requests : [];
      render(); setStatus(`Loaded ${requests.length} request${requests.length === 1 ? '' : 's'}.`, 'success');
    } catch (error) {
      list.innerHTML = `<div class="empty"><div><strong>Could not load public requests</strong>${escapeHtml(error.message || 'The Project B service is unavailable.')}</div></div>`;
      if (count) count.textContent = 'UNAVAILABLE';
      setStatus('Check the Project B migration, function deployment, and function secrets.', 'error');
    } finally { busy = false; if (refresh) refresh.disabled = false; }
  }

  refresh?.addEventListener('click', load);
  filter?.addEventListener('change', render);
  list?.addEventListener('click', async event => {
    const button = event.target.closest('[data-next-status][data-id]');
    if (!button || button.disabled) return;
    const status = button.dataset.nextStatus;
    if (!window.confirm(`Change this request status to ${status}? This does not automatically grant website access.`)) return;
    button.disabled = true; const old = button.textContent; button.textContent = 'Saving…';
    try {
      await request('update_status', { id: button.dataset.id, status });
      const result = await request('list'); requests = Array.isArray(result.requests) ? result.requests : [];
      render(); setStatus(`Request marked ${status}.`, 'success');
    } catch (error) { button.disabled = false; button.textContent = old; setStatus(error.message || 'Could not update request status.', 'error'); }
  });
  load();
})();
