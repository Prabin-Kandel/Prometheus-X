(() => {
  "use strict";
  const pageSegment = decodeURIComponent(location.pathname).replace(/\/+$/, '').split('/').pop() || '';
  const page = /\.html$/i.test(pageSegment) ? pageSegment.toLowerCase() : `${pageSegment.toLowerCase()}.html`;
  if (page !== "analysis.html") return;
  const moduleSelect = document.querySelector(".module-select select");
  const modulePanel = document.querySelector(".module-select");
  const status = document.createElement("p");
  status.className = "panel-sub";
  status.setAttribute("role", "status");
  modulePanel?.append(status);
  const filterRow = document.querySelector(".form-row");
  const filterSelects = filterRow ? filterRow.querySelectorAll("select") : [];
  const rangeSelect = filterSelects[0] || null;
  const factorSelect = filterSelects[1] || null;
  const customDates = document.createElement("div");
  customDates.className = "px-custom-dates";
  customDates.hidden = true;
  customDates.innerHTML =
    '<label>From <input type="date" data-date-from></label><label>To <input type="date" data-date-to></label>';
  filterRow?.insertAdjacentElement("afterend", customDates);
  const fromInput = customDates.querySelector("[data-date-from]");
  const toInput = customDates.querySelector("[data-date-to]");
  let allReadings = [];
  let currentModuleId = "";
  let readingsRequestInFlight = false;
  let queuedModuleId = null;
  let requestSequence = 0;
  let filtersInitialized = false;
  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  const aliases = {
    temperature: ["temperature"],
    humidity: ["humidity", "relative_humidity"],
    pressure: ["pressure", "atmospheric_pressure"],
    "soil moisture": ["soil_moisture"],
    "wind speed": ["wind_speed"],
    "wind direction": ["wind_direction"],
    "pm1.0": ["pm1", "pm1_0"],
    "pm2.5": ["pm25", "pm2_5"],
    pm10: ["pm10"],
    "mq-2 reading": ["mq2", "mq2_raw"],
  };
  function flatten(events) {
    return (Array.isArray(events) ? events : []).flatMap((event) => {
      const nested =
        event.px_sensor_readings ??
        event.sensor_readings ??
        event.readings ??
        event.values;
      if (Array.isArray(nested))
        return nested.map((reading) => ({
          ...reading,
          factor: String(reading.factor ?? reading.sensor ?? reading.key ?? ""),
          value:
            reading.value ?? reading.reading_value ?? reading.numeric_value,
          unit: reading.unit ?? reading.units ?? "",
          recorded_at:
            reading.recorded_at ||
            event.recorded_at ||
            reading.created_at ||
            null,
          event_id: reading.event_id || event.event_id || "",
          module_id: reading.module_id || event.module_id || "",
          measurement_id:
            reading.measurement_id || event.id || event.measurement_id || "",
        }));
      return event.factor != null || event.sensor != null
        ? [
            {
              ...event,
              factor: String(event.factor ?? event.sensor),
              value: event.value ?? event.reading_value ?? event.numeric_value,
              recorded_at:
                event.recorded_at ||
                event.timestamp ||
                event.created_at ||
                null,
            },
          ]
        : [];
    });
  }

  function setupFilters(readings) {
    if (rangeSelect) {
      const selected = rangeSelect.value;
      rangeSelect.replaceChildren();
      [
        ["24h", "Last 24 hours"],
        ["7d", "Last 7 days"],
        ["30d", "Last 30 days"],
        ["custom", "Custom dates"],
        ["all", "All available history"],
      ].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        rangeSelect.appendChild(option);
      });
      rangeSelect.value =
        filtersInitialized &&
        ["24h", "7d", "30d", "custom", "all"].includes(selected)
          ? selected
          : "all";
    }
    if (factorSelect) {
      const selected = factorSelect.value;
      const factors = [
        ...new Set(
          readings
            .map((item) => String(item.factor || "").trim())
            .filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b));
      factorSelect.replaceChildren();
      const all = document.createElement("option");
      all.value = "all";
      all.textContent = "All available measurements";
      factorSelect.appendChild(all);
      factors.forEach((factor) => {
        const option = document.createElement("option");
        option.value = factor;
        option.textContent = factor.replaceAll("_", " ");
        factorSelect.appendChild(option);
      });
      factorSelect.value = factors.includes(selected) ? selected : "all";
    }
    updateCustomDateVisibility();
    filtersInitialized = true;
  }
  function updateCustomDateVisibility() {
    if (customDates) customDates.hidden = rangeSelect?.value !== "custom";
  }
  function filteredReadings() {
    let rows = allReadings.slice();
    const factor = factorSelect?.value || "all";
    if (factor !== "all")
      rows = rows.filter((item) => String(item.factor || "") === factor);
    const range = rangeSelect?.value || "all";
    if (range === "custom") {
      const from = fromInput?.value
        ? new Date(`${fromInput.value}T00:00:00`).getTime()
        : null;
      const to = toInput?.value
        ? new Date(`${toInput.value}T23:59:59.999`).getTime()
        : null;
      if (from !== null && to !== null && from > to)
        throw new Error("The start date must be on or before the end date.");
      rows = rows.filter((item) => {
        const time = Date.parse(item.recorded_at || "");
        if (!Number.isFinite(time)) return false;
        return (from === null || time >= from) && (to === null || time <= to);
      });
    } else if (range !== "all") {
      const durations = {
        "24h": 24 * 60 * 60 * 1000,
        "7d": 7 * 24 * 60 * 60 * 1000,
        "30d": 30 * 24 * 60 * 60 * 1000,
      };
      const cutoff = Date.now() - durations[range];
      rows = rows.filter((item) => {
        const time = Date.parse(item.recorded_at || "");
        return Number.isFinite(time) && time >= cutoff;
      });
    }
    return rows;
  }
  function renderFiltered() {
    try {
      renderReadings(filteredReadings());
    } catch (error) {
      status.textContent = error.message || "Unable to apply analysis filters.";
    }
  }
  async function load() {
    if (!window.PX_PROJECT_B_AUTHORIZED) {
      status.textContent = "Project B client did not load. Check script order.";
      return;
    }
    try {
      const result = await window.PX_PROJECT_B_AUTHORIZED.listModules();
      const modules = Array.isArray(result.modules) ? result.modules : [];
      // Capture the selected ID before replacing options. Keep this outside the
      // conditional so it remains in scope when choosing the preferred module.
      const previouslySelected = moduleSelect?.value || "";
      if (moduleSelect) {
        moduleSelect.replaceChildren();
        if (modules.length)
          modules.forEach((module) => {
            const option = document.createElement("option");
            option.value = module.id;
            option.textContent = `${module.name || module.module_code} (${module.module_code})`;
            moduleSelect.appendChild(option);
          });
        else {
          const option = document.createElement("option");
          option.value = "";
          option.textContent = "No active modules";
          moduleSelect.appendChild(option);
        }
      }
      if (!modules.length) {
        status.textContent = "No active modules are available from Project B.";
        renderEmpty();
        return;
      }
      const preferred =
        modules.find((module) => module.id === previouslySelected) ||
        modules[0];
      if (moduleSelect && preferred) moduleSelect.value = preferred.id;
      status.textContent = `${modules.length} active module(s) available from Project B.`;
      await loadReadings(preferred.id);
    } catch (error) {
      status.textContent =
        error?.message ||
        "Unable to load Project B modules. Check the authorization bridge and deployment.";
    }
  }
  function renderEmpty() {
    document.querySelectorAll(".chart-card").forEach((card) => {
      const space = card.querySelector(".chart-space"),
        footer = card.querySelector(".chart-footer");
      if (space)
        space.innerHTML =
          '<div class="chart-empty">No readings available for this module</div>';
      if (footer)
        footer.innerHTML =
          "<span>MIN —</span><span>AVG —</span><span>MAX —</span>";
    });
  }
  async function loadReadings(moduleId, { quiet = false } = {}) {
    if (!moduleId) {
      allReadings = [];
      renderEmpty();
      status.textContent = "Select an active module to view readings.";
      return;
    }
    if (readingsRequestInFlight) {
      queuedModuleId = moduleId;
      return;
    }
    readingsRequestInFlight = true;
    const sequence = ++requestSequence;
    try {
      currentModuleId = moduleId;
      status.textContent = "Loading sensor readings from Project B…";
      const result = await window.PX_PROJECT_B_AUTHORIZED.listReadings({
        module_id: moduleId,
        limit: 500,
      });
      if (sequence !== requestSequence) return;
      if (!result || !Array.isArray(result.measurements))
        throw new Error(
          "Project B readings response did not include a measurements array.",
        );
      allReadings = flatten(result.measurements);
      setupFilters(allReadings);
      renderFiltered();
      status.textContent = `${result.measurements.length} measurement event(s), ${allReadings.length} individual sensor reading(s) loaded from Project B.`;
    } catch (error) {
      if (sequence === requestSequence) {
        status.textContent = `Could not load sensor readings: ${error?.message || "unknown error"}`;
        console.error("[Prometheus X] list_readings failed:", error);
      }
    } finally {
      readingsRequestInFlight = false;
      if (queuedModuleId !== null) {
        const nextModuleId = queuedModuleId;
        queuedModuleId = null;
        if (nextModuleId !== moduleId)
          loadReadings(nextModuleId, { quiet: true });
      }
    }
  }
  function renderReadings(readings) {
    const groups = new Map();
    readings.forEach((reading) => {
      const key = String(reading.factor || "");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(reading);
    });
    document.querySelectorAll(".chart-card").forEach((card) => {
      const title =
        card
          .querySelector(".chart-title strong")
          ?.textContent.trim()
          .toLowerCase() || "";
      const keys = aliases[title] || [title];
      const data = keys
        .flatMap((key) => groups.get(key) || [])
        .sort(
          (a, b) =>
            Date.parse(b.recorded_at || 0) - Date.parse(a.recorded_at || 0),
        );
      const space = card.querySelector(".chart-space"),
        footer = card.querySelector(".chart-footer");
      const values = data
        .map((item) => Number(item.value))
        .filter(Number.isFinite);
      if (!values.length) {
        if (space)
          space.innerHTML =
            '<div class="chart-empty">No readings match the selected filters</div>';
        if (footer)
          footer.innerHTML =
            "<span>MIN —</span><span>AVG —</span><span>MAX —</span>";
        return;
      }
      const min = Math.min(...values),
        max = Math.max(...values),
        avg = values.reduce((sum, value) => sum + value, 0) / values.length;
      const latest = data[0];
      const points = data
        .slice()
        .reverse()
        .map((item, index) => ({ x: index, y: Number(item.value), item }));
      let graph = "";
      if (points.length > 1) {
        const lo = Math.min(...points.map((point) => point.y));
        const hi = Math.max(...points.map((point) => point.y));
        const span = hi - lo || 1;
        const coords = points
          .map(
            (point, index) =>
              `${8 + (index * 84) / (points.length - 1)},${42 - ((point.y - lo) / span) * 30}`,
          )
          .join(" ");
        graph = `<svg viewBox="0 0 100 48" role="img" aria-label="${escape(title)} recorded values over time" class="px-sparkline" preserveAspectRatio="none"><polyline points="${coords}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      }
      if (space)
        space.innerHTML = `<div class="chart-empty"><strong>${escape(latest.value)} ${escape(latest.unit || "")}</strong><br>${values.length} stored reading(s) · latest ${escape(latest.recorded_at ? new Date(latest.recorded_at).toLocaleString() : "timestamp unavailable")}${graph}</div>`;
      if (footer)
        footer.innerHTML = `<span>MIN ${min.toFixed(2)}</span><span>AVG ${avg.toFixed(2)}</span><span>MAX ${max.toFixed(2)}</span>`;
    });
    const selectedFactor =
      factorSelect?.value && factorSelect.value !== "all"
        ? ` · measurement: ${factorSelect.options[factorSelect.selectedIndex]?.textContent}`
        : "";
    const selectedRange =
      rangeSelect?.options[rangeSelect.selectedIndex]?.textContent ||
      "All available history";
    status.textContent = `${readings.length} sensor reading(s) match ${selectedRange.toLowerCase()}${selectedFactor}.`;
  }
  moduleSelect?.addEventListener("change", () => {
    if (moduleSelect.value) loadReadings(moduleSelect.value);
  });
  rangeSelect?.addEventListener("change", () => {
    updateCustomDateVisibility();
    renderFiltered();
  });
  factorSelect?.addEventListener("change", renderFiltered);
  fromInput?.addEventListener("change", renderFiltered);
  toInput?.addEventListener("change", renderFiltered);
  load();
  // Pick up newly ingested telemetry automatically without a manual page refresh.
  window.setInterval(() => {
    if (
      document.visibilityState !== "visible" ||
      readingsRequestInFlight ||
      !currentModuleId
    )
      return;
    loadReadings(moduleSelect?.value || currentModuleId, { quiet: true });
  }, 15000);
})();
