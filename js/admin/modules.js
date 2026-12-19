/* Phase 1 frontend-only module workspace.
 * Uses isolated localStorage keys and public Open-Meteo reference data only.
 * It deliberately does not call or modify the existing Supabase/backend APIs.
 */
(() => {
  "use strict";
  const STORE = "px_phase1_module_demo_v1";
  const FACTORS = {
    temperature: {
      label: "Temperature",
      unit: "°C",
      color: "#d6b55b",
      key: "temperature_2m",
    },
    humidity: {
      label: "Relative humidity",
      unit: "%",
      color: "#6eabd2",
      key: "relative_humidity_2m",
    },
    wind_speed: {
      label: "Wind speed",
      unit: "km/h",
      color: "#76b79a",
      key: "wind_speed_10m",
    },
    wind_direction: {
      label: "Wind direction",
      unit: "°",
      color: "#b39ad9",
      key: "wind_direction_10m",
    },
    pressure: {
      label: "Atmospheric pressure",
      unit: "hPa",
      color: "#d49b78",
      key: "pressure_msl",
    },
    precipitation: {
      label: "Precipitation",
      unit: "mm",
      color: "#83a7df",
      key: "precipitation",
    },
    soil_moisture: {
      label: "Soil moisture",
      unit: "%",
      color: "#b1a17d",
      key: null,
    },
    air_quality: {
      label: "Air quality (PM2.5)",
      unit: "µg/m³",
      color: "#9cb7a5",
      key: null,
    },
  };
  const $ = (id) => document.getElementById(id);
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const now = () => new Date().toISOString();
  const defaultState = () => ({
    version: 1,
    initialized: false,
    modules: [],
    selectedId: null,
    testMode: "simulated",
    external: { latitude: "28.2096", longitude: "83.9856" },
  });
  function load() {
    try {
      const value = JSON.parse(localStorage.getItem(STORE));
      if (value && value.version === 1 && Array.isArray(value.modules))
        return { ...defaultState(), ...value };
    } catch (e) {
      console.warn("Could not read module demo data:", e);
    }
    return defaultState();
  }
  let state = load();
  let readings = {};
  let externalStatus = "External reference data has not been fetched.";
  let isLoadingExternal = false;
  const save = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify(state));
    } catch {
      setStatus(
        "Could not save test configuration in this browser. Check local storage settings.",
        "error",
      );
    }
  };
  const selected = () =>
    state.modules.find((m) => m.id === state.selectedId) ||
    state.modules[0] ||
    null;
  const setStatus = (message, kind = "") => {
    const node = $("module-status");
    if (node) {
      node.textContent = message;
      node.dataset.state = kind;
    }
  };
  function seedExamples() {
    if (state.initialized) return;
    state.initialized = true;
    if (state.modules.length) {
      save();
      return;
    }
    state.modules = [
      {
        id: "PX-MOD-001",
        name: "Home Test Monitor",
        location: "Home testing site",
        description: "Temporary module for Phase 1 UI testing.",
        factors: ["temperature", "humidity", "soil_moisture"],
        status: "active",
        source: "simulated",
        createdAt: now(),
        updatedAt: now(),
      },
      {
        id: "PX-MOD-002",
        name: "Reference Weather Site",
        location: "Pokhara reference location",
        description: "External weather data used only to test charts.",
        factors: [
          "temperature",
          "humidity",
          "wind_speed",
          "wind_direction",
          "pressure",
          "precipitation",
        ],
        status: "active",
        source: "external",
        createdAt: now(),
        updatedAt: now(),
      },
    ];
    state.selectedId = state.modules[0].id;
    save();
  }
  function render() {
    const active = state.modules.filter((m) => m.status === "active").length;
    $("module-count").textContent = state.modules.length;
    $("module-active-count").textContent = active;
    $("module-factor-count").textContent = state.modules.reduce(
      (n, m) => n + m.factors.length,
      0,
    );
    const list = $("module-list");
    if (!state.modules.length)
      list.innerHTML =
        '<div class="module-empty"><strong>No test modules yet</strong>Add a module to configure its display name, location and measurement factors. This demo data stays in this browser only.</div>';
    else
      list.innerHTML = state.modules
        .map(
          (m) =>
            `<button type="button" class="module-list-item" data-select="${esc(m.id)}" aria-pressed="${selected()?.id === m.id}"><strong>${esc(m.name)}</strong><small>${esc(m.id)} · ${esc(m.location || "Location not set")}</small><div class="module-list-meta"><span class="px-badge">${m.status === "active" ? "Active" : "Disabled"}</span><span class="module-source-tag" data-source="${esc(m.source)}">${m.source === "external" ? "External" : m.source === "hardware" ? "Hardware" : "Simulated"}</span></div></button>`,
        )
        .join("");
    renderDetail();
  }
  function renderDetail() {
    const m = selected();
    const empty = $("module-detail-empty"),
      content = $("module-detail");
    if (!m) {
      empty.classList.remove("module-hidden");
      content.classList.add("module-hidden");
      return;
    }
    empty.classList.add("module-hidden");
    content.classList.remove("module-hidden");
    $("module-detail-name").textContent = m.name;
    $("module-detail-id").textContent = m.id;
    $("module-detail-location").textContent = m.location || "Location not set";
    $("module-detail-description").textContent =
      m.description || "No description added.";
    $("module-detail-status").textContent = m.status.toUpperCase();
    $("module-detail-source").dataset.source = m.source;
    $("module-detail-source").textContent =
      m.source === "external"
        ? "External reference"
        : m.source === "hardware"
          ? "Hardware"
          : "Simulated test data";
    $("module-factor-chips").innerHTML = m.factors.length
      ? m.factors
          .map(
            (key) =>
              `<span class="factor-chip enabled">${esc(FACTORS[key]?.label || key)}</span>`,
          )
          .join("")
      : '<span class="px-empty">No measurement factors selected.</span>';
    $("module-disable").textContent =
      m.status === "active" ? "Disable module" : "Activate module";
    $("module-source-mode").value =
      m.source === "external" ? "external" : "simulated";
    $("module-latitude").value = state.external.latitude;
    $("module-longitude").value = state.external.longitude;
    renderCharts(m);
    renderHistory(m);
  }
  function pointsFor(m, key) {
    const source = readings[m.id]?.[key];
    if (source?.length) return source;
    if (m.source === "external") return [];
    const f = FACTORS[key];
    if (!f) return [];
    const base =
      {
        temperature: 22,
        humidity: 62,
        wind_speed: 8,
        wind_direction: 220,
        pressure: 1012,
        precipitation: 0.2,
        soil_moisture: 42,
        air_quality: 11,
      }[key] ?? 10;
    const amp =
      {
        temperature: 3,
        humidity: 9,
        wind_speed: 3,
        wind_direction: 25,
        pressure: 3,
        precipitation: 0.8,
        soil_moisture: 2,
        air_quality: 2,
      }[key] ?? 2;
    return Array.from({ length: 18 }, (_, i) => ({
      t: new Date(Date.now() - (17 - i) * 3600000).toISOString(),
      v: Number(
        (
          base +
          Math.sin(i * 0.68 + key.length) * amp +
          Math.cos(i * 0.24) * amp * 0.3
        ).toFixed(1),
      ),
    }));
  }
  function renderCharts(m) {
    const host = $("module-charts");
    const keys = m.factors.filter((k) => FACTORS[k]);
    if (!keys.length) {
      host.innerHTML =
        '<div class="module-empty">No factors selected. Edit this module to choose which graphs should be available.</div>';
      return;
    }
    host.innerHTML = keys
      .map((key) => {
        const f = FACTORS[key],
          data = pointsFor(m, key),
          last = data[data.length - 1];
        return `<article class="module-chart"><div class="module-chart-head"><div><h3>${esc(f.label)}</h3><div class="chart-current">${last ? esc(last.v) : "—"} <span class="chart-unit">${esc(f.unit)}</span></div></div><span class="px-badge">${data.length ? "TEST DATA" : "NO DATA"}</span></div><canvas data-chart="${esc(key)}" aria-label="${esc(f.label)} graph" role="img"></canvas><div class="chart-foot"><span>${data.length ? `${data.length} points` : "Waiting for data"}</span><span>${m.source === "external" ? "External reference" : m.source === "hardware" ? "Device data" : "Simulated"}</span></div></article>`;
      })
      .join("");
    keys.forEach((key) =>
      drawChart(
        host.querySelector(`[data-chart="${key}"]`),
        pointsFor(m, key),
        FACTORS[key].color,
      ),
    );
  }
  function drawChart(canvas, points, color) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(250, Math.floor(rect.width || 300));
    const height = 118;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.height = height + "px";
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.clearRect(0, 0, width, height);
    const css = getComputedStyle(document.documentElement);
    const grid = css.getPropertyValue("--line").trim() || "#333";
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (i * height) / 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    if (!points.length) {
      ctx.fillStyle = css.getPropertyValue("--muted").trim() || "#999";
      ctx.font = "11px sans-serif";
      ctx.fillText("No readings available", 10, height / 2);
      return;
    }
    const vals = points.map((p) => p.v),
      min = Math.min(...vals),
      max = Math.max(...vals),
      span = max - min || 1,
      pad = 9;
    const coords = vals.map((v, i) => ({
      x: pad + (i * (width - pad * 2)) / Math.max(1, vals.length - 1),
      y: height - pad - ((v - min) / span) * (height - pad * 2),
    }));
    ctx.beginPath();
    coords.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();
    const last = coords[coords.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function renderHistory(m) {
    const host = $("module-history-body");
    const rows = [];
    for (const key of m.factors)
      for (const p of (readings[m.id]?.[key] || pointsFor(m, key))
        .slice(-6)
        .reverse())
        rows.push({ key, p });
    rows.sort((a, b) => new Date(b.p.t) - new Date(a.p.t));
    host.innerHTML =
      rows
        .slice(0, 12)
        .map(
          ({ key, p }) =>
            `<tr><td>${esc(FACTORS[key]?.label || key)}</td><td>${esc(p.v)} ${esc(FACTORS[key]?.unit || "")}</td><td>${esc(new Date(p.t).toLocaleString())}</td><td>${esc(m.source === "external" ? "External" : m.source === "hardware" ? "Hardware" : "Simulated")}</td></tr>`,
        )
        .join("") || '<tr><td colspan="4">No readings available yet.</td></tr>';
  }
  function openModal(module = null) {
    $("module-modal-title").textContent = module
      ? "Edit module"
      : "Register module";
    $("module-form-error").textContent = "";
    $("module-edit-id").value = module?.id || "";
    $("module-id").value = module?.id || nextId();
    $("module-id").readOnly = Boolean(module);
    $("module-name").value = module?.name || "";
    $("module-location").value = module?.location || "";
    $("module-description").value = module?.description || "";
    $("module-form-status").value = module?.status || "active";
    $("module-form-source").value = module?.source || "simulated";
    $("module-factor-options").innerHTML = Object.entries(FACTORS)
      .map(
        ([key, f]) =>
          `<label class="module-factor-option"><input type="checkbox" name="module-factor" value="${key}" ${(module?.factors || ["temperature", "humidity"]).includes(key) ? "checked" : ""}><span>${esc(f.label)} <small style="color:var(--muted)">(${esc(f.unit)})</small></span></label>`,
      )
      .join("");
    $("module-modal").classList.remove("module-hidden");
    $("module-modal").setAttribute("aria-hidden", "false");
    $("module-name").focus();
  }
  function closeModal() {
    $("module-modal").classList.add("module-hidden");
    $("module-modal").setAttribute("aria-hidden", "true");
  }
  function nextId() {
    let n = 1;
    while (
      state.modules.some((m) => m.id === `PX-MOD-${String(n).padStart(3, "0")}`)
    )
      n++;
    return `PX-MOD-${String(n).padStart(3, "0")}`;
  }
  function saveModule(event) {
    event.preventDefault();
    const editId = $("module-edit-id").value;
    const id = $("module-id").value.trim().toUpperCase();
    const name = $("module-name").value.trim();
    const factors = [
      ...document.querySelectorAll('input[name="module-factor"]:checked'),
    ].map((n) => n.value);
    const error = $("module-form-error");
    if (!/^PX-MOD-[A-Z0-9-]{1,24}$/.test(id)) {
      error.textContent = "Use a stable ID such as PX-MOD-001.";
      return;
    }
    if (!name) {
      error.textContent = "Enter a display name.";
      return;
    }
    if (!factors.length) {
      error.textContent = "Select at least one measurement factor.";
      return;
    }
    if (state.modules.some((m) => m.id === id && m.id !== editId)) {
      error.textContent = "That module ID already exists.";
      return;
    }
    const prior = state.modules.find((m) => m.id === editId);
    const module = {
      id,
      name,
      location: $("module-location").value.trim(),
      description: $("module-description").value.trim(),
      status: $("module-form-status").value,
      source: $("module-form-source").value,
      factors,
      createdAt: prior?.createdAt || now(),
      updatedAt: now(),
    };
    if (prior)
      state.modules = state.modules.map((m) => (m.id === editId ? module : m));
    else state.modules.push(module);
    state.selectedId = id;
    save();
    closeModal();
    render();
    setStatus(
      `Saved ${name} in this browser's isolated Phase 1 demo storage. Not saved to Supabase.`,
      "success",
    );
  }
  function toggleModule() {
    const m = selected();
    if (!m) return;
    m.status = m.status === "active" ? "disabled" : "active";
    m.updatedAt = now();
    save();
    render();
    setStatus(
      `${m.name} is now ${m.status}. This is a local demo setting only.`,
      "success",
    );
  }
  function retireModule() {
    const m = selected();
    if (!m) return;
    if (
      !confirm(
        `Retire ${m.name} (${m.id}) from this local demo? Its demo history is kept in browser storage.`,
      )
    )
      return;
    m.status = "retired";
    m.updatedAt = now();
    save();
    render();
    setStatus(`${m.name} retired in local demo storage.`, "success");
  }
  function deleteDemoData() {
    if (
      !confirm(
        "Clear all Phase 1 demo module configuration and demo readings from this browser? This does not affect Supabase.",
      )
    )
      return;
    state = { ...defaultState(), initialized: true };
    readings = {};
    save();
    render();
    setStatus(
      "Local Phase 1 demo data cleared. No Supabase records were changed.",
      "success",
    );
  }
  async function fetchExternal() {
    const m = selected();
    if (!m) return;
    const lat = Number($("module-latitude").value),
      lon = Number($("module-longitude").value);
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lon) ||
      lon < -180 ||
      lon > 180
    ) {
      setStatus(
        "Enter valid latitude (-90 to 90) and longitude (-180 to 180).",
        "error",
      );
      return;
    }
    state.external = { latitude: String(lat), longitude: String(lon) };
    save();
    isLoadingExternal = true;
    setStatus("Fetching public weather reference data…");
    const hourlyKeys = [
      ...new Set(m.factors.map((k) => FACTORS[k]?.key).filter(Boolean)),
    ];
    if (!hourlyKeys.length) {
      setStatus(
        "This module has no factors available from the public weather source. Use simulated data for the other factors.",
        "error",
      );
      return;
    }
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&hourly=${encodeURIComponent(hourlyKeys.join(","))}&forecast_days=2&timezone=auto`;
    try {
      const response = await fetch(url);
      if (!response.ok)
        throw new Error(`Weather service returned HTTP ${response.status}`);
      const data = await response.json();
      if (!data.hourly?.time)
        throw new Error("The weather service did not return hourly readings.");
      const mapped = {};
      for (const key of m.factors) {
        const sourceKey = FACTORS[key]?.key;
        if (!sourceKey || !Array.isArray(data.hourly[sourceKey])) continue;
        mapped[key] = data.hourly.time
          .map((t, i) => ({
            t: new Date(t).toISOString(),
            v: Number(data.hourly[sourceKey][i]),
          }))
          .filter((p) => Number.isFinite(p.v));
      }
      readings[m.id] = mapped;
      m.source = "external";
      m.updatedAt = now();
      state.testMode = "external";
      save();
      render();
      setStatus(
        "External reference data loaded. These are public weather estimates, not measurements from your hardware.",
        "success",
      );
    } catch (error) {
      console.error("External reference data fetch failed:", error);
      setStatus(
        `Could not fetch external data: ${error.message}. Check your internet connection and try again.`,
        "error",
      );
    } finally {
      isLoadingExternal = false;
    }
  }
  function switchMode() {
    const m = selected();
    if (!m) return;
    const mode = $("module-source-mode").value;
    state.testMode = mode;
    if (mode === "simulated") {
      m.source = "simulated";
      delete readings[m.id];
      save();
      render();
      setStatus("Showing simulated values for UI testing only.", "success");
    } else {
      m.source = "external";
      delete readings[m.id];
      save();
      render();
      setStatus(
        "External mode selected. Fetch public weather data to populate supported factors; unsupported factors will remain empty.",
      );
    }
  }
  function exportDemo() {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            exportedAt: now(),
            notice: "Phase 1 demo export only; not production telemetry.",
            state,
            readings,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "prometheus-x-phase1-demo.json";
    a.click();
    URL.revokeObjectURL(url);
  }
  document.addEventListener("click", (event) => {
    const select = event.target.closest("[data-select]");
    if (select) {
      state.selectedId = select.dataset.select;
      save();
      render();
      return;
    }
    const edit = event.target.closest("[data-edit]");
    if (edit) {
      openModal(selected());
      return;
    }
  });
  $("module-add").addEventListener("click", () => openModal());
  $("module-modal-close").addEventListener("click", closeModal);
  $("module-cancel").addEventListener("click", closeModal);
  $("module-form").addEventListener("submit", saveModule);
  $("module-disable").addEventListener("click", toggleModule);
  $("module-retire").addEventListener("click", retireModule);
  $("module-clear-demo").addEventListener("click", deleteDemoData);
  $("module-fetch-external").addEventListener("click", fetchExternal);
  $("module-source-mode").addEventListener("change", switchMode);
  $("module-export").addEventListener("click", exportDemo);
  $("module-modal").addEventListener("click", (event) => {
    if (event.target === $("module-modal")) closeModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeModal();
  });
  window.addEventListener("resize", () => {
    const m = selected();
    if (m) renderCharts(m);
  });
  if (!state.modules.length) {
    seedExamples();
  }
  render();
})();
