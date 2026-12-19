# 🔥 PROMETHEUS X
## Intelligent Wildfire Monitoring, Environmental Intelligence & Early-Warning System

**Monitor. Assess. Predict. Protect.**

Prometheus X is an integrated wildfire early-warning platform. Low-cost **LoRa sensor nodes** in the forest measure the conditions that come before a fire, a **fire-risk model trained on 13 years of NASA satellite fire data** turns those readings into a fire probability, and a secure **web intelligence dashboard** shows every node on a map with its risk, the wind, and the likely spread direction.

It connects field hardware, a base station, cloud infrastructure (Supabase), and dedicated public, authorized and administrative workspaces into one system.

> Built during the **ISTS Catalyst Hackathon, Pokhara, Nepal (19–20 December 2026)**.

---

# 📌 TABLE OF CONTENTS

1. Introduction
2. Vision and Mission
3. Project Objectives
4. System Overview
5. End-to-End Workflow
6. Platform Architecture
7. User Roles and Workspaces
8. Major Features
9. Technology Stack
10. Repository Structure
11. Hardware: Sensor Node and Gateway
12. LoRa Communication and Packet Format
13. Base Station Software
14. Fire-Risk Prediction Model
15. Live Environmental Context (Wind, Air Quality, Forecast)
16. Frontend Architecture
17. Backend Architecture and Supabase Infrastructure
18. Database Architecture
19. Sensor Integration and Units
20. GPS and Location Intelligence
21. Intelligence and Prediction Dashboard
22. Authentication and Authorization
23. API and Edge Functions
24. Security Architecture
25. Environment Configuration
26. Installation and Running the Full System
27. Backend and Frontend Deployment
28. Live Demonstration
29. Monitoring and Troubleshooting
30. Limitations
31. Future Development
32. Data Sources
33. Contributors
34. Project Philosophy

---

# 1. INTRODUCTION

Every spring (February–May), forest fires burn across the hills of Nepal. Most are noticed only after they have spread. Satellites see large fires only a few times a day, and remote forests have no mobile signal or power for ordinary IoT devices.

Prometheus X watches the conditions that come **before** a fire, warns when the risk climbs (now and for the next 24 hours), and confirms smoke once a fire starts.

It combines:

- Off-grid LoRa sensor nodes (no SIM, no Wi-Fi needed in the forest).
- Environmental sensors: temperature, humidity, pressure, soil moisture, smoke, GPS.
- A base station that scores every reading with a trained fire-risk model.
- Live wind, air quality and weather forecast data.
- Cloud telemetry storage in Supabase.
- A web dashboard with maps, analysis, historical data and fire-risk percentages.
- Administrator-controlled module and device management.

Prometheus X is not simply a monitoring website. It is an integrated hardware, data-science and software ecosystem.

---

# 2. VISION AND MISSION

## Vision

To develop an intelligent, connected and scalable environmental monitoring infrastructure that supports wildfire awareness, environmental observation and data-driven protection of natural ecosystems.

## Mission

To integrate hardware monitoring stations, environmental sensors, GPS, satellite-trained risk models, cloud infrastructure and digital intelligence into a unified platform that collects, organizes and presents environmental information.

## Core Principles

- Early awareness.
- Environmental protection.
- Continuous monitoring.
- Data reliability and honesty (no fake data; demo data is always labelled).
- Geographical intelligence.
- Hardware-software integration.
- Secure infrastructure.
- Scalability.

---

# 3. PROJECT OBJECTIVES

1. Build low-cost, off-grid environmental monitoring nodes.
2. Collect environmental measurements through integrated sensors.
3. Transmit readings over long-range LoRa radio to a base station.
4. Estimate fire probability using a model trained on real NASA fire and weather data.
5. Forecast fire risk for the next 24 hours.
6. Maintain a central registry of monitoring modules and devices.
7. Store telemetry, location and fire-risk records in structured databases.
8. Provide authorized users with monitoring and analysis dashboards.
9. Display node locations, wind and spread direction on a map.
10. Raise local alerts when risk or air pollution is high.
11. Provide a foundation for future expansion across community forests.

---

# 4. SYSTEM OVERVIEW

Prometheus X is organized into six layers.

| Layer | Name | What it does |
|---|---|---|
| 1 | **Field hardware** | ESP32 sensor node reads temperature, humidity, pressure, soil moisture, smoke and GPS |
| 2 | **LoRa communication** | 433 MHz radio carries each packet from the forest to the gateway |
| 3 | **Base station** | Gateway + Python bridge + `app.py`: cleans data, runs the fire-risk model, adds wind/air quality, raises alerts |
| 4 | **Backend** | Supabase Edge Functions validate devices and store readings, location and fire risk |
| 5 | **Database** | PostgreSQL stores modules, devices, measurements, sensor readings and fire-risk history |
| 6 | **Intelligence interface** | Web dashboard: overview, analysis, past data, prediction map |

### Two-stage detection

| Stage | What happens |
|---|---|
| **Stage 1: Predict** | Weather conditions go into the model, which returns a fire probability (0–100 %), now and for the next 24 h. |
| **Stage 2: Confirm** | At ≥ 60 % risk, Stage 2 turns on: the base station beeps, and smoke (MQ-2) and air quality (PM2.5) are watched as the "fire is happening" signal. |

---

# 5. END-TO-END WORKFLOW

```text
 FOREST                                  BASE STATION                        CLOUD / WEB
┌──────────────────────┐  LoRa 433 MHz  ┌─────────────────────┐  HTTPS  ┌──────────────────────┐
│ Sensor node (ESP32)  │ ─────────────▶ │ Gateway ESP32 (USB) │ ──────▶ │ Supabase Project B   │
│ BMP280 · DHT22       │  no SIM,       │         │           │         │ px-telemetry-ingest  │
│ soil · MQ-2 · GPS    │  no Wi-Fi      │ serial_bridge_lora  │         │ readings · risk · GPS│
└──────────────────────┘                │         │           │         └──────────┬───────────┘
                                        │ app.py              │                    │
  Open-Meteo: live wind, PM2.5,  ─────▶ │ · fire-risk model   │                    ▼
  hourly weather forecast               │ · 24 h forecast     │         ┌──────────────────────┐
                                        │ · alerts (beep)     │         │ px-authorized-data   │
  NASA FIRMS + POWER (2013–2025) ─────▶ │ · local dashboard   │         │ → Web dashboard      │
  (offline model training)              └─────────────────────┘         │ map · risk % · wind  │
                                                                        └──────────────────────┘
```

### Step by step

1. **Sense.** The node reads all sensors, averaging analog values over 20 samples to reduce noise.
2. **Transmit.** It sends one compact comma-separated packet over LoRa. Missing values are sent as `-999`.
3. **Receive.** The gateway ESP32 receives the packet, adds signal strength (RSSI/SNR) and prints it to USB serial.
4. **Bridge.** `serial_bridge_lora.py` parses the packet, converts units (soil raw → %, pressure hPa → kPa) and forwards it to `app.py`.
5. **Score.** `app.py` runs the calibrated XGBoost model and returns a fire probability and level.
6. **Enrich.** `app.py` adds live wind speed/direction and PM2.5/PM10 from Open-Meteo.
7. **Alert.** If risk ≥ 60 %, forecast risk ≥ 60 % or PM2.5 is unhealthy, the base station beeps.
8. **Store.** Readings, GPS location and fire risk are posted to `px-telemetry-ingest`, which authenticates the device and stores everything in Project B.
9. **Serve.** `px-authorized-data` returns modules, device locations, readings and fire-risk history to signed-in users.
10. **Visualize.** The dashboard shows each node on the map with its fire %, sensor values, wind arrow and downwind spread cone.

### Setting up a new module

1. An administrator creates a module in the admin workspace and enables the sensor factors it will report.
2. A device is added to the module, which issues a device token.
3. The device code and token are entered in the base station (`app.py`).
4. The node is flashed and powered; readings start appearing on the dashboard.

---

# 6. PLATFORM ARCHITECTURE

Prometheus X uses a two-project Supabase architecture.

## Project A — Main Prometheus X

- Administrator authentication.
- Authorized-user authentication.
- User management.
- Administrator sessions.
- OTP verification.
- Report management.
- Main platform access control.

## Project B — Prometheus X Modules

- Module registration.
- Device administration.
- Hardware telemetry ingestion.
- Environmental measurements and sensor readings.
- GPS location information.
- Fire-risk records.
- Authorized monitoring-data access.
- Public access requests.

### Architecture Diagram

```text
                    PROMETHEUS X
                         |
       +-----------------+-----------------+
       |                 |                 |
   PUBLIC SITE     AUTHORIZED AREA     ADMIN AREA
       |                 |                 |
       +-----------------+-----------------+
                         |
                  FRONTEND SYSTEM
                         |
              +----------+----------+
              |                     |
           PROJECT A             PROJECT B
        MAIN PLATFORM          MODULE SYSTEM
              |                     |
       Authentication          Module Registry
       User Management         Device Management
       Admin Management        Telemetry Ingestion
       Reports                 Environmental Data
       Sessions                GPS + Fire Risk
              |                     |
              +----------+----------+
                         |
                    POSTGRESQL
                         |
                   BASE STATION
           (bridge · fire-risk model · alerts)
                         |
                   LoRa GATEWAY
                         |
                 LoRa SENSOR NODES
                         |
              +----------+----------+
              |                     |
          ENVIRONMENTAL          GPS
             SENSORS           RECEIVER
```

---

# 7. USER ROLES AND WORKSPACES

## 7.1 Public Workspace

Location: `public/index.html`

- Introduces Prometheus X and its purpose.
- Provides public information.
- Supports access requests.
- Entry point to the platform.

Public JavaScript: `js/public/site.js`, `js/public/appwrite-config.js`, `js/public/appwrite-auth.js`

## 7.2 Authorized Workspace

Location: `authorized/`

| Page | Function |
|---|---|
| login.html | Authorized login |
| otp.html | OTP verification |
| overview.html | Monitoring overview with live fire % |
| analysis.html | Environmental analysis graphs |
| past-data.html | Historical readings and fire-risk history |
| prediction.html | Intelligence map: nodes, fire risk, wind, spread direction |
| report.html | Report and feedback |
| settings.html | User settings |

## 7.3 Administrator Workspace

Location: `admin/`

| Page | Function |
|---|---|
| login.html | Administrator login |
| otp.html | Administrator verification |
| dashboard.html | Administrative dashboard |
| users.html | User management |
| modules.html | Module management |
| module-add.html | Module registration |
| module-devices.html | Device management |
| module-login.html | Module administrator login |
| module-settings.html | Module settings (which sensor factors a module reports) |
| public-requests.html | Public access requests |
| reports.html | Report management |
| settings.html | Administrator settings |

## 7.4 Module Administrator

The module administration subsystem has its own login and manages modules and devices through Project B. Module administration and main platform administration use separate backend authorization.

---

# 8. MAJOR FEATURES

| Feature | Description |
|---|---|
| 📡 **Off-grid, long-range link** | LoRa 433 MHz. Tested at RSSI −99 dBm with a clean signal (SNR ≈ 9.5 dB) |
| 🌡️ **Five sensors per node** | BMP280, DHT22, capacitive soil moisture, MQ-2 smoke, NEO-6M GPS |
| 🔥 **Fire-risk percentage** | Low < 30 % · Moderate < 60 % · High < 80 % · Critical ≥ 80 % |
| 🔮 **24-hour risk forecast** | The model applied to the hourly weather forecast, showing when risk will peak |
| 🌬️ **Wind + spread direction** | Live wind; the map draws the downwind cone where a fire would most likely spread |
| 💨 **Smoke confirmation** | MQ-2 plus live PM2.5 / PM10 |
| 🚨 **Local alerts** | Base station beeps on high current risk, high forecast risk or unhealthy air |
| 📍 **Live GPS tracking** | Real node position; last valid fix is kept, invalid coordinates are never shown as live |
| 🔋 **Field mode** | Deep-sleep firmware that wakes more often when it senses heat, dry air or smoke |
| 🗺️ **Network topology view** | Gateway, nodes, LoRa links and coverage on one map |
| 📊 **Analysis and history** | Graphs and historical readings with fire-risk history |
| 🔐 **Role-based access** | Public, authorized and administrator workspaces with OTP login |
| 🧩 **Module management** | Register modules and devices, issue device tokens, choose reported sensor factors |
| 📝 **Reports and requests** | Feedback reports and public access requests with admin review |

---

# 9. TECHNOLOGY STACK

| Component | Technology |
|---|---|
| Node and gateway firmware | Arduino C++ on ESP32 (LoRa, Adafruit BMP280, DHT, TinyGPSPlus) |
| Radio | Ra-02 SX1278 LoRa, 433 MHz |
| Base station | Python: Flask, pyserial, requests, pandas, NumPy |
| Machine learning | XGBoost, scikit-learn (isotonic calibration), joblib |
| Training data | NASA FIRMS (VIIRS), NASA POWER |
| Live context | Open-Meteo (wind, air quality, hourly forecast) |
| Frontend | HTML5, CSS3, JavaScript |
| Maps and charts | Leaflet, ECharts |
| Backend | Supabase Edge Functions (Deno, TypeScript) |
| Database | PostgreSQL (Supabase) |
| Authentication | Supabase Auth and custom OTP workflows |
| Email delivery | Resend |
| Public auth integration | Appwrite configuration |

---

# 10. REPOSITORY STRUCTURE

```text
Prometheus-X/
│
├── index.html
├── public/                 public website
├── authorized/             authorized workspace pages
├── admin/                  administrator workspace pages
├── css/                    admin, authorized, public, theme, shared styles
├── js/
│   ├── admin/              admin auth, gates, modules, reports, requests
│   ├── authorized/         auth, gate, intelligence, prediction map, Project B data
│   ├── core/               api, config, theme, ui, navigation
│   ├── modules/            module add, devices, login, list, Project B config
│   ├── public/             public site + Appwrite config
│   ├── shared/             px-topology.js (map network layout)
│   └── supabase/           client, config, auth, guards, OTP UI
│
├── supabase/
│   ├── functions/
│   │   ├── px-admin-auth/
│   │   ├── px-authorized-auth/
│   │   ├── px-authorized-users/
│   │   ├── px-reports/
│   │   └── module function/
│   │       ├── px-authorized-data/
│   │       ├── px-device-admin/
│   │       ├── px-modules-registry/
│   │       ├── px-public-requests/
│   │       └── px-telemetry-ingest/
│   └── migrations/
│       ├── (Project A migrations)
│       └── Modules/        (Project B migrations)
│
├── firmware/               (branch ml-training-and-arduino)
│   ├── node_sender/             sensor node, fast updates
│   ├── node_sender_deepsleep/   field mode with adaptive deep sleep
│   └── gateway_receiver/        LoRa → USB serial
│
└── ml/                     (branch ml-training-and-arduino)
    ├── data_download.py         NASA FIRMS + POWER download
    ├── build_dataset.py         builds the labelled training set
    ├── train_stage1.py          trains and calibrates the model
    ├── predict.py               loads the model, returns fire probability
    ├── findings.py              figures and statistics
    ├── fetch_air_quality.py     air-quality experiment
    ├── model.json · calibrator.joblib
    ├── dataset.csv · test.csv
    ├── requirements.txt
    └── results/findings/        figures
```

The base-station scripts (`app.py`, `serial_bridge_lora.py`) run on the laptop next to the gateway. They hold the device token, so they are kept out of the public repository.

---

# 11. HARDWARE: SENSOR NODE AND GATEWAY

### Components

| Component | Purpose |
|---|---|
| ESP32 Dev Module × 2 | Sensor node and gateway |
| Ra-02 LoRa (SX1278, 433 MHz) × 2 | Long-range radio link |
| BMP280 | Temperature and pressure |
| DHT22 | Humidity and temperature |
| Capacitive soil moisture sensor | Soil / fuel moisture |
| MQ-2 | Smoke and combustible gas |
| NEO-6M GPS | Node location |
| 10 kΩ + 20 kΩ resistors | Divider for the MQ-2 output (5 V → 3.3 V) |
| 5 V power bank | Node power |

### Node wiring

| Part | ESP32 |
|---|---|
| Ra-02 | **3.3 V only** · SCK 18 · MISO 19 · MOSI 23 · NSS 5 · RST 14 · DIO0 26 |
| BMP280 | 3.3 V · SDA 21 · SCL 22 |
| DHT22 | GPIO 4 (10 kΩ pull-up) |
| Soil sensor | GPIO 34 |
| MQ-2 | VCC 5 V (VIN) · AO → 10 kΩ → **GPIO 35** → 20 kΩ → GND |
| NEO-6M | TX → 16 · RX → 17 |

**Gateway:** ESP32 + Ra-02 on the same LoRa pins, connected to the base-station laptop by USB.

### Firmware

| Sketch | Purpose |
|---|---|
| `node_sender` | Reads all sensors every few seconds, averages analog values, sends over LoRa. Location stays `-999` until a real GPS fix; the last valid fix is kept. |
| `node_sender_deepsleep` | Field mode: sleeps between readings and wakes faster when it senses dry air, heat or smoke. The last GPS fix is kept in RTC memory. |
| `gateway_receiver` | Receives LoRa packets and prints them as `DATA,...` lines with RSSI and SNR. |

Arduino board setting: **ESP32 Dev Module**.

---

# 12. LoRa COMMUNICATION AND PACKET FORMAT

**LoRa settings:** 433 MHz · SF7 · BW 125 kHz · CR 4/5 · sync word `0x12` · CRC on · 14 dBm

### Gateway output line

```text
DATA,id,temp,hum,pres,soil_raw,mq2,dht_temp,lat,lng,sats,gps_fix,rssi,snr
```

- Missing values are sent as `-999`, so one failed sensor never breaks a packet.
- `gps_fix` is 1 only when the GPS has a valid, recent fix.
- RSSI and SNR are added by the gateway to monitor link quality.

---

# 13. BASE STATION SOFTWARE

The base station is a laptop connected to the gateway by USB.

| Script | Responsibility |
|---|---|
| `serial_bridge_lora.py` | Reads the gateway COM port, parses `DATA` lines, converts units, forwards each reading to `app.py` |
| `app.py` | Flask service: runs the fire-risk model, fetches wind and air quality, computes the 24 h forecast, beeps on alerts, keeps a local SQLite log, serves a local dashboard, and pushes readings, location and fire risk to Supabase |
| `predict.py` | Loads `model.json` + `calibrator.joblib` and returns probability and level |
| `start_prometheus.bat` | Starts `app.py` and the bridge together |

### Alert thresholds

| Alert | Trigger |
|---|---|
| Fire risk | Current probability ≥ 60 % |
| Forecast | Any hour in the next 24 h ≥ 60 % |
| Air quality | PM2.5 ≥ 55.5 µg/m³ (unhealthy) |

The local dashboard at `http://127.0.0.1:5000` keeps working even when the internet drops.

---

# 14. FIRE-RISK PREDICTION MODEL

**Goal:** given the weather at a place, estimate how likely a fire is to be detected there.

| | |
|---|---|
| **Fire labels** | NASA **FIRMS** VIIRS (S-NPP) active-fire detections over Nepal (464,444 detections) |
| **Weather** | NASA **POWER** daily data, 0.5° grid |
| **Period** | 13 fire seasons: **2013–2025**, February–May |
| **Training set** | 38,182 cell-days (12,202 fire, 25,980 no-fire) |
| **Features** | air temperature, relative humidity, surface pressure, top-soil wetness, dryness index (temperature ÷ humidity) |
| **Model** | Gradient-boosted trees (XGBoost) with **monotone constraints**: hotter and drier can only raise risk |
| **Calibration** | Isotonic regression, so the output reads as a probability |
| **Validation** | Grouped 5-fold cross-validation by grid cell, plus a held-out test set of regions never seen in training |

### Results

| Metric | Value |
|---|---|
| ROC-AUC, 5-fold grouped CV | **0.78** |
| ROC-AUC, held-out regions (5,776 days) | **0.77** |
| Precision-recall AUC | **0.62** (random baseline 0.29) |

### Findings from the data

- **61 %** of all detections fall in **April**, the peak danger month.
- Fire activity varies up to **9.4×** between years, driven by how dry the season is.
- **Humidity matters most.** Heating alone barely moves the risk, but drying the air does:

| Conditions | Fire probability |
|---|---|
| 18 °C, 62 % RH | 18 % Low |
| 32 °C, 62 % RH | 18 % Low |
| 32 °C, 40 % RH | 53 % Moderate |
| 25 °C, 30 % RH | 84 % Critical |
| 40 °C, 15 % RH | 96 % Critical |

**Tested and dropped:** adding PM2.5 / PM10 as model inputs did not improve prediction (AUC 0.779 → 0.777). Air quality mostly rises *after* a fire starts, so it is used as a confirmation signal, not a predictor.

### Risk levels

| Probability | Level |
|---|---|
| < 30 % | Low |
| 30–60 % | Moderate |
| 60–80 % | High (Stage 2 on) |
| ≥ 80 % | Critical |

> The model predicts **conditions favourable to fire**. It does not "see" fire. Smoke is the confirmation stage.

Figures (`ml/results/findings/`): fires per season, season timing, fire map, fire vs. normal days, node reading → risk, model performance (ROC and precision-recall curves).

---

# 15. LIVE ENVIRONMENTAL CONTEXT

`app.py` adds live data from **Open-Meteo** (free, no key) for the node's location:

| Data | Use | Refresh |
|---|---|---|
| Wind speed and direction | Stored as sensor factors; drawn on the map as an arrow and downwind spread cone | every 5 min |
| PM2.5 / PM10 | Smoke confirmation and air-quality alert | every 5 min |
| Hourly weather forecast | Fed through the same model to give a 24 h fire-risk forecast and peak hour | every 30 min |

---

# 16. FRONTEND ARCHITECTURE

## Core JavaScript — `js/core/`

| File | Responsibility |
|---|---|
| api.js | Shared API communication |
| config.js | Common configuration |
| email.js | Email-related functionality |
| footer.js | Footer behavior |
| mobile-navigation.js | Mobile navigation |
| site-meta.js | Site metadata |
| theme-bootstrap.js | Initial theme setup |
| theme-settings.js | Theme preferences |
| theme.js | Theme management |
| ui.js | Shared UI utilities |
| workspace-exit.js | Workspace exit functionality |

## Authorized JavaScript — `js/authorized/`

| File | Responsibility |
|---|---|
| analysis-project-b.js | Project B analysis integration |
| auth.js | Authorized authentication |
| gate.js | Workspace access control |
| intelligence.js | Intelligence map: nodes, fire %, wind arrow, spread cone |
| prediction-map.js | Map functionality |
| project-b-data.js | Project B data integration |
| report.js | Reporting |
| workspace.js | Authorized workspace (live refresh every 15 s) |
| workspace-legacy.js | Legacy workspace implementation |

## Administrator JavaScript — `js/admin/`

auth.js, gate.js, modules.js, phase2-gate.js, public-requests.js, reports-inbox.js, workspace.js

## Module JavaScript — `js/modules/`

| File | Responsibility |
|---|---|
| module-add.js | Module registration interface |
| module-api.js | Module API integration |
| module-devices.js | Device management |
| module-login.js | Module administrator login |
| module-logout-confirm.js | Logout confirmation |
| modules-list.js | Module listing |
| project-b-config.js | Project B configuration |

## Supabase JavaScript — `js/supabase/`

supabase-client.js, supabase-config.js, supabase-auth.js, auth-guard.js, role-guard.js, otp-ui.js

---

# 17. BACKEND ARCHITECTURE AND SUPABASE INFRASTRUCTURE

The backend uses Supabase Edge Functions to give controlled access to database operations, so privileged database credentials are never exposed in the browser.

- **Project A** manages the core platform: admin and authorized authentication, OTP, users, sessions, reports.
- **Project B** manages hardware and monitoring: modules, devices, device authentication, telemetry, sensor readings, GPS, fire risk, authorized data retrieval, public requests.

Project B verifies administrator or authorized-user sessions against Project A using:

- `PX_PROJECT_A_URL`
- `PX_PROJECT_A_PUBLISHABLE_KEY`

---

# 18. DATABASE ARCHITECTURE

## Project A — `supabase/migrations/`

Tables: `admin_login_challenges`, `admin_sessions`, `authorized_login_challenges`, `authorized_reports`, `authorized_users`, `profiles`, `user_roles`

Functions: `consume_authorized_otp_challenge()`, `is_authorized_email()`, `rls_auto_enable()`, plus an event trigger that enables Row Level Security on new public tables.

## Project B — `supabase/migrations/Modules/`

| Table | Contents |
|---|---|
| `px_modules` | Modules and their reported sensor factors |
| `px_module_devices` | Devices, token hash, **latitude, longitude, gps_fix, location_updated_at** |
| `px_module_measurements` | One row per received packet |
| `px_sensor_readings` | Individual sensor values per measurement |
| `px_fire_risk` | fire_probability (0–100), risk_level, prediction_status, model_version |
| `px_module_admins`, `px_module_admin_sessions` | Module administration |
| `px_module_audit_log`, `px_module_auth_attempts` | Audit and rate limiting |
| `px_public_access_requests` | Public access requests |

Key function: `px_store_measurement()` validates and stores measurements and sensor readings.

Migrations configure Row Level Security, indexes, foreign keys, unique and validation constraints, function permissions and event triggers.

**Important:** apply Project A migrations only to Project A and Project B migrations only to Project B.

---

# 19. SENSOR INTEGRATION AND UNITS

| Measurement | Source | Unit |
|---|---|---|
| Temperature | BMP280 (DHT22 backup) | °C |
| Relative humidity | DHT22 | % |
| Atmospheric pressure | BMP280 | hPa |
| Soil moisture | Capacitive sensor (raw → %) | % |
| MQ-2 raw | MQ-2 via voltage divider | Raw ADC |
| Wind speed | Open-Meteo | m/s |
| Wind direction | Open-Meteo | degrees |
| PM2.5 / PM10 | Open-Meteo | µg/m³ |
| Latitude / longitude | NEO-6M GPS | degrees |

### MQ-2

The MQ-2 is stored as a **raw ADC value** (`mq2_raw`). It is used as a relative smoke indicator, not a calibrated concentration. It needs a few minutes to warm up and also reacts to other combustible gases.

### Missing sensor values

A value may be missing because the sensor is disconnected, the firmware sent `-999`, the module does not have that factor enabled, the field name differs, validation rejected it, or the frontend does not map it.

---

# 20. GPS AND LOCATION INTELLIGENCE

Location is saved on `px_module_devices` (latitude, longitude, gps_fix, location_updated_at) and returned per module and per device by `px-authorized-data`.

```text
NEO-6M GPS → NODE → LoRa → GATEWAY → BRIDGE → app.py
          → PX-TELEMETRY-INGEST → px_module_devices
          → PX-AUTHORIZED-DATA → AUTHORIZED WORKSPACE → LEAFLET MAP
```

- The node sends `-999` until it has a valid fix, and keeps the last real fix afterwards.
- The map distinguishes a **live GPS fix** from a last-known or configured location.
- Missing or invalid coordinates are never shown as a verified live location.
- Example nodes on the topology map are clearly marked as illustrative.

---

# 21. INTELLIGENCE AND PREDICTION DASHBOARD

Implemented in `authorized/prediction.html`, `js/authorized/intelligence.js`, `js/authorized/prediction-map.js`, `js/authorized/project-b-data.js` and `js/shared/px-topology.js`.

It shows:

- Every node on a Leaflet map, coloured by fire-risk level.
- Fire probability (%) and the latest sensor values per node, including MQ-2.
- Live wind arrow and the **downwind spread cone**.
- Network topology: gateway, nodes, LoRa links and coverage.
- Automatic refresh every 15 seconds.

The fire probability comes from the documented, validated model in Section 14.

---

# 22. AUTHENTICATION AND AUTHORIZATION

## Administrator — `px-admin-auth`

Email-based OTP (8 digits, 5-minute lifetime, 5 attempts), HMAC-protected OTPs, email delivery through Resend, 4-hour admin sessions, origin validation.

## Authorized users — `px-authorized-auth`

Email normalization, OTP (5-minute lifetime, 5 attempts, 30-second resend interval), session handling, origin validation.

## User management — `px-authorized-users`

Backend management of authorized users.

## Devices — `px-telemetry-ingest`

Each device authenticates with its module code and its own device token. Only a hash of the token is stored.

The frontend also uses authentication and role guards on every protected page.

---

# 23. API AND EDGE FUNCTIONS

| # | Function | Project | Purpose |
|---|---|---|---|
| 1 | px-admin-auth | A | Administrator authentication and OTP |
| 2 | px-authorized-auth | A | Authorized-user authentication and OTP |
| 3 | px-authorized-users | A | Authorized-user administration |
| 4 | px-reports | A | Reports and feedback |
| 5 | px-modules-registry | B | Module registry (status: draft, active, disabled, retired) |
| 6 | px-device-admin | B | Device administration |
| 7 | px-telemetry-ingest | B | Device telemetry: validates token and values, stores readings, optional `location` and `fire_risk` |
| 8 | px-authorized-data | B | Modules, device locations, readings and fire-risk history for signed-in users |
| 9 | px-public-requests | B | Public access requests |

### Telemetry payload (base station → `px-telemetry-ingest`)

```json
{
  "factors": { "temperature": 24.1, "relative_humidity": 58.2, "atmospheric_pressure": 879.4,
               "soil_moisture": 12.0, "mq2_raw": 310, "wind_speed": 2.4,
               "wind_direction": 210, "pm25": 18.0, "pm10": 31.0 },
  "location": { "latitude": 28.2007, "longitude": 83.9892, "gps_fix": true },
  "fire_risk": { "fire_probability": 21.0, "risk_level": "Low",
                 "prediction_status": "predicted", "model_version": "xgb-stage1-v1" }
}
```

Only the factors enabled on the module are accepted.

---

# 24. SECURITY ARCHITECTURE

- **Backend validation** of every request before sensitive operations.
- **OTP authentication** for administrators and authorized users.
- **Backend-managed sessions** for protected operations.
- **Row Level Security** through migrations.
- **Cross-project verification** of sessions between Project B and Project A.
- **Origin restrictions** via `PX_ALLOWED_ORIGINS`.
- **Per-device tokens**, stored only as hashes.
- **Secrets stay out of Git**: device tokens, NASA FIRMS key, service-role keys, Resend keys and OTP secrets are never committed.

---

# 25. ENVIRONMENT CONFIGURATION

## Frontend configuration

```text
js/core/config.js
js/supabase/supabase-config.js
js/supabase-config.js
js/modules/project-b-config.js
js/public/appwrite-config.js
```

Only public credentials belong in frontend configuration.

## Backend environment variables

| Variable | Purpose |
|---|---|
| SUPABASE_URL | Supabase project URL |
| SUPABASE_SERVICE_ROLE_KEY | Server-side database access |
| SUPABASE_PUBLISHABLE_KEY | Publishable key |
| SUPABASE_ANON_KEY | Public key fallback where used |
| RESEND_API_KEY | Email service authentication |
| PX_EMAIL_FROM | Verification email sender |
| PX_OTP_HMAC_SECRET | OTP protection secret |
| PX_ALLOWED_ORIGINS | Allowed browser origins |
| PX_PROJECT_A_URL | Main project URL |
| PX_PROJECT_A_PUBLISHABLE_KEY | Main project public key |
| PX_MODULE_ADMIN_UID | Module administrator identity |

## Base station configuration (in `app.py`, not committed)

| Setting | Purpose |
|---|---|
| Ingest URL + publishable key | Project B `px-telemetry-ingest` endpoint |
| `DEVICE_CODE` | Module code (case-sensitive, e.g. `M-1`) |
| `DEVICE_TOKEN` | Device token issued in module devices |

## Model training (`ml/data_download.py`)

| Setting | Purpose |
|---|---|
| `MAP_KEY` | Free NASA FIRMS map key (left blank in the repository) |

---

# 26. INSTALLATION AND RUNNING THE FULL SYSTEM

### 1. Hardware

1. Wire the node and gateway as in Section 11.
2. In Arduino IDE, install the ESP32 board package and the libraries: LoRa, Adafruit BMP280, DHT sensor library, TinyGPSPlus.
3. Flash `gateway_receiver` to the gateway and `node_sender` (or `node_sender_deepsleep`) to the node. Board: **ESP32 Dev Module**.

### 2. Base station

```bash
pip install -r ml/requirements.txt
```

Fill in the Supabase URL, key, device code and device token in `app.py`, then start:

```bash
py app.py
py serial_bridge_lora.py COM13      # use your gateway's COM port
```

or double-click `start_prometheus.bat`. Local dashboard: `http://127.0.0.1:5000`.

### 3. Website (local)

```bash
git clone https://github.com/Prabin-Kandel/Prometheus-X.git
cd Prometheus-X
python -m http.server 5500
```

Or use the VS Code Live Server extension. Check the Project A and Project B configuration, deployed functions, allowed origins and migrations.

### 4. Retrain the model (optional)

```bash
cd ml
py data_download.py     # needs a free NASA FIRMS map key
py build_dataset.py
py train_stage1.py
py findings.py          # figures in results/findings/
```

---

# 27. BACKEND AND FRONTEND DEPLOYMENT

### Project A

Deploy `px-admin-auth`, `px-authorized-auth`, `px-authorized-users`, `px-reports` and apply `supabase/migrations/`.

### Project B

Deploy `px-modules-registry`, `px-device-admin`, `px-telemetry-ingest`, `px-authorized-data`, `px-public-requests` and apply `supabase/migrations/Modules/`.

The Project B functions live in `supabase/functions/module function/`. The folder name contains a space, so quote it in deployment commands.

In the module settings, enable the factors the node reports (temperature, humidity, pressure, soil moisture, MQ-2 raw, wind speed, wind direction, PM2.5, PM10).

### Frontend

The frontend is a static site (HTML, CSS, JavaScript). Keep the directory structure, set the backend configuration and allowed origins, and verify login, module management and live data. Publishing the frontend does **not** deploy Edge Functions, apply migrations or set secrets.

### Verification checklist

1. Functions deployed and secrets set.
2. Database schema applied.
3. Login and OTP work.
4. Module and device registered.
5. Base station shows "Supabase saved" for each packet.
6. Readings, location and fire risk appear on the dashboard.

---

# 28. LIVE DEMONSTRATION

1. In room air the node reads about 18 % (Low).
2. Blow warm, dry air over the node. Humidity drops, the risk climbs to **High / Critical** on the map, Stage 2 turns on and the base station **beeps**.
3. Hold incense near the MQ-2. The smoke reading jumps, which is the confirmation stage.
4. Remove the heat. The risk falls back as the humidity recovers.
5. The 24 h forecast on the local dashboard shows when tomorrow's risk will peak.

---

# 29. MONITORING AND TROUBLESHOOTING

| Problem | Check |
|---|---|
| No packets at the base station | Gateway COM port, USB cable, LoRa settings match on both boards, antenna fitted |
| `COM port not found` | Replug the gateway; list ports and use the right one |
| Base station receives but website shows nothing | Internet connection, device code (case-sensitive), device token, "Supabase saved" line, `px-authorized-data` deployed |
| A sensor value is missing | Wiring, `-999` in the packet, factor enabled on the module, field name |
| MQ-2 jumps around | Firm wiring, divider resistors, warm-up time; values are averaged over 20 samples |
| Soil always 0 % (raw 4095) | Sensor connection and GPIO 34; test in a cup of water |
| GPS location missing | Needs open sky for a fix; `gps_fix` must be 1; check `px_module_devices` location fields |
| OTP email not received | `RESEND_API_KEY`, `PX_EMAIL_FROM`, sender verification, function logs |
| Map not loading | Leaflet JS/CSS, container size, tile connectivity |
| Data not appearing in general | Browser console, network requests, Supabase URL/key, CORS, function logs, RLS |

---

# 30. LIMITATIONS

- The model learns from regional satellite weather (0.5° grid), while a node measures one spot. It gives a **relative risk**, not a certainty.
- It is trained on the February–May fire season and is most meaningful then.
- The MQ-2 gives a raw value, needs warm-up and reacts to several gases.
- In field mode the MQ-2 heater (~150 mA) stays on. Full battery savings need a MOSFET power switch.
- The base station needs internet to reach Supabase and Open-Meteo; local scoring and alerts keep working offline.
- One node was live during the hackathon. The other nodes on the map are **illustrative placements** showing how the network grows.

---

# 31. FUTURE DEVELOPMENT

- Solar power, weatherproof enclosure and MOSFET power switching for months of battery life.
- Multi-node LoRa mesh across a real community forest.
- SMS / Telegram alerts to forest offices and communities.
- NASA FIRMS live hotspots on the map and vegetation dryness from Sentinel-2.
- Retraining with ground data from deployed nodes.
- Device health monitoring and automated notifications.
- Expanded reporting and administrative analytics.

---

# 32. DATA SOURCES

- **NASA FIRMS**: VIIRS S-NPP active-fire detections
- **NASA POWER**: daily meteorological data
- **Open-Meteo**: live wind, air quality and hourly forecast
- **OpenStreetMap / Esri**: map tiles

Tools and data used during the hackathon are listed in [`DISCLOSURE.md`](DISCLOSURE.md).

---

# 33. CONTRIBUTORS

| Contributor | Contribution |
|---|---|
| **Prabin Kandel** | Software development: frontend architecture, backend Edge Functions, database, authentication, module management and the web intelligence dashboard |
| **Aarav** | Hardware and data: sensor node and gateway design, ESP32 firmware, LoRa network, base station (bridge, alerts, forecast), NASA data pipeline and the fire-risk model |
| **Akarsha Acharya** | Hardware support: wiring and assembly of the sensor node and gateway, connecting and checking sensors, soldering, and hardware testing |

### Development areas

**Software:** frontend, backend, database, authentication, APIs, dashboards, intelligence map.

**Hardware and data:** monitoring hardware, wiring, sensor integration, LoRa communication, firmware, base station, data collection, model training and evaluation.

---

# 34. PROJECT PHILOSOPHY

**Environmental protection should be supported by accessible information, connected technology and intelligent monitoring.**

Prometheus X bridges physical observation in the forest and digital intelligence on the screen. By connecting low-cost hardware, satellite-trained risk models, cloud infrastructure and geographical visualization, it aims to warn communities **before** a fire, not after.

---

# 🔥 PROMETHEUS X

### Monitor. Assess. Predict. Protect.

**An integrated environmental monitoring and wildfire early-warning system.**

**Project:** Prometheus X · **Event:** ISTS Catalyst Hackathon, Pokhara 2026 · **Focus:** Wildfire early warning
