
(() => {
  'use strict';

  const mapElement = document.querySelector('#prediction-map');
  const stateElement = document.querySelector('#map-state');

  if (!mapElement) return;

  if (typeof L === 'undefined') {
    if (stateElement) stateElement.textContent = 'Leaflet library unavailable.';
    return;
  }

  // Prevent duplicate initialization.
  if (window.PX_INTELLIGENCE_MAP) {
    const existing = window.PX_INTELLIGENCE_MAP;

    if (existing.getContainer() === mapElement) {
      existing.invalidateSize();
      return;
    }

    existing.remove();
    window.PX_INTELLIGENCE_MAP = null;
  }

  // --------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------

  const DEFAULT_LAT = 28.200879;
  const DEFAULT_LNG = 83.989099;

  const LORA_RADIUS_METERS = 7500;

  // Illustrative receiver offset, not actual receiver GPS.
  const RECEIVER_OFFSET_LAT = 0.008;
  const RECEIVER_OFFSET_LNG = 0.008;

  const WIND_ARROW_LENGTH_METERS = 1400;

  // --------------------------------------------------
  // STYLES
  // --------------------------------------------------

  if (!document.querySelector('#px-map-styles')) {
    const style = document.createElement('style');
    style.id = 'px-map-styles';

    style.textContent = `
      .px-module-marker,
      .px-receiver-marker,
      .px-range-marker,
      .px-wind-marker {
        background: transparent;
        border: none;
      }

      .px-marker-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        width: 165px;
      }

      .px-module-label {
        max-width: 160px;
        padding: 6px 12px;
        margin-bottom: 7px;
        border-radius: 7px;
        background: rgba(13,22,17,.97);
        border: 1px solid rgba(255,255,255,.3);
        color: #fff;
        font-family: Arial,sans-serif;
        font-size: 12px;
        font-weight: 900;
        letter-spacing: .7px;
        text-align: center;
        white-space: nowrap;
        box-shadow: 0 3px 12px rgba(0,0,0,.6);
      }

      .px-marker-shell {
        width: 46px;
        height: 46px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 50% 50% 50% 8px;
        transform: rotate(-45deg);
        background: #171d19;
        border: 2px solid #ff7438;
        box-shadow:
          0 0 0 4px rgba(255,116,56,.16),
          0 0 22px rgba(255,116,56,.5);
      }

      .px-marker-shell.live { border-color: #39d98a; }
      .px-marker-shell.configured { border-color: #ff7438; }
      .px-marker-shell.demo { border-color: #39c6ff; }

      .px-marker-shell svg {
        width: 27px;
        height: 27px;
        transform: rotate(45deg);
      }

      .px-receiver-container {
        width: 155px;
        display: flex;
        flex-direction: column;
        align-items: center;
      }

      .px-receiver-label {
        color: #fff;
        background: rgba(5,28,48,.97);
        border: 1px solid #36c5ff;
        border-radius: 7px;
        padding: 6px 10px;
        font: 900 11px Arial,sans-serif;
        white-space: nowrap;
        margin-bottom: 6px;
      }

      .px-receiver-icon {
        width: 36px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 2px solid #36c5ff;
        border-radius: 50%;
        background: #08283d;
        box-shadow:
          0 0 0 5px rgba(54,197,255,.15),
          0 0 20px rgba(54,197,255,.6);
      }

      .px-receiver-icon svg {
        width: 23px;
        height: 23px;
      }

      .px-module-popup {
        min-width: 180px;
        color: #202820;
        font-family: Arial,sans-serif;
        line-height: 1.6;
      }

      .px-module-popup strong {
        display: block;
        font-size: 14px;
        margin-bottom: 5px;
      }

      .px-popup-status {
        margin-top: 7px;
        font-size: 12px;
        font-weight: 700;
      }

      .px-popup-live { color: #15965b; }
      .px-popup-configured { color: #a66b00; }
      .px-popup-demo { color: #0785b5; }
      .px-popup-receiver { color: #0785b5; }

      .px-range-label {
        background: rgba(5,25,38,.93);
        color: #fff;
        border: 1px solid #39c6ff;
        border-radius: 6px;
        padding: 4px 7px;
        font: 700 10px Arial,sans-serif;
        white-space: nowrap;
        text-align: center;
        box-shadow: 0 2px 8px rgba(0,0,0,.4);
      }

      .px-wind-arrow {
        width: 46px;
        height: 46px;
        display: flex;
        align-items: center;
        justify-content: center;
        filter: drop-shadow(0 0 8px rgba(56,220,255,.9));
      }

      .px-wind-arrow svg {
        width: 42px;
        height: 42px;
        overflow: visible;
      }

      .px-wind-label {
        background: rgba(3,24,36,.97);
        border: 1px solid #38dcff;
        border-radius: 7px;
        padding: 7px 10px;
        color: #fff;
        font: 800 11px Arial,sans-serif;
        text-align: center;
        white-space: nowrap;
        box-shadow: 0 3px 12px rgba(0,0,0,.55);
        line-height: 1.5;
      }

      .px-wind-label small {
        display: block;
        color: #53dcff;
        font-size: 10px;
        font-weight: 700;
      }
    `;

    document.head.appendChild(style);
  }

  // --------------------------------------------------
  // MAP
  // --------------------------------------------------

  const map = L.map(mapElement, {
    zoomControl: true,
    attributionControl: true
  }).setView([DEFAULT_LAT, DEFAULT_LNG], 12);

  L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 19,
      attribution:
        'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics'
    }
  ).addTo(map);

  L.control.scale({
    imperial: false,
    metric: true
  }).addTo(map);

  const markerLayer = L.layerGroup().addTo(map);
  const meshLayer = L.layerGroup().addTo(map);
  const coverageLayer = L.layerGroup().addTo(map);
  const windLayer = L.layerGroup().addTo(map);

  // --------------------------------------------------
  // COORDINATES
  // --------------------------------------------------

  function validCoordinates(latitude, longitude) {
    const lat = Number(latitude);
    const lng = Number(longitude);

    return Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      !(lat === 0 && lng === 0);
  }

  // --------------------------------------------------
  // WIND DATA
  // --------------------------------------------------

  function getSelectedReadings(selectedModuleId) {
    const workspace = window.PX_AUTHORIZED_WORKSPACE;

    if (!workspace || !Array.isArray(workspace.readings)) {
      return [];
    }

    return workspace.readings.filter(reading =>
      !selectedModuleId ||
      reading.module_id === selectedModuleId
    );
  }

  function getLatestFactor(readings, names) {
    const matches = readings.filter(reading =>
      names.includes(
        String(reading.factor || '').toLowerCase().trim()
      )
    );

    matches.sort((a, b) =>
      Date.parse(b.recorded_at || 0) -
      Date.parse(a.recorded_at || 0)
    );

    return matches[0] || null;
  }

  function getCompassDirection(degrees) {
    const directions = [
      'N', 'NNE', 'NE', 'ENE',
      'E', 'ESE', 'SE', 'SSE',
      'S', 'SSW', 'SW', 'WSW',
      'W', 'WNW', 'NW', 'NNW'
    ];

    return directions[
      Math.round(((degrees % 360) + 360) % 360 / 22.5) % 16
    ];
  }

  // Destination coordinate from a starting coordinate and bearing.
  function destinationPoint(lat, lng, bearing, distanceMeters) {
    const earthRadius = 6371000;

    const angularDistance = distanceMeters / earthRadius;
    const bearingRad = bearing * Math.PI / 180;

    const lat1 = lat * Math.PI / 180;
    const lng1 = lng * Math.PI / 180;

    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angularDistance) +
      Math.cos(lat1) * Math.sin(angularDistance) *
      Math.cos(bearingRad)
    );

    const lng2 = lng1 + Math.atan2(
      Math.sin(bearingRad) * Math.sin(angularDistance) *
      Math.cos(lat1),
      Math.cos(angularDistance) -
      Math.sin(lat1) * Math.sin(lat2)
    );

    return [
      lat2 * 180 / Math.PI,
      lng2 * 180 / Math.PI
    ];
  }

  function drawWind(point, selectedModuleId) {
    windLayer.clearLayers();

    const readings = getSelectedReadings(selectedModuleId);

    const speedReading = getLatestFactor(readings, [
      'wind_speed'
    ]);

    const directionReading = getLatestFactor(readings, [
      'wind_direction'
    ]);

    if (!speedReading || !directionReading) {
      return {
        available: false
      };
    }

    const speed = Number(speedReading.value);
    const direction = Number(directionReading.value);

    if (
      !Number.isFinite(speed) ||
      !Number.isFinite(direction) ||
      direction < 0 ||
      direction > 360
    ) {
      return {
        available: false
      };
    }

    // Standard meteorological wind direction means
    // the direction FROM which wind originates.
    // The map arrow points in the direction TO which it travels.
    const travelBearing = (direction + 180) % 360;

    const endpoint = destinationPoint(
      point.latitude,
      point.longitude,
      travelBearing,
      WIND_ARROW_LENGTH_METERS
    );

    const origin = [
      point.latitude,
      point.longitude
    ];

    // Wind path.
    L.polyline(
      [origin, endpoint],
      {
        color: '#38dcff',
        weight: 4,
        opacity: 0.95,
        dashArray: '8, 8',
        lineCap: 'round'
      }
    ).addTo(windLayer);

    // Direction arrow.
    const arrow = L.marker(endpoint, {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({
        className: 'px-wind-marker',
        html: `
          <div class="px-wind-arrow"
               style="transform:rotate(${travelBearing}deg)">
            <svg viewBox="0 0 48 48"
                 xmlns="http://www.w3.org/2000/svg">
              <path d="M24 3 L42 43 L24 33 L6 43 Z"
                    fill="#38dcff"
                    stroke="#ffffff"
                    stroke-width="2"
                    stroke-linejoin="round"/>
            </svg>
          </div>
        `,
        iconSize: [46, 46],
        iconAnchor: [23, 23]
      })
    });

    arrow.addTo(windLayer);

    // Wind information label.
    const directionName = getCompassDirection(direction);

    const unit = speedReading.unit || 'km/h';

    const label = L.marker(
      [
        (point.latitude + endpoint[0]) / 2,
        (point.longitude + endpoint[1]) / 2
      ],
      {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'px-wind-marker',
          html: `
            <div class="px-wind-label">
              WIND FLOW
              <small>
                ${speed.toFixed(1)} ${unit} · ${directionName} (${direction.toFixed(0)}°)
              </small>
            </div>
          `,
          iconSize: [160, 44],
          iconAnchor: [80, 22]
        })
      }
    );

    label.addTo(windLayer);

    return {
      available: true,
      speed,
      direction,
      directionName,
      travelBearing,
      unit
    };
  }

  // --------------------------------------------------
  // POPUPS
  // --------------------------------------------------

  function makePopup(module, device, gpsFix, type) {
    const content = document.createElement('div');
    content.className = 'px-module-popup';

    const heading = document.createElement('strong');
    heading.textContent =
      module.name || module.module_code || 'PROMETHEUS X';

    const deviceLine = document.createElement('div');
    deviceLine.textContent =
      `Device: ${device.device_code || 'Unknown'}`;

    const locationLine = document.createElement('div');
    const status = document.createElement('div');

    status.className = 'px-popup-status';

    if (type === 'receiver') {
      locationLine.textContent =
        'Location: Illustrative receiver position';

      status.classList.add('px-popup-receiver');
      status.textContent = '● RECEIVER / GATEWAY';

    } else if (type === 'demo') {
      locationLine.textContent =
        'Location: Simulated demonstration position';

      status.classList.add('px-popup-demo');
      status.textContent = '● SIMULATED DEMO NODE';

    } else {
      locationLine.textContent = gpsFix
        ? 'Location: Live GPS fix'
        : 'Location: Configured map position';

      status.classList.add(
        gpsFix ? 'px-popup-live' : 'px-popup-configured'
      );

      status.textContent = gpsFix
        ? '● LIVE GPS'
        : '● CONFIGURED LOCATION';
    }

    const range = document.createElement('div');
    range.textContent = 'Illustrative LoRa range: 7–8 km';

    content.append(
      heading,
      deviceLine,
      locationLine,
      range,
      status
    );

    return content;
  }

  // --------------------------------------------------
  // MODULE ICON
  // --------------------------------------------------

  function createModuleIcon(gpsFix, moduleName, isDemo) {
    const markerClass = isDemo
      ? 'demo'
      : gpsFix ? 'live' : 'configured';

    const markerColor = isDemo
      ? '#39c6ff'
      : gpsFix ? '#39d98a' : '#ff7438';

    const safeName = document.createElement('span');
    safeName.textContent = moduleName || 'PROMETHEUS X';

    return L.divIcon({
      className: 'px-module-marker',
      html: `
        <div class="px-marker-container">
          <div class="px-module-label">
            ${safeName.innerHTML}
          </div>
          <div class="px-marker-shell ${markerClass}">
            <svg viewBox="0 0 24 24" fill="none"
                 xmlns="http://www.w3.org/2000/svg">
              <path
                d="M13.2 2.5C14 6.2 10.5 7.8 11.4 11
                C9.8 10.2 9.1 8.8 9.3 7.2
                C5.8 10.1 5 13 6.2 16.1
                C7.2 19 9.5 21 12.5 21
                C16.3 21 19 18.2 19 14.5
                C19 10.4 16.2 6.3 13.2 2.5Z"
                fill="${markerColor}"/>
            </svg>
          </div>
        </div>
      `,
      iconSize: [165, 78],
      iconAnchor: [82, 78],
      popupAnchor: [0, -75]
    });
  }

  // --------------------------------------------------
  // RECEIVER ICON
  // --------------------------------------------------

  function createReceiverIcon() {
    return L.divIcon({
      className: 'px-receiver-marker',
      html: `
        <div class="px-receiver-container">
          <div class="px-receiver-label">
            RECEIVER / GATEWAY
          </div>
          <div class="px-receiver-icon">
            <svg viewBox="0 0 24 24" fill="none"
                 stroke="#36c5ff" stroke-width="2"
                 stroke-linecap="round">
              <path d="M12 18v-7"/>
              <path d="M8 21h8"/>
              <path d="M9 11a4 4 0 0 1 6 0"/>
              <path d="M6 8a8 8 0 0 1 12 0"/>
              <path d="M3 5a12 12 0 0 1 18 0"/>
              <circle cx="12" cy="19" r="1" fill="#36c5ff"/>
            </svg>
          </div>
        </div>
      `,
      iconSize: [155, 70],
      iconAnchor: [77, 70],
      popupAnchor: [0, -65]
    });
  }

  // --------------------------------------------------
  // DEMO NODES
  // --------------------------------------------------

  function createDemoNodes(anchor) {
    const lat = anchor.latitude;
    const lng = anchor.longitude;

    return [
      {
        id: 'px-demo-m2',
        name: 'M-2 · DEMO',
        latitude: lat + 0.035,
        longitude: lng + 0.025
      },
      {
        id: 'px-demo-m3',
        name: 'M-3 · DEMO',
        latitude: lat - 0.025,
        longitude: lng + 0.055
      },
      {
        id: 'px-demo-m4',
        name: 'M-4 · DEMO',
        latitude: lat - 0.055,
        longitude: lng - 0.030
      }
    ].map(node => ({
      id: node.id,
      module: {
        id: node.id,
        name: node.name,
        module_code: node.name
      },
      device: {
        device_code: node.name.replace(' · DEMO', '')
      },
      latitude: node.latitude,
      longitude: node.longitude,
      gpsFix: false,
      isDemo: true
    }));
  }

  // --------------------------------------------------
  // COVERAGE
  // --------------------------------------------------

  function drawCoverage(nodes) {
    coverageLayer.clearLayers();

    const bounds = L.latLngBounds([]);

    nodes.forEach(node => {
      const center = L.latLng(
        node.latitude,
        node.longitude
      );

      const circle = L.circle(center, {
        radius: LORA_RADIUS_METERS,
        color: '#39c6ff',
        weight: 2,
        opacity: 0.8,
        fillColor: '#39c6ff',
        fillOpacity: 0.09,
        dashArray: '7, 7'
      });

      circle.addTo(coverageLayer);
      bounds.extend(circle.getBounds());

      L.marker(center, {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'px-range-marker',
          html:
            '<div class="px-range-label">LoRa RANGE<br>7–8 KM</div>',
          iconSize: [82, 34],
          iconAnchor: [41, 17]
        })
      }).addTo(coverageLayer);
    });

    return bounds;
  }

  // --------------------------------------------------
  // MESH CONNECTIONS
  // --------------------------------------------------

  function drawMeshConnections(nodes) {
    meshLayer.clearLayers();

    const connections = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 0],
      [0, 2],
      [1, 3]
    ];

    connections.forEach(([from, to]) => {
      const a = nodes[from];
      const b = nodes[to];

      if (!a || !b) return;

      L.polyline([
        [a.latitude, a.longitude],
        [b.latitude, b.longitude]
      ], {
        color: '#39c6ff',
        weight: 3,
        opacity: 0.85,
        dashArray: '9, 9',
        lineCap: 'round'
      }).addTo(meshLayer);
    });
  }

  // --------------------------------------------------
  // MAIN RENDER
  // --------------------------------------------------

  function renderModules(modules, selectedModuleId) {
    markerLayer.clearLayers();
    meshLayer.clearLayers();
    coverageLayer.clearLayers();
    windLayer.clearLayers();

    const realPoints = [];

    (Array.isArray(modules) ? modules : []).forEach(module => {
      const devices = Array.isArray(module.devices)
        ? module.devices
        : [];

      const locatedDevices = devices.filter(device =>
        validCoordinates(device.latitude, device.longitude)
      );

      if (locatedDevices.length) {
        locatedDevices.forEach(device => {
          realPoints.push({
            module,
            device,
            latitude: Number(device.latitude),
            longitude: Number(device.longitude),
            gpsFix: device.gps_fix === true,
            isDemo: false
          });
        });

      } else if (
        validCoordinates(module.latitude, module.longitude)
      ) {
        realPoints.push({
          module,
          device: {
            device_code: module.module_code || 'Module location'
          },
          latitude: Number(module.latitude),
          longitude: Number(module.longitude),
          gpsFix: module.gps_fix === true,
          isDemo: false
        });
      }
    });

    if (!realPoints.length) {
      if (stateElement) {
        stateElement.textContent =
          'No registered module coordinates are available in Project B.';
      }

      map.setView([DEFAULT_LAT, DEFAULT_LNG], 12);
      map.invalidateSize();
      return;
    }

    // Prefer the selected module as the map anchor.
    const anchor =
      realPoints.find(point =>
        point.module.id === selectedModuleId
      ) || realPoints[0];

    // Receiver visually offset from actual module.
    const receiver = {
      latitude: anchor.latitude + RECEIVER_OFFSET_LAT,
      longitude: anchor.longitude + RECEIVER_OFFSET_LNG,
      isReceiver: true
    };

    const demos = createDemoNodes(anchor);

    // Network topology: real module, receiver, and demo nodes.
    const topologyNodes = [
      {
        latitude: anchor.latitude,
        longitude: anchor.longitude
      },
      receiver,
      ...demos
    ];

    const bounds = drawCoverage(topologyNodes);

    drawMeshConnections(topologyNodes);

    // Real module markers.
    realPoints.forEach(point => {
      const name =
        point.module.module_code ||
        point.module.name ||
        point.device.device_code ||
        'PROMETHEUS X';

      const marker = L.marker(
        [point.latitude, point.longitude],
        {
          icon: createModuleIcon(point.gpsFix, name, false),
          zIndexOffset: 500
        }
      );

      marker.bindPopup(
        makePopup(
          point.module,
          point.device,
          point.gpsFix,
          'real'
        )
      );

      marker.addTo(markerLayer);
    });

    // Receiver marker.
    const receiverMarker = L.marker(
      [receiver.latitude, receiver.longitude],
      {
        icon: createReceiverIcon(),
        zIndexOffset: 1000
      }
    );

    receiverMarker.bindPopup(
      makePopup(
        { name: 'Prometheus X Receiver' },
        { device_code: 'PX-GATEWAY' },
        false,
        'receiver'
      )
    );

    receiverMarker.addTo(markerLayer);

    // Demo markers.
    demos.forEach(point => {
      const marker = L.marker(
        [point.latitude, point.longitude],
        {
          icon: createModuleIcon(false, point.module.name, true)
        }
      );

      marker.bindPopup(
        makePopup(point.module, point.device, false, 'demo')
      );

      marker.addTo(markerLayer);
    });

    // Draw wind for selected real module.
    const wind = drawWind(anchor, selectedModuleId);

    if (bounds.isValid()) {
      map.fitBounds(bounds, {
        padding: [65, 65],
        maxZoom: 13,
        animate: false
      });
    }

    if (stateElement) {
      const liveCount = realPoints.filter(
        point => point.gpsFix
      ).length;

      let message =
        `${realPoints.length} real module location(s); ` +
        `${liveCount} live GPS; ` +
        `${realPoints.length - liveCount} configured. ` +
        '1 live data source; 3 simulated nodes. ';

      if (wind.available) {
        message +=
          `Wind: ${wind.speed.toFixed(1)} ${wind.unit}, ` +
          `${wind.directionName} (${wind.direction.toFixed(0)}°). `;
      } else {
        message += 'Wind readings unavailable. ';
      }

      message += 'Illustrative LoRa coverage: 7–8 km per node.';

      stateElement.textContent = message;
    }

    map.invalidateSize();
  }

  // --------------------------------------------------
  // WORKSPACE INTEGRATION
  // --------------------------------------------------

  map.renderModules = renderModules;

  window.PX_INTELLIGENCE_MAP = map;

  if (stateElement) {
    stateElement.textContent =
      'Waiting for Project B module locations...';
  }

  map.whenReady(() => {
    requestAnimationFrame(() => {
      map.invalidateSize();
    });
  });

})();
