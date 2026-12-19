
(() => {
  'use strict';

  const cfg = window.PX_MODULES_CONFIG || {};

  function normalizeReading(row, parent = {}) {
    if (!row || typeof row !== 'object') return null;

    const factor = row.factor ?? row.sensor ?? row.key ?? row.name;
    if (factor == null) return null;

    const value = row.value ?? row.reading_value ?? row.numeric_value;

    return {
      id: row.id || `${parent.id || row.measurement_id || 'reading'}:${factor}:${row.created_at || ''}`,
      measurement_id: row.measurement_id || parent.id || parent.measurement_id || '',
      module_id: row.module_id || parent.module_id || '',
      device_id: row.device_id || parent.device_id || '',
      event_id: row.event_id || parent.event_id || '',
      recorded_at: row.recorded_at || parent.recorded_at || row.created_at || row.timestamp || null,
      received_at: row.received_at || parent.received_at || null,
      factor: String(factor),
      value,
      unit: String(row.unit ?? row.units ?? ''),
      module_name: row.module_name || parent.module_name || ''
    };
  }

  function normalizeResponse(result) {
    if (!result || typeof result !== 'object') {
      throw new Error('Project B returned an invalid response.');
    }

    if (result.error) throw new Error(String(result.error));

    const measurementSource = Array.isArray(result.measurements)
      ? result.measurements
      : null;

    const readingSource = Array.isArray(result.readings)
      ? result.readings
      : null;

    const dataSource = Array.isArray(result.data)
      ? result.data
      : null;

    const hasNestedReadings = rows =>
      Array.isArray(rows) && rows.some(item => {
        const nested =
          item?.px_sensor_readings ??
          item?.sensor_readings ??
          item?.readings ??
          item?.values;

        return Array.isArray(nested) && nested.length > 0;
      });

    const source =
      hasNestedReadings(measurementSource) ||
      (measurementSource?.length && !readingSource?.length)
        ? measurementSource
        : readingSource?.length
          ? readingSource
          : measurementSource ?? dataSource;

    if (!source) {
      throw new Error(
        'Project B response has no measurements/readings array.'
      );
    }

    const measurements = [];
    const flatReadings = [];

    for (const item of source) {
      const nested =
        item.px_sensor_readings ??
        item.sensor_readings ??
        item.readings ??
        item.values;

      if (Array.isArray(nested)) {
        const event = {
          id: item.id || item.measurement_id || '',
          module_id: item.module_id || '',
          device_id: item.device_id || '',
          event_id: item.event_id || '',
          recorded_at: item.recorded_at || item.timestamp || null,
          received_at: item.received_at || null,
          px_sensor_readings: nested
            .map(row => normalizeReading(row, item))
            .filter(Boolean)
        };

        measurements.push(event);
        flatReadings.push(...event.px_sensor_readings);
      } else {
        const reading = normalizeReading(item);

        if (reading) flatReadings.push(reading);
        else measurements.push(item);
      }
    }

    if (
      flatReadings.length &&
      !measurements.some(item =>
        Array.isArray(item.px_sensor_readings)
      )
    ) {
      const grouped = new Map();

      for (const reading of flatReadings) {
        const key =
          reading.measurement_id ||
          `${reading.module_id}:${reading.recorded_at}`;

        if (!grouped.has(key)) {
          grouped.set(key, {
            id: reading.measurement_id || key,
            module_id: reading.module_id,
            device_id: reading.device_id,
            event_id: reading.event_id,
            recorded_at: reading.recorded_at,
            received_at: reading.received_at,
            px_sensor_readings: []
          });
        }

        grouped.get(key).px_sensor_readings.push(reading);
      }

      measurements.splice(
        0,
        measurements.length,
        ...grouped.values()
      );
    }

    return { ...result, measurements };
  }

  async function request(action, payload = {}) {
    const sessionResult =
      await window.PX_SUPABASE?.auth?.getSession();

    const token =
      sessionResult?.data?.session?.access_token;

    if (!token) {
      throw new Error(
        'Sign in through the existing Authorized Login first.'
      );
    }

    if (!cfg.supabaseUrl || !cfg.publishableKey) {
      throw new Error(
        'Project B public configuration is missing.'
      );
    }

    const url =
      `${String(cfg.supabaseUrl).replace(/\/$/, '')}/functions/v1/${cfg.authorizedDataFunctionName || 'px-authorized-data'}`;

    let response;

    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ action, ...payload }),
        cache: 'no-store',
        credentials: 'omit'
      });
    } catch (error) {
      throw new Error(
        `Could not reach Project B (${error?.message || 'network error'}).`
      );
    }

    const raw = await response.text();

    let result;

    try {
      result = raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error(
        `Project B returned non-JSON data (HTTP ${response.status}).`
      );
    }

    if (!response.ok || result.error) {
      throw new Error(
        result.error ||
        `Project B request failed (HTTP ${response.status}).`
      );
    }

    if (action === 'list_readings') {
      const normalized = normalizeResponse(result);

      if (
        payload.module_id &&
        normalized.measurements.some(
          row =>
            row.module_id &&
            row.module_id !== payload.module_id
        )
      ) {
        throw new Error(
          'Project B returned a measurement belonging to a different module.'
        );
      }

      return normalized;
    }

    if (action === 'list_fire_risk') {
      if (!Array.isArray(result.predictions)) {
        throw new Error(
          'Project B returned an invalid fire-risk predictions response.'
        );
      }

      if (
        payload.module_id &&
        result.predictions.some(
          row =>
            row.module_id &&
            row.module_id !== payload.module_id
        )
      ) {
        throw new Error(
          'Project B returned a prediction belonging to a different module.'
        );
      }

      return result;
    }

    return result;
  }

  window.PX_PROJECT_B_AUTHORIZED = Object.freeze({
    listModules: () => request('list_modules'),

    listReadings: options =>
      request('list_readings', options || {}),

    listFireRisk: options =>
      request('list_fire_risk', options || {}),

    normalizeReadingsResponse: normalizeResponse
  });
})();
