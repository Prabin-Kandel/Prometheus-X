
(() => {
  'use strict';

  const pageSegment = decodeURIComponent(location.pathname)
    .replace(/\/+$/, '')
    .split('/')
    .pop() || '';

  const page = /\.html$/i.test(pageSegment)
    ? pageSegment.toLowerCase()
    : `${pageSegment.toLowerCase()}.html`;

  if (!['overview.html', 'prediction.html', 'past-data.html'].includes(page)) return;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const state = {
    modules: [],
    events: [],
    readings: [],
    predictions: [],
    selectedModuleId: ''
  };

  let readingRequestInFlight = false;
  let queuedModuleId = null;
  let readingRequestSequence = 0;

  const factorAliases = {
    temperature: ['temperature'],
    relative_humidity: ['humidity', 'relative humidity', 'relative_humidity'],
    humidity: ['humidity'],
    atmospheric_pressure: ['pressure', 'atmospheric_pressure'],
    pressure: ['pressure'],
    soil_moisture: ['soil moisture', 'soil_moisture'],
    wind_speed: ['wind speed', 'wind_speed'],
    wind_direction: ['wind direction', 'wind_direction'],
    pm1: ['pm1.0', 'pm1'],
    pm25: ['pm2.5', 'pm25', 'pm2_5'],
    pm2_5: ['pm2.5', 'pm25', 'pm2_5'],
    pm10: ['pm10'],
    mq2: ['mq-2', 'mq2', 'mq2_raw'],
    mq2_raw: ['mq-2', 'mq2', 'mq2_raw']
  };

  const labels = {
    temperature: 'Temperature',
    relative_humidity: 'Humidity',
    humidity: 'Humidity',
    atmospheric_pressure: 'Pressure',
    pressure: 'Pressure',
    soil_moisture: 'Soil Moisture',
    wind_speed: 'Wind Speed',
    wind_direction: 'Wind Direction',
    pm1: 'PM1.0',
    pm25: 'PM2.5',
    pm2_5: 'PM2.5',
    pm10: 'PM10',
    mq2: 'MQ-2 Reading',
    mq2_raw: 'MQ-2 Reading'
  };

  const escapeHtml = value =>
    String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[char]));

  const fmt = value =>
    Number.isFinite(Number(value))
      ? Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })
      : '—';

  const statusTag = () => $('.topbar .tag');

  function flattenEvents(events) {
    return (Array.isArray(events) ? events : []).flatMap(event => {
      const nested =
        event.px_sensor_readings ??
        event.sensor_readings ??
        event.readings ??
        event.values;

      if (Array.isArray(nested)) {
        return nested.map(reading => ({
          id: reading.id || `${event.id || event.measurement_id}:${reading.factor}`,
          measurement_id: reading.measurement_id || event.id || event.measurement_id || '',
          event_id: reading.event_id || event.event_id || '',
          module_id: reading.module_id || event.module_id || '',
          device_id: reading.device_id || event.device_id || '',
          recorded_at:
            reading.recorded_at ||
            event.recorded_at ||
            reading.created_at ||
            null,
          received_at: reading.received_at || event.received_at || null,
          factor: String(
            reading.factor ??
            reading.sensor ??
            reading.key ??
            ''
          ),
          value:
            reading.value ??
            reading.reading_value ??
            reading.numeric_value,
          unit: reading.unit || reading.units || '',
          module_name:
            state.modules.find(
              module => module.id === (reading.module_id || event.module_id)
            )?.name ||
            event.module_name ||
            event.module_id ||
            ''
        }));
      }

      if (event.factor != null || event.sensor != null) {
        return [{
          ...event,
          factor: String(event.factor ?? event.sensor),
          value:
            event.value ??
            event.reading_value ??
            event.numeric_value,
          module_name:
            state.modules.find(module => module.id === event.module_id)?.name ||
            event.module_name ||
            event.module_id ||
            ''
        }];
      }

      return [];
    }).sort((a, b) =>
      Date.parse(b.recorded_at || 0) -
      Date.parse(a.recorded_at || 0)
    );
  }

  async function fetchModules() {
    const result = await window.PX_PROJECT_B_AUTHORIZED.listModules();

    state.modules = Array.isArray(result.modules)
      ? result.modules
      : [];

    populateModules();

    updateOverview();
  }

  async function fetchFireRisk(moduleId = '') {
    if (page !== 'prediction.html') return;

    try {
      const result =
        await window.PX_PROJECT_B_AUTHORIZED.listFireRisk({
          module_id: moduleId || undefined,
          limit: 100
        });

      state.predictions = Array.isArray(result.predictions)
        ? result.predictions
        : [];

    } catch (error) {
      console.error(
        'Fire-risk prediction retrieval failed:',
        error
      );

      state.predictions = [];
    }

    updateIntelligence();
  }

  async function fetchReadings(moduleId = '', { quiet = false } = {}) {
    const requestedModuleId = moduleId || '';

    state.selectedModuleId = requestedModuleId;

    if (readingRequestInFlight) {
      queuedModuleId = requestedModuleId;
      return;
    }

    readingRequestInFlight = true;

    const sequence = ++readingRequestSequence;

    try {
      const result =
        await window.PX_PROJECT_B_AUTHORIZED.listReadings({
          module_id: requestedModuleId || undefined,
          limit: 500
        });

      if (sequence !== readingRequestSequence) return;

      if (!result || !Array.isArray(result.measurements)) {
        throw new Error(
          'Project B readings response did not include a measurements array. ' +
          'Check px-authorized-data list_readings response.'
        );
      }

      state.events = result.measurements;

      state.readings = flattenEvents(state.events).filter(
        reading =>
          !requestedModuleId ||
          reading.module_id === requestedModuleId
      );

      updateOverview();
      updateIntelligence();
      renderPastData();

      if (page === 'prediction.html') {
        await fetchFireRisk(requestedModuleId);
      }

      const tag = statusTag();

      if (tag) {
        tag.textContent = state.readings.length
          ? 'LIVE DATA AVAILABLE'
          : 'WAITING FOR TELEMETRY';
      }

    } catch (error) {
      if (sequence === readingRequestSequence) throw error;

    } finally {
      readingRequestInFlight = false;

      if (queuedModuleId !== null) {
        const nextModuleId = queuedModuleId;

        queuedModuleId = null;

        if (nextModuleId !== requestedModuleId) {
          fetchReadings(nextModuleId).catch(showError);
        }
      }
    }
  }

  function populateMeasurements() {
    const select = $$('.form-row select').find(item =>
      [...item.options].some(option =>
        /measurement/i.test(option.textContent || '')
      )
    );

    if (!select || page !== 'past-data.html') return;

    const current = select.value;

    const options = [
      ['All measurements', 'All measurements'],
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

    select.replaceChildren(
      ...options.map(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        return option;
      })
    );

    if ([...select.options].some(option => option.value === current)) {
      select.value = current;
    }
  }

  function populateModules() {
    $$('.module-select select, .module-select .select').forEach(select => {
      const oldValue = select.value;

      select.replaceChildren();

      if (page === 'past-data.html') {
        const all = document.createElement('option');
        all.value = '';
        all.textContent = 'All modules';
        select.appendChild(all);
      }

      if (!state.modules.length) {
        const empty = document.createElement('option');
        empty.value = '';
        empty.textContent = 'No active modules';
        select.appendChild(empty);

      } else {
        state.modules.forEach(module => {
          const option = document.createElement('option');

          option.value = module.id;

          option.textContent =
            `${module.name || module.module_code || 'Module'}` +
            `${module.module_code ? ` (${module.module_code})` : ''}`;

          select.appendChild(option);
        });
      }

      if ([...select.options].some(option => option.value === oldValue)) {
        select.value = oldValue;

      } else if (page !== 'past-data.html' && state.modules.length) {
        select.value = state.modules[0].id;
      }
    });
  }

  function latestFactor(factors) {
    for (const factor of factors) {
      const aliases = factorAliases[factor] || [factor];

      const found = state.readings.find(reading =>
        aliases.includes(reading.factor)
      );

      if (found) return found;
    }

    return null;
  }

  function updateOverview() {
    if (page !== 'overview.html') return;

    const values = $$('.metric .value');

    if (values[0]) {
      values[0].textContent = String(state.modules.length);
    }

    const moduleId =
      $('.module-select select')?.value ||
      state.selectedModuleId;

    const selected =
      state.modules.find(module => module.id === moduleId) ||
      state.modules[0];

    const selectedReadings = state.readings.filter(
      reading => reading.module_id === (selected?.id || moduleId)
    );

    const latest = selectedReadings[0] || state.readings[0];

    if (values[1]) {
      values[1].textContent = latest
        ? `${fmt(latest.value)} ${latest.unit}`.trim()
        : '—';
    }

    if (values[2]) {
      values[2].textContent = String(state.readings.length);
    }

    if (values[3]) {
      values[3].textContent = '—';
    }

    const metrics = $$('.metric');

    if (metrics[0]?.querySelector('.sub')) {
      metrics[0].querySelector('.sub').textContent =
        state.modules.length
          ? 'Active modules in Project B'
          : 'No active modules in Project B';
    }

    if (metrics[1]?.querySelector('.sub')) {
      metrics[1].querySelector('.sub').textContent = latest
        ? `${labels[latest.factor] || latest.factor} · ${new Date(latest.recorded_at).toLocaleString()}`
        : 'No telemetry received';
    }

    if (metrics[2]?.querySelector('.label')) {
      metrics[2].querySelector('.label').textContent =
        'Stored sensor readings';
    }

    if (metrics[2]?.querySelector('.sub')) {
      metrics[2].querySelector('.sub').textContent =
        'Readings returned for current selection';
    }

    if (metrics[3]?.querySelector('.sub')) {
      metrics[3].querySelector('.sub').textContent =
        'Alert data is not exposed by the current Project B endpoint';
    }

    const readingCards = $$('.reading-grid .reading');

    const mapping = [
      ['temperature'],
      ['relative_humidity', 'humidity'],
      ['wind_speed'],
      ['soil_moisture']
    ];

    readingCards.forEach((card, index) => {
      const reading = latestFactor(mapping[index] || []);

      const value = $('strong', card);

      if (value) {
        value.textContent = reading
          ? `${fmt(reading.value)} ${reading.unit}`.trim()
          : '—';
      }
    });

    const panelSub = $('.grid-2 .panel .panel-sub');

    if (panelSub) {
      panelSub.textContent = selected
        ? `${selected.name} (${selected.module_code}) · latest stored measurements`
        : 'No active module is available.';
    }

    const empty = $('.grid-2 .empty');

    if (empty) {
      const content = $('div', empty);

      if (content) {
        content.innerHTML = selectedReadings.length
          ? `<strong>${selectedReadings.length} stored sensor reading(s)</strong>Values shown are real records returned by Project B. Alerts and prediction status are not inferred.`
          : '<strong>Waiting for telemetry</strong>The selected module has no stored readings in the current response.';
      }
    }
  }

  function updateIntelligence() {
    if (page !== 'prediction.html') return;

    const moduleSelect = $('.module-select select');

    const selected =
      state.modules.find(
        module =>
          module.id === (moduleSelect?.value || state.selectedModuleId)
      ) ||
      state.modules[0];

    // Send Project B module and device coordinates to the map.
    if (window.PX_INTELLIGENCE_MAP?.renderModules) {
      window.PX_INTELLIGENCE_MAP.renderModules(
        state.modules,
        selected?.id || ''
      );
    }

    const selectedReadings = state.readings.filter(
      reading => reading.module_id === selected?.id
    );

    // Get the newest stored prediction for the selected module.
    const latestPrediction = state.predictions
      .filter(prediction => prediction.module_id === selected?.id)
      .sort((a, b) =>
        Date.parse(b.predicted_at || 0) -
        Date.parse(a.predicted_at || 0)
      )[0];

    // Display risk level AND actual probability percentage.
    const riskLevel = $('.risk-level');
    const riskNote = $('.risk-note');

    if (riskLevel) {
      if (latestPrediction) {
        const level = String(
          latestPrediction.risk_level || 'UNASSESSED'
        ).toUpperCase();

        const probability = Number(
          latestPrediction.fire_probability
        );

        const percentage = Number.isFinite(probability)
          ? `${probability.toFixed(2)}%`
          : 'Unavailable';

        riskLevel.textContent = `${level} — ${percentage}`;
      } else {
        riskLevel.textContent = 'UNASSESSED';
      }
    }

    if (riskNote) {
      if (latestPrediction) {
        const probability = Number(
          latestPrediction.fire_probability
        );

        const percentage = Number.isFinite(probability)
          ? `${probability.toFixed(2)}%`
          : 'Unavailable';

        const predictedAt = latestPrediction.predicted_at
          ? new Date(latestPrediction.predicted_at).toLocaleString()
          : 'Unknown';

        riskNote.textContent =
          `Fire probability: ${percentage}. ` +
          `Prediction status: ${latestPrediction.prediction_status || 'Unknown'}. ` +
          `Model: ${latestPrediction.model_version || 'Not specified'}. ` +
          `Predicted at: ${predictedAt}.`;
      } else {
        riskNote.textContent =
          'No stored fire-risk prediction is available for this module. ' +
          'The risk remains unassessed until a prediction record is generated.';
      }
    }

    const pairs = [
      ['Temperature', ['temperature']],
      ['Humidity', ['relative_humidity', 'humidity']],
      ['Pressure', ['atmospheric_pressure', 'pressure']],
      ['Soil moisture', ['soil_moisture']],
      ['Wind speed', ['wind_speed']],
      ['Wind direction', ['wind_direction']],
      ['PM2.5', ['pm25', 'pm2_5']],
      ['MQ-2', ['mq2', 'mq2_raw']]
    ];

    $$('.reading, .factor').forEach(node => {
      const text =
        (node.querySelector('b, span')?.textContent || '')
          .trim()
          .toLowerCase();

      const pair = pairs.find(
        ([label]) => label.toLowerCase() === text
      );

      if (!pair) return;

      const reading = selectedReadings.find(
        item => pair[1].includes(item.factor)
      );

      const strong = node.querySelector('strong');

      if (strong) {
        strong.textContent = reading
          ? `${fmt(reading.value)} ${reading.unit}`.trim()
          : '—';

      } else {
        const label = node.querySelector('b');

        if (label) {
          const textNodes = [...node.childNodes].filter(
            child => child.nodeType === Node.TEXT_NODE
          );

          if (textNodes.length) {
            textNodes[textNodes.length - 1].textContent = reading
              ? ` ${fmt(reading.value)} ${reading.unit}`
              : ' Awaiting measured trend';
          }
        }
      }
    });

    const title = $('.page-title h1');

    if (title && selected) {
      title.setAttribute(
        'data-selected-module',
        selected.module_code || selected.id
      );
    }

    const compass = $('.compass span:last-child');

    const wind = selectedReadings.find(
      item => item.factor === 'wind_direction'
    );

    if (compass) {
      compass.textContent =
        `Wind direction: ${wind ? `${fmt(wind.value)}°` : '—'}`;
    }
  }

  function renderPastData() {
    if (page !== 'past-data.html') return;

    const panel = $('.panel.card');

    if (!panel) return;

    const input = $('.form-row input');
    const measurementSelect = $$('.form-row select')[0];

    const moduleId = $('.module-select select')?.value || '';

    const query = (input?.value || '').trim().toLowerCase();

    const factorFilter =
      measurementSelect?.value || 'All measurements';

    const filtered = state.readings.filter(reading => {
      if (moduleId && reading.module_id !== moduleId) {
        return false;
      }

      const factorAliases = {
        humidity: ['humidity', 'relative_humidity'],
        pressure: ['pressure', 'atmospheric_pressure'],
        pm25: ['pm25', 'pm2_5'],
        mq2: ['mq2', 'mq2_raw'],
        pm1: ['pm1', 'pm1_0']
      };

      if (
        factorFilter !== 'All measurements' &&
        !(factorAliases[factorFilter] || [factorFilter])
          .includes(reading.factor)
      ) {
        return false;
      }

      const searchable =
        `${reading.module_name} ${reading.module_id} ` +
        `${reading.factor} ${reading.value} ` +
        `${reading.recorded_at} ${reading.event_id}`
          .toLowerCase();

      return !query || searchable.includes(query);
    });

    const empty = $('.empty', panel);

    if (empty) {
      empty.hidden = filtered.length > 0;
    }

    let tableWrap = $('#px-past-data-table');

    if (!tableWrap) {
      tableWrap = document.createElement('div');
      tableWrap.id = 'px-past-data-table';
      tableWrap.className = 'table-wrap';
      panel.appendChild(tableWrap);
    }

    const tag = $('.panel-head .tag', panel);

    if (tag) {
      tag.textContent =
        `${filtered.length} READING${filtered.length === 1 ? '' : 'S'}`;
    }

    tableWrap.innerHTML = filtered.length
      ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Recorded at</th>
              <th>Module</th>
              <th>Measurement</th>
              <th>Value</th>
              <th>Event ID</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(row => `
              <tr>
                <td>${escapeHtml(
                  new Date(row.recorded_at).toLocaleString()
                )}</td>
                <td>${escapeHtml(row.module_name)}</td>
                <td>${escapeHtml(labels[row.factor] || row.factor)}</td>
                <td>${escapeHtml(fmt(row.value))} ${escapeHtml(row.unit)}</td>
                <td>${escapeHtml(row.event_id || '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `
      : '';
  }

  async function init() {
    if (!window.PX_PROJECT_B_AUTHORIZED) {
      throw new Error(
        'Project B authorized-data client did not load. Check page script order.'
      );
    }

    if (statusTag()) {
      statusTag().textContent = 'LOADING PROJECT B';
    }

    await fetchModules();

    populateMeasurements();

    const select = $('.module-select select');

    const selectedId =
      page === 'past-data.html'
        ? (select?.value || '')
        : (select?.value || state.modules[0]?.id || '');

    await fetchReadings(selectedId);
  }

  $$('.module-select select, .module-select .select').forEach(select => {
    select.addEventListener('change', async () => {
      try {
        await fetchReadings(select.value || '');
      } catch (error) {
        showError(error);
      }
    });
  });

  $('.form-row input')?.addEventListener('input', renderPastData);

  $$('.form-row select').forEach(select => {
    select.addEventListener('change', renderPastData);
  });

  function showError(error) {
    console.error(
      'Prometheus X Project B workspace error:',
      error
    );

    const tag = statusTag();

    if (tag) {
      tag.textContent = 'DATA CONNECTION ERROR';
    }

    const panel = $('.main-content');

    let message = $('#px-data-error');

    if (!message && panel) {
      message = document.createElement('p');
      message.id = 'px-data-error';
      message.className = 'panel-sub';
      message.setAttribute('role', 'alert');
      panel.prepend(message);
    }

    if (message) {
      message.textContent =
        error?.message || 'Could not load Project B data.';
    }
  }

  window.PX_AUTHORIZED_WORKSPACE = state;

  init().catch(showError);

  // Refresh readings and stored predictions every 15 seconds.
  window.setInterval(() => {
    if (
      document.visibilityState !== 'visible' ||
      readingRequestInFlight ||
      !state.modules.length
    ) {
      return;
    }

    fetchReadings(
      $('.module-select select')?.value ||
      state.selectedModuleId ||
      ''
    ).catch(showError);

  }, 15000);

})();
