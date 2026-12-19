(() => {
  const list = document.querySelector('#admin-report-list');
  if (!list) return;
  const count = document.querySelector('#report-new-count');
  const statusLine = document.querySelector('#admin-report-status');
  const refreshButton = document.querySelector('#refresh-reports');
  const searchInput = document.querySelector('#report-search');
  const statusFilter = document.querySelector('#report-status-filter');
  const exportButton = document.querySelector('#export-reports');
  const config = () => window.PX_SUPABASE_CONFIG || {};
  let reports = [];
  let loading = false;

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const date = value => {
    if (!value) return '—';
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString();
  };
  const statusLabel = value => ({ new: 'New', reviewed: 'Reviewed', resolved: 'Resolved' })[value] || value;
  const setStatus = (message, type = '') => {
    if (!statusLine) return;
    statusLine.textContent = message;
    statusLine.dataset.state = type;
  };

  async function request(action, extra = {}) {
    const settings = config();
    const token = sessionStorage.getItem('px_admin_session') || '';
    if (!settings.url || !settings.publishableKey) throw new Error('Supabase configuration is missing.');
    if (token.length < 32) throw new Error('Admin session missing. Sign in again.');
    const response = await fetch(`${settings.url}/functions/v1/px-reports`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: settings.publishableKey,
        Authorization: `Bearer ${settings.publishableKey}`
      },
      body: JSON.stringify({ action, session_token: token, ...extra })
    });
    let result;
    try { result = await response.json(); }
    catch { throw new Error('The report service returned an unreadable response.'); }
    if (!response.ok || result?.error) throw new Error(result?.error || 'Report operation failed.');
    return result;
  }

  function render() {
    const newCount = reports.filter(report => report.status === 'new').length;
    if (count) count.textContent = `${newCount} NEW`;
    if (!reports.length) {
      list.innerHTML = '<div class="empty"><div><strong>No reports yet</strong>Authorized-user reports will appear here after the first successful submission.</div></div>';
      return;
    }
    const term = String(searchInput?.value || '').trim().toLowerCase();
    const status = String(statusFilter?.value || 'all');
    const visibleReports = reports.filter(report => {
      const haystack = [report.subject, report.submitter_name, report.submitter_email, report.message, report.category].join(' ').toLowerCase();
      return (!term || haystack.includes(term)) && (status === 'all' || String(report.status || 'new') === status);
    });
    if (!visibleReports.length) {
      list.innerHTML = '<div class="empty"><div><strong>No matching reports</strong>Try another search term or status filter.</div></div>';
      return;
    }

    list.innerHTML = visibleReports.map(report => {
      const status = String(report.status || 'new');
      const accountId = report.submitter_user_id || 'Account record unavailable';
      const actionButtons = status === 'new'
        ? `<button class="px-mini-btn" data-report-status="reviewed" data-report-id="${escapeHtml(report.id)}">Mark reviewed</button><button class="px-mini-btn" data-report-status="resolved" data-report-id="${escapeHtml(report.id)}">Resolve</button>`
        : status === 'reviewed'
          ? `<button class="px-mini-btn" data-report-status="new" data-report-id="${escapeHtml(report.id)}">Reopen</button><button class="px-mini-btn" data-report-status="resolved" data-report-id="${escapeHtml(report.id)}">Resolve</button>`
          : `<button class="px-mini-btn" data-report-status="new" data-report-id="${escapeHtml(report.id)}">Reopen report</button>`;
      return `<article class="report-item" data-status="${escapeHtml(status)}">
        <div class="report-item-head"><div><span class="report-category">${escapeHtml(report.category)}</span><h3>${escapeHtml(report.subject)}</h3></div><span class="report-status-badge status-${escapeHtml(status)}">${escapeHtml(statusLabel(status))}</span></div>
        <div class="report-sender-grid"><div><span>SUBMITTED BY</span><strong>${escapeHtml(report.submitter_name)}</strong></div><div><span>VERIFIED EMAIL</span><strong>${escapeHtml(report.submitter_email)}</strong></div><div><span>SUBMITTED</span><strong>${escapeHtml(date(report.created_at))}</strong></div></div>
        <div class="report-message">${escapeHtml(report.message)}</div>
        <details class="report-account-details"><summary>Account and record details</summary><dl><dt>Authorized account ID</dt><dd>${escapeHtml(accountId)}</dd><dt>Report ID</dt><dd>${escapeHtml(report.id)}</dd><dt>Last updated</dt><dd>${escapeHtml(date(report.updated_at))}</dd>${report.reviewed_at ? `<dt>Reviewed</dt><dd>${escapeHtml(date(report.reviewed_at))}</dd>` : ''}${report.resolved_at ? `<dt>Resolved</dt><dd>${escapeHtml(date(report.resolved_at))}</dd>` : ''}</dl></details>
        <div class="report-actions">${actionButtons}</div>
      </article>`;
    }).join('');
  }

  async function load() {
    if (loading) return;
    loading = true;
    refreshButton && (refreshButton.disabled = true);
    setStatus('Loading reports…');
    try {
      const result = await request('list');
      reports = Array.isArray(result.reports) ? result.reports : [];
      render();
      setStatus(`Loaded ${reports.length} report${reports.length === 1 ? '' : 's'}.`, 'success');
    } catch (error) {
      list.innerHTML = `<div class="empty"><div><strong>Could not load reports</strong>${escapeHtml(error.message || 'Report service unavailable.')}</div></div>`;
      if (count) count.textContent = 'UNAVAILABLE';
      setStatus('Check that the reports SQL migration is applied and the px-reports Edge Function is deployed.', 'error');
    } finally {
      loading = false;
      refreshButton && (refreshButton.disabled = false);
    }
  }

  refreshButton?.addEventListener('click', load);
  searchInput?.addEventListener('input', render);
  statusFilter?.addEventListener('change', render);
  exportButton?.addEventListener('click', () => {
    if (!reports.length) { setStatus('There are no loaded reports to export.', 'error'); return; }
    const columns = ['id','subject','category','status','submitter_name','submitter_email','message','created_at','updated_at'];
    const quote = value => '"' + String(value ?? '').replace(/"/g, '""').replace(/[\r\n]+/g, ' ') + '"';
    const csv = [columns.join(','), ...reports.map(report => columns.map(key => quote(report[key])).join(','))].join('\r\n');
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'prometheus-x-reports.csv'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    setStatus(`Exported ${reports.length} loaded report${reports.length === 1 ? '' : 's'} to CSV.`, 'success');
  });
  list.addEventListener('click', async event => {
    const button = event.target.closest('[data-report-status][data-report-id]');
    if (!button || button.disabled) return;
    const reportId = button.dataset.reportId;
    const nextStatus = button.dataset.reportStatus;
    if (!window.confirm(`Change this report status to ${statusLabel(nextStatus)}?`)) return;
    const previousText = button.textContent;
    button.disabled = true;
    button.textContent = 'Saving…';
    setStatus('Updating report status…');
    try {
      await request('update_status', { id: reportId, status: nextStatus });
      reports = reports.map(report => report.id === reportId ? { ...report, status: nextStatus, updated_at: new Date().toISOString(), reviewed_at: nextStatus === 'new' ? null : new Date().toISOString(), resolved_at: nextStatus === 'resolved' ? new Date().toISOString() : null } : report);
      render();
      setStatus(`Report marked ${statusLabel(nextStatus).toLowerCase()}.`, 'success');
    } catch (error) {
      button.disabled = false;
      button.textContent = previousText;
      setStatus(error.message || 'Could not update report status.', 'error');
    }
  });

  load();
})();
