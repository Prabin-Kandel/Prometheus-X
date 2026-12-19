(() => {
  if (typeof L === 'undefined') {
    return;
  }

  const element = document.querySelector('#prediction-map');

  if (!element || window.PX_INTELLIGENCE_MAP) {
    return;
  }

  const map = L.map(element, {
    zoomControl: true,
    scrollWheelZoom: true
  }).setView([28.3, 84], 7);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors'
  }).addTo(map);

  window.PX_INTELLIGENCE_MAP = map;
})();
