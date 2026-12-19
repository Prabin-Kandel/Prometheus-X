# Prometheus X: Forest Fire Early Warning for Nepal

Prometheus X is a low-cost forest fire early warning system. A sensor node in the forest measures the conditions that let fires start and spread. It sends them over LoRa to a gateway at a base station. A risk model trained on 13 years of satellite fire records for Nepal turns the readings into a 0–1 fire-risk index. The result appears on a live map and dashboard, with a 24-hour forecast and local alerts.

Built for a hackathon in Pokhara, Nepal.

---

## Why

Nepal loses thousands of hectares of forest to fire every dry season. Our analysis of NASA satellite data found:

- **464,444 fire detections** in the 13 seasons from 2013 to 2025.
- **61% of all fires in April.** The season peaks in mid-April, so March and April are when warnings matter most.
- **A 9.4× swing between years:** 2015 had 7,238 detections and 2016 had 67,964. Fire risk depends heavily on each year's weather, not just on location.
- Fire days are clearly **hotter and drier**: median 23 °C and 36% humidity, against 18 °C and 51% on normal days.

Most forests have no sensors at all, and satellites only see a fire once it is already burning. Prometheus X measures the conditions on the ground, before a fire starts.

---

## How it works

```
 FOREST                                 BASE STATION (laptop)                     CLOUD
┌──────────────────┐   LoRa 433 MHz   ┌──────────────────┐  USB   ┌──────────────────────────┐   HTTPS   ┌───────────────────┐
│ Sensor node      │ ───────────────► │ LoRa gateway     │ ─────► │ serial_bridge_lora.py    │           │ Supabase          │
│ ESP32 + sensors  │  long range      │ ESP32 + SX1278   │        │        │                 │           │  telemetry +      │
│ BMP280, DHT22,   │                  └──────────────────┘        │        ▼                 │ ────────► │  fire-risk tables │
│ soil, MQ-2, GPS  │                                              │ app.py                   │           │        │          │
└──────────────────┘                                              │  • risk model            │           │        ▼          │
                                                                  │  • live wind + PM2.5     │           │ Prometheus X      │
                                                                  │  • 24 h risk forecast    │           │ website + map     │
                                                                  │  • local dashboard/alert │           └───────────────────┘
                                                                  └──────────────────────────┘
```

1. **Sense:** every 2 seconds the node reads temperature, humidity, pressure, soil moisture, smoke (MQ-2) and GPS position.
2. **Send:** the readings go out as one compact LoRa packet (433 MHz, SF7, CRC on). No WiFi or mobile network is needed in the forest.
3. **Receive:** the gateway ESP32 passes each packet to the laptop over USB. `serial_bridge_lora.py` parses it, converts the soil reading to a percentage and forwards it.
4. **Score:** `app.py` turns temperature, humidity, pressure and soil moisture into a fire-risk index from 0 to 1. Readings are stored locally in SQLite.
5. **Enrich:** live wind speed and direction, and PM2.5/PM10 air quality, are fetched for the node's location from Open-Meteo.
6. **Publish:** everything is pushed to Supabase through an authenticated edge function. The Prometheus X website then shows each module on a satellite map with its GPS position, wind direction and latest readings.
7. **Warn:** at a risk of 0.6 or above (High) the system goes into "Stage 2". The laptop beeps, and the website flags the module.

---

## Features

| Feature | Details |
|---|---|
| Live sensor telemetry | Temperature, humidity, pressure, soil moisture, smoke (MQ-2), GPS |
| Long-range, offline link | LoRa 433 MHz, point-to-point node → gateway |
| Fire-risk index | 0–1 score: Low (< 0.3), Moderate (< 0.6), High (< 0.8), Critical (≥ 0.8) |
| 24-hour risk forecast | The same model run on hourly forecast weather, to show when risk will peak tomorrow |
| Live wind | Speed and direction drawn on the map as a downwind arrow, the likely direction of fire spread |
| Air quality | Live PM2.5 / PM10 shown next to the MQ-2 smoke reading, for display only |
| GPS location | Live fix when available, fixed fallback location otherwise; shown on the map |
| Local alerts | The laptop beeps on High fire risk, a High forecast or unhealthy air (PM2.5 ≥ 55.5 µg/m³) |
| Local dashboard | `http://localhost:5000`: live values, risk bar, history chart, 24 h forecast |
| Cloud website | Module management, live map, readings history, fire-risk records (Supabase) |
| Deep sleep (optional) | Firmware variant that sleeps between readings and wakes more often when hot, dry or smoky |

---

## Hardware

| Part | Purpose | Node pin (ESP32) |
|---|---|---|
| ESP32 DevKit ×2 | Node + gateway | – |
| SX1278 / Ra-02 LoRa 433 MHz ×2 | Radio link | SCK 18, MISO 19, MOSI 23, NSS 5, RST 14, DIO0 26 |
| BMP280 | Temperature + pressure | I²C: SDA 21, SCL 22 |
| DHT22 | Humidity (+ backup temperature) | GPIO 4 |
| Capacitive soil moisture sensor | Topsoil wetness | GPIO 34 (ADC) |
| MQ-2 | Smoke / combustible gas | GPIO 35 (ADC) |
| NEO-6M GPS | Node location | RX 16, TX 17 |

The gateway uses the same LoRa wiring as the node, with no sensors.

> **Note:** the ESP32 ADC pins take a maximum of 3.3 V. Power the MQ-2 heater from 5 V, but bring its analog output down to 3.3 V with a voltage divider.

---

## The risk model

**Data:**
- **Fires:** NASA FIRMS VIIRS (S-NPP) active-fire detections over Nepal, 2013–2025, February–May.
- **Weather:** NASA POWER daily temperature, humidity, surface pressure and topsoil wetness.
- **Grid:** detections are snapped to a 0.5° grid. A grid cell on a day with at least one fire counts as a *fire day*. *No-fire days* are sampled from the same fire-prone cells, so the model learns about weather, not just geography.
- **Size:** 38,182 cell-days in total: 12,202 fire and 25,980 no-fire.

**Model:**
- **Algorithm:** gradient-boosted trees (XGBoost) with **monotonic constraints**. Risk can only go up as temperature rises and only down as humidity or soil wetness rise. This keeps the output physically sensible.
- **Inputs:** temperature, relative humidity, pressure, topsoil wetness, and a dryness term (temperature / humidity). Location and date are deliberately left out.
- **Calibration:** isotonic calibration, so the score behaves like a probability.

**Results:** tested on grid cells the model never saw during training.

| Metric | Score | Baseline (guessing) |
|---|---|---|
| ROC-AUC | **0.77** | 0.50 |
| AUC-PR | **0.62** | 0.29 |

We also tested adding air quality (PM2.5 / PM10) as an input. It did **not** improve the results (AUC 0.779 without it, 0.777 with it), so it is shown as a live indicator instead of being used by the model.

<p align="center">
  <img src="results/findings/2_fire_season_timing.png" width="45%">
  <img src="results/findings/3_fire_map.png" width="45%">
</p>
<p align="center">
  <img src="results/findings/4_fire_vs_normal_days.png" width="45%">
  <img src="results/findings/6_model_performance.png" width="45%">
</p>

> The output is a **relative risk index**: it shows how favourable conditions are for fire. It does not predict that a fire will definitely happen.

---

## Getting started

### 1. Requirements

- Windows, macOS or Linux with Python 3.10+
- Arduino IDE with the ESP32 board package, and these libraries: **LoRa** (Sandeep Mistry), **Adafruit BMP280**, **DHT sensor library**, **TinyGPSPlus**

```bash
pip install -r requirements.txt
```

### 2. Flash the boards

| Board | Sketch |
|---|---|
| Node | `firmware/node_sender` (or `firmware/node_sender_deepsleep` for the low-power version) |
| Gateway | `firmware/gateway_receiver` |

Select **ESP32 Dev Module** as the board, then upload.

### 3. Configure

In `app.py`, set your own Supabase function URL, publishable key, device code and device token:

```python
INGEST_URL      = "https://<project>.supabase.co/functions/v1/px-telemetry-ingest"
PUBLISHABLE_KEY = "..."
DEVICE_CODE     = "M-1"
DEVICE_TOKEN    = ""      # keep this out of git
```

On the website, tick the factors this module sends: temperature, humidity, pressure, soil moisture, Smoke - MQ-2, wind speed, wind direction, PM2.5 and PM10. Any reading that isn't ticked is skipped automatically.

### 4. Run

On Windows, double-click **`start_prometheus.bat`**. To start it by hand:

```bash
py app.py                          # risk model, cloud sync, dashboard on :5000
py serial_bridge_lora.py COM13     # gateway port (find it with: py -m serial.tools.list_ports)
```

Open **http://localhost:5000** for the local dashboard. Use `stop_prometheus.bat` to stop everything.

### 5. Rebuild the model (optional)

```bash
py data_download.py      # NASA FIRMS + NASA POWER (needs a free FIRMS map key)
py build_dataset.py      # fire / no-fire cell-days
py train_stage1.py       # trains, calibrates, saves model.json + calibrator.joblib
py findings.py           # figures in results/findings/
```

---

## Project structure

```
├── app.py                  # ingest API, risk scoring, Supabase sync, wind / air quality, forecast, alerts, dashboard
├── firmware/               # ESP32 sketches: node_sender, node_sender_deepsleep, gateway_receiver
├── serial_bridge_lora.py   # reads the LoRa gateway over USB and forwards readings to app.py
├── predict.py              # loads the model and returns a 0–1 risk index
├── train_stage1.py         # model training, cross-validation, calibration
├── data_download.py        # NASA FIRMS + NASA POWER download
├── build_dataset.py        # builds the fire / no-fire training set
├── fetch_air_quality.py    # historical PM2.5 / PM10 (used for the air-quality experiment)
├── findings.py             # analysis figures for the presentation
├── model.json              # trained model
├── calibrator.joblib       # probability calibration
├── results/                # figures and findings
├── start_prometheus.bat    # one-click start (Windows)
└── stop_prometheus.bat
```

---

## Limitations

- **One real node.** The extra nodes on the map are illustrative, to show how a mesh would cover a forest.
- **Coarse training grid.** The model learned from 0.5° (~55 km) weather cells. A single node measures a much smaller microclimate, so treat the index as relative.
- **Uncalibrated MQ-2.** It detects smoke but is not calibrated to ppm. Use it as a "smoke present" signal.
- **Power.** The MQ-2 heater draws about 150 mA. Long battery life needs the heater and the GPS switched off between readings, not only deep sleep.

## Roadmap

- [ ] Multi-node LoRa mesh with relay nodes
- [ ] Solar power, with a MOSFET to switch the MQ-2 and GPS
- [ ] SMS / Telegram alerts for forest offices and community forest user groups
- [ ] Vegetation dryness from Sentinel-2 imagery
- [ ] Fine-tune the model with readings from real deployed nodes

---

## Data sources and credits

- [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/): VIIRS active-fire detections
- [NASA POWER](https://power.larc.nasa.gov/): daily meteorology and soil wetness
- [Open-Meteo](https://open-meteo.com/): live and forecast weather, and air quality (CAMS)
- [Esri World Imagery](https://www.arcgis.com/) and [Leaflet](https://leafletjs.com/): website map
- [Supabase](https://supabase.com/): backend and database

---

## Team

**Prometheus X**, built in Pokhara, Nepal.
