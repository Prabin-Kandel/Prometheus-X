(() => {
  const page = location.pathname.split('/').pop();
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = {
    modules: [],
    readings: [],
    alerts: [],
    realtime: null
  };

  async function loadReferenceData() {
    const [modules, alerts] = await Promise.all([
      PX_API.table('modules', 'select=*&order=id.asc'),
      PX_API.backend.alerts('open', 20)
    ]);

    if (modules.ok) {
      state.modules = Array.isArray(modules.data) ? modules.data : [];
    }

    if (alerts.ok) {
      state.alerts = Array.isArray(alerts.data) ? alerts.data : [];
    }

    populateModules();
    populateMeasurements();
    updateOverview();
    await loadReadings();
    updateAlertState();
  }

  async function loadReadings(moduleId = null) {
    const result = await PX_API.backend.readings(moduleId, 100);

    if (result.ok) {
      state.readings = Array.isArray(result.data) ? result.data : [];
      renderReadingState();
      updateOverview();
    }

    return result;
  }

  function updateOverview() {
    if (page !== 'overview.html') return;

    const values = $$('.metric .value');

    if (values[0]) {
      values[0].textContent = String(state.modules.length);
      values[0]
        .closest('.metric')
        ?.querySelector('.sub')
        ?.replaceChildren(
          document.createTextNode(
            state.modules.length
              ? 'Registered in Supabase'
              : 'No modules registered'
          )
        );
    }

    if (values[1]) {
      const latest = state.readings[0];
      values[1].textContent = latest && Number.isFinite(Number(latest.value))
        ? `${Number(latest.value)} ${latest.unit || ''}`.trim()
        : '—';
      values[1]
        .closest('.metric')
        ?.querySelector('.sub')
        ?.replaceChildren(document.createTextNode(latest ? 'Latest stored reading' : 'No telemetry received'));
    }
  }

  function populateMeasurements() {
    const measurementSelects = $$('.form-row select').filter(select =>
      select.options.length &&
      [...select.options].some(option =>
        /measurement/i.test(option.textContent || '')
      )
    );

    const measurements = [
      ['temperature', 'Temperature'],
      ['humidity', 'Humidity'],
      ['pressure', 'Pressure'],
      ['soil_moisture', 'Soil Moisture'],
      ['wind_speed', 'Wind Speed'],
      ['wind_direction', 'Wind Direction'],
      ['pm1', 'PM1.0'],
      ['pm25', 'PM2.5'],
      ['pm10', 'PM10'],
      ['mq2', 'MQ-2 Reading']
    ];

    measurementSelects.forEach(select => {
      const current = select.value;
      select.innerHTML = '';

      const all = document.createElement('option');
      all.value = 'All measurements';
      all.textContent = 'All measurements';
      select.appendChild(all);

      measurements.forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        select.appendChild(option);
      });

      if ([...select.options].some(option => option.value === current)) {
        select.value = current;
      }
    });
  }

  function populateModules() {
    $$('.module-select .select').forEach(select => {
      const current = select.value;
      const includeAll = page === 'past-data.html';

      select.innerHTML = '';

      if (includeAll) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'All modules';
        select.appendChild(option);
      }

      if (!state.modules.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'No modules registered';
        select.appendChild(option);
      } else {
        state.modules.forEach(module => {
          const option = document.createElement('option');
          option.value = module.id;
          option.textContent = module.name || module.id;
          select.appendChild(option);
        });
      }

      if (
        current &&
        [...select.options].some(option => option.value === current)
      ) {
        select.value = current;
      }
    });
  }

  function renderReadingState() {
    const empty = $('.empty');
    const tag = $('.topbar .tag');

    if (tag && state.readings.length) {
      tag.textContent = 'LIVE DATA AVAILABLE';
    }

    if (!empty || state.readings.length) return;

    const content = empty.querySelector('div');

    if (content && page === 'past-data.html') {
      content.innerHTML =
        '<strong>No historical readings</strong>No real telemetry records are available yet.';
    }
  }

  function updateAlertState() {
    if (!state.alerts.length) return;

    const tag = $('.topbar .tag');

    if (tag && !state.readings.length) {
      tag.textContent = `${state.alerts.length} OPEN ALERT${
        state.alerts.length === 1 ? '' : 'S'
      }`;
    }
  }

  function filterPastData() {
    const input = $('.form-row input');
    const selects = $$('.form-row select');
    const query = (input?.value || '').trim().toLowerCase();
    const measurement = selects[0]?.value || 'All measurements';
    const moduleId = $('.module-select .select')?.value || '';

    const filtered = state.readings.filter(reading => {
      const moduleMatches = !moduleId || reading.module_id === moduleId;
      const textMatches =
        !query ||
        String(reading.module_id).toLowerCase().includes(query) ||
        String(reading.recorded_at).toLowerCase().includes(query);

      if (!moduleMatches || !textMatches) return false;

      if (measurement === 'All measurements') return true;
      return reading[measurement] !== null && reading[measurement] !== undefined;
    });

    const empty = $('.empty');

    if (!empty) return;

    const content = empty.querySelector('div');

    if (content) {
      content.innerHTML = filtered.length
        ? `<strong>${filtered.length} reading${
            filtered.length === 1 ? '' : 's'
          } available</strong>Real telemetry is stored in Supabase.`
        : '<strong>No historical readings</strong>No real telemetry records match the current filter.';
    }
  }

  $$('.module-select .select').forEach(select => {
    select.addEventListener('change', async event => {
      await loadReadings(event.currentTarget.value || null);

      if (page === 'prediction.html') {
        const selected = state.modules.find(
          module => module.id === event.currentTarget.value
        );
        const stateElement = $('#map-state');

        if (stateElement) {
          stateElement.textContent = selected?.latitude && selected?.longitude
            ? 'Real module coordinates available.'
            : 'No real module coordinates available.';
        }
      }
    });
  });

  if (page === 'past-data.html') {
    $('.form-row input')?.addEventListener('input', filterPastData);
    $$('.form-row select').forEach(select => {
      select.addEventListener('change', filterPastData);
    });
  }

  if (page === 'analysis.html') {
    $$('select').forEach(select => {
      select.addEventListener('change', async event => {
        const tag = $('.tag');
        const result = await loadReadings(event.currentTarget.value || null);

        if (tag) {
          tag.textContent = result.ok && state.readings.length
            ? 'LIVE DATA AVAILABLE'
            : 'WAITING FOR LIVE DATA';
        }
      });
    });
  }

  state.realtime = PX_API.backend.subscribe('sensor_readings', async payload => {
    if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
      await loadReadings($('.module-select .select')?.value || null);
    }
  });

  PX_API.backend.subscribe('alerts', async payload => {
    if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
      const result = await PX_API.backend.alerts('open', 20);
      if (result.ok) {
        state.alerts = Array.isArray(result.data) ? result.data : [];
        updateAlertState();
      }
    }
  });

  window.PX_AUTHORIZED_WORKSPACE = state;

  loadReferenceData().catch(error => {
    console.warn('Prometheus X backend unavailable:', error);
    const status = $('.topbar .tag');

    if (status) {
      status.textContent = 'BACKEND DEGRADED';
    }
  });
})();
