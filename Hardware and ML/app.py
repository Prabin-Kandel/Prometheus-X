"""Receives node readings, scores them with the model (when humidity and soil are present),
stores them in SQLite, sends them to the website through the px-telemetry-ingest function,
and serves a local dashboard."""
import re
import sqlite3
import threading
import time
import uuid
from datetime import datetime, timezone

import requests
from flask import Flask, Response, jsonify, request

from predict import predict_risk

# ---------- CONFIG ----------
INGEST_URL = "https://oyskyetdnwfpsorvceqw.supabase.co/functions/v1/px-telemetry-ingest"
PUBLISHABLE_KEY = "sb_publishable_3AuisfAtLO4ONV1WHC6Taw_CZwbPYH5"
DEVICE_CODE = "M-1"
DEVICE_TOKEN = "XGOqp1F6OLgBHe5itaL5btG392e3oueaYNRMIvX9jaE"   # set to "" before pushing to GitHub
# our field -> factor name; must match the factors listed on the module in the website
FACTORS = {
    "temp": "temperature",
    "hum":  "relative_humidity",
    "pres": "atmospheric_pressure",
    "soil": "soil_moisture",
    "mq2":  "mq2_raw",          # smoke sensor, raw ADC (needs "Smoke - MQ-2" ticked on the module)
}
MODEL_VERSION = "xgb-stage1-v1"
# ----------------------------

DB = "readings.db"
STAGE2_THRESHOLD = 0.6
app = Flask(__name__)


def db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn


with db() as c:
    c.execute("""CREATE TABLE IF NOT EXISTS readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts REAL, node TEXT, temp REAL, hum REAL, pres REAL, soil REAL,
        risk REAL, source TEXT)""")


def risk_level(risk):
    """0-1 risk -> the levels the px_fire_risk table accepts."""
    if risk < 0.3:
        return "Low"
    if risk < STAGE2_THRESHOLD:
        return "Moderate"
    if risk < 0.8:
        return "High"
    return "Critical"


def valid_location(lat, lng):
    """True for a real coordinate (not missing, not -999, not 0,0)."""
    try:
        lat, lng = float(lat), float(lng)
    except (TypeError, ValueError):
        return False
    return -90 <= lat <= 90 and -180 <= lng <= 180 and not (lat == 0 and lng == 0)


HINTS = {"mq2_raw": "('Smoke - MQ-2')", "wind_speed": "('Wind speed')",
         "wind_direction": "('Wind direction')", "pm25": "('PM2.5')", "pm10": "('PM10')"}
FALLBACK_LOCATION = (28.2096, 83.9856)   # used for the weather lookup when the node has no location
WIND_EVERY = 300                         # seconds between weather lookups (Open-Meteo updates every 15 min)
_wind = {"t": 0.0, "val": None}


def live_wind(lat, lng):
    """Current wind (speed m/s, direction deg) at the node from Open-Meteo, cached for WIND_EVERY s."""
    if time.time() - _wind["t"] < WIND_EVERY:
        return _wind["val"]
    if not valid_location(lat, lng):
        lat, lng = FALLBACK_LOCATION
    _wind["t"] = time.time()
    try:
        cur = requests.get("https://api.open-meteo.com/v1/forecast", timeout=8, params={
            "latitude": round(float(lat), 4), "longitude": round(float(lng), 4),
            "current": "wind_speed_10m,wind_direction_10m", "wind_speed_unit": "ms"}).json()["current"]
        _wind["val"] = (float(cur["wind_speed_10m"]), float(cur["wind_direction_10m"]))
        print(f"Live wind (Open-Meteo): {_wind['val'][0]} m/s from {_wind['val'][1]:.0f} deg")
    except Exception as e:
        print(f"Live wind not available: {e!r}")
    return _wind["val"]


_air = {"t": 0.0, "val": None}

# ---------- LAPTOP ALERT (beep) ----------
PM25_ALERT = 55.5        # ug/m3, US EPA "Unhealthy" starts here (display only, not used by the model)
RISK_ALERT = STAGE2_THRESHOLD   # 0.6 = High fire risk
ALERT_EVERY = 20         # seconds between beeps while an alert lasts
_last_beep = {"t": 0.0}


def _beep_pattern():
    try:
        import winsound
        for _ in range(3):
            winsound.Beep(2000, 250)
            time.sleep(0.1)
    except Exception:
        print("\a", end="", flush=True)      # not Windows: terminal bell


def check_alerts(risk, air):
    """Beeps on the laptop when fire risk or air quality is high."""
    reasons = []
    if risk is not None and risk >= RISK_ALERT:
        reasons.append(f"FIRE RISK {risk:.2f} ({risk_level(risk)})")
    if air and air[0] >= PM25_ALERT:
        reasons.append(f"AIR QUALITY UNHEALTHY: PM2.5 {air[0]:.0f} ug/m3")
    if not reasons:
        return
    print("\033[41m\033[97m ALERT: " + " | ".join(reasons) + " \033[0m")
    if time.time() - _last_beep["t"] >= ALERT_EVERY:
        _last_beep["t"] = time.time()
        threading.Thread(target=_beep_pattern, daemon=True).start()


def live_air(lat, lng):
    """Current PM2.5 and PM10 (ug/m3) at the node from Open-Meteo air quality (CAMS), cached for WIND_EVERY s."""
    if time.time() - _air["t"] < WIND_EVERY:
        return _air["val"]
    if not valid_location(lat, lng):
        lat, lng = FALLBACK_LOCATION
    _air["t"] = time.time()
    try:
        cur = requests.get("https://air-quality-api.open-meteo.com/v1/air-quality", timeout=8, params={
            "latitude": round(float(lat), 4), "longitude": round(float(lng), 4),
            "current": "pm2_5,pm10,us_aqi"}).json()["current"]
        _air["val"] = (float(cur["pm2_5"]), float(cur["pm10"]))
        print(f"Live air quality (Open-Meteo): PM2.5 {_air['val'][0]} PM10 {_air['val'][1]} ug/m3, US AQI {cur.get('us_aqi')}")
    except Exception as e:
        print(f"Live air quality not available: {e!r}")
    return _air["val"]


def push_to_website(values, source):
    """Send one event (up to 30 readings) to the telemetry function. Only sends values that exist."""
    event_id = re.sub(r"[^A-Za-z0-9._:-]", "-", f"{source}-{values['node']}-{uuid.uuid4()}")[:120]
    body = {
        "event_id": event_id,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
        "readings": [{"factor": name, "value": values[field]}
                     for field, name in FACTORS.items() if values[field] is not None],
    }
    lat, lng = values.get("lat"), values.get("lng")
    wind = live_wind(lat, lng)                      # from Open-Meteo, not from the node
    if wind:
        body["readings"] += [{"factor": "wind_speed", "value": wind[0]},
                             {"factor": "wind_direction", "value": wind[1]}]
    air = live_air(lat, lng)                        # from Open-Meteo, not from the node
    if air:
        body["readings"] += [{"factor": "pm25", "value": air[0]},
                             {"factor": "pm10", "value": air[1]}]
    # every valid location is sent; gps_fix says whether it is a live GPS fix or the fallback
    if valid_location(lat, lng):                    # saved in px_module_devices
        body["location"] = {"latitude": round(float(lat), 6), "longitude": round(float(lng), 6),
                            "gps_fix": bool(values.get("gps_fix"))}
    if values["risk"] is not None:                 # goes to the px_fire_risk table
        body["fire_risk"] = {
            "fire_probability": round(values["risk"] * 100, 2),
            "risk_level": risk_level(values["risk"]),
            "prediction_status": "predicted",
            "model_version": MODEL_VERSION,
        }
    try:
        headers = {"apikey": PUBLISHABLE_KEY,
                   "x-device-code": DEVICE_CODE,
                   "x-device-token": DEVICE_TOKEN,
                   "Content-Type": "application/json"}
        r = requests.post(INGEST_URL, json=body, timeout=10, headers=headers)
        # a factor not ticked on the module makes the whole event fail: drop it and send the rest
        dropped = []
        while r.status_code == 400 and "Factor is not configured" in r.text:
            bad = r.text.split(":")[-1].strip().strip('"}').strip()
            if not bad or bad in dropped:
                break
            dropped.append(bad)
            print(f"{bad} not sent: tick it on module M-1 in the website. " + HINTS.get(bad, ""))
            body["readings"] = [x for x in body["readings"] if x["factor"] != bad]
            if not body["readings"]:
                return False
            r = requests.post(INGEST_URL, json=body, timeout=10, headers=headers)
        if r.status_code != 200:
            print(f"Website ingest error {r.status_code}: {r.text[:300]}")
            return False
        reply = r.json()
        loc = reply.get("received_location")
        print(f"Supabase saved: factors={reply.get('received_factors')} "
              f"mq2={reply.get('received_mq2')} "
              f"location={'none' if not loc else (loc['latitude'], loc['longitude'], 'fix' if loc.get('gps_fix') else 'no fix')} "
              f"location_saved={reply.get('location_saved')} fire_risk_saved={reply.get('fire_risk_saved')}")
        if "location" in body:
            if "location_saved" not in reply:
                print("Location not saved: px-telemetry-ingest is still the old version, redeploy it.")
            elif reply["location_saved"] is False:
                print("Location not saved:", reply.get("location_error", "check px_module_devices columns"))
        if "fire_risk" in body and not reply.get("fire_risk_saved"):
            print("Fire risk not saved:", reply.get("fire_risk_error", "edge function not updated yet"))
        return True
    except requests.RequestException as e:
        print(f"Website not reachable: {e!r}")
        return False


# ---------- 24-HOUR RISK FORECAST ----------
# Same trained model, fed with Open-Meteo's hourly weather forecast for the node location.
FORECAST_HOURS = 24
FORECAST_EVERY = 1800          # seconds between forecast refreshes
_forecast = {"t": 0.0, "hours": [], "peak": None, "updated": None, "error": None}
_last_location = {"lat": None, "lng": None}


def compute_forecast():
    lat, lng = _last_location["lat"], _last_location["lng"]
    if not valid_location(lat, lng):
        lat, lng = FALLBACK_LOCATION
    h = requests.get("https://api.open-meteo.com/v1/forecast", timeout=15, params={
        "latitude": round(float(lat), 4), "longitude": round(float(lng), 4),
        "hourly": "temperature_2m,relative_humidity_2m,surface_pressure,soil_moisture_0_to_1cm",
        "forecast_hours": FORECAST_HOURS, "timezone": "Asia/Kathmandu"}).json()["hourly"]
    hours = []
    for i, ts in enumerate(h["time"]):
        t, rh, ps = h["temperature_2m"][i], h["relative_humidity_2m"][i], h["surface_pressure"][i]
        sm = h["soil_moisture_0_to_1cm"][i]
        if None in (t, rh, ps):
            continue
        # volumetric soil water (m3/m3) -> rough 0-100 % wetness like the training data (GWETTOP)
        soil_pct = 40.0 if sm is None else max(0.0, min(100.0, sm / 0.5 * 100))
        r = predict_risk(t, rh, ps, soil_pct)
        hours.append({"time": ts, "temp": t, "hum": rh, "risk": round(r, 3), "level": risk_level(r)})
    peak = max(hours, key=lambda x: x["risk"]) if hours else None
    return hours, peak


def forecast_loop():
    while True:
        try:
            hours, peak = compute_forecast()
            _forecast.update(hours=hours, peak=peak, error=None,
                             updated=datetime.now().strftime("%H:%M"))
            if peak:
                when = datetime.fromisoformat(peak["time"]).strftime("%a %H:%M")
                print(f"FORECAST next {FORECAST_HOURS} h: peak risk {peak['risk']:.2f} {peak['level']} "
                      f"at {when} ({peak['temp']:.0f} C, {peak['hum']:.0f}% humidity)")
                if peak["risk"] >= RISK_ALERT:
                    print("\033[43m\033[30m FORECAST ALERT: high fire risk expected " + when + " \033[0m")
                    threading.Thread(target=_beep_pattern, daemon=True).start()
        except Exception as e:
            _forecast["error"] = repr(e)
            print(f"Forecast not available: {e!r}")
        time.sleep(FORECAST_EVERY)


@app.get("/api/forecast")
def forecast():
    return jsonify(hours=_forecast["hours"], peak=_forecast["peak"], updated=_forecast["updated"],
                   error=_forecast["error"], threshold=STAGE2_THRESHOLD)


@app.post("/ingest")
def ingest():
    d = request.get_json(force=True)
    hum = d.get("hum")
    soil = d.get("soil")
    risk = None
    if hum is not None and soil is not None:
        risk = predict_risk(d["temp"], hum, d["pres"], soil)
    source = d.get("source", "sensor")
    values = {"node": d.get("node", "N1"), "temp": d["temp"], "hum": hum,
              "pres": d["pres"], "soil": soil, "mq2": d.get("mq2"),
              "risk": None if risk is None else round(risk, 4),
              "lat": d.get("lat"), "lng": d.get("lng"), "gps_fix": d.get("gps_fix", 0)}
    with db() as c:
        c.execute("INSERT INTO readings (ts,node,temp,hum,pres,soil,risk,source) VALUES (?,?,?,?,?,?,?,?)",
                  (time.time(), values["node"], values["temp"], values["hum"], values["pres"],
                   values["soil"], values["risk"], source))
    if valid_location(values["lat"], values["lng"]):
        _last_location.update(lat=values["lat"], lng=values["lng"])
    sent = push_to_website(values, source)
    check_alerts(values["risk"], _air["val"])
    return jsonify(ok=True, risk=None if risk is None else round(risk, 3), website=sent)


@app.get("/api/history")
def history():
    n = int(request.args.get("n", 60))
    with db() as c:
        rows = [dict(r) for r in c.execute("SELECT * FROM readings ORDER BY id DESC LIMIT ?", (n,))]
    return jsonify(rows=rows[::-1], now=time.time(), threshold=STAGE2_THRESHOLD)


PAGE = """§!doctype html>
§html>§head>§meta charset="utf-8">§title>Prometheus§/title>
§meta name="viewport" content="width=device-width,initial-scale=1">
§style>
 body{font-family:system-ui,sans-serif;background:#10151c;color:#e8edf2;margin:0;padding:20px;max-width:760px;margin:auto}
 h1{margin:0 0 4px} .sub{color:#8a97a6;margin-bottom:16px}
 .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
 .card{background:#1b232d;border-radius:10px;padding:12px}
 .label{color:#8a97a6;font-size:12px} .val{font-size:26px;font-weight:600}
 .risk{margin:16px 0;background:#1b232d;border-radius:10px;padding:14px}
 .bar{height:18px;background:#2a3542;border-radius:9px;overflow:hidden;margin-top:8px}
 #fill{height:100%;width:0;transition:width .4s,background .4s}
 .pill{display:inline-block;padding:2px 10px;border-radius:99px;font-size:12px;margin-left:8px}
 svg{width:100%;height:160px;background:#1b232d;border-radius:10px}
 #alert{display:none;background:#b3261e;border-radius:10px;padding:12px;margin:12px 0;font-weight:600}
§/style>§/head>§body>
§h1>Prometheus§/h1>
§div class="sub">Fire risk index §span id="status" class="pill">§/span> §span id="src" class="pill" style="background:#2a3542">§/span>§/div>
§div id="alert">HIGH FIRE RISK: Stage 2 sensors would wake now§/div>
§div class="grid">
 §div class="card">§div class="label">Temperature§/div>§div class="val" id="temp">-§/div>§/div>
 §div class="card">§div class="label">Humidity§/div>§div class="val" id="hum">-§/div>§/div>
 §div class="card">§div class="label">Pressure§/div>§div class="val" id="pres">-§/div>§/div>
 §div class="card">§div class="label">Soil moisture§/div>§div class="val" id="soil">-§/div>§/div>
§/div>
§div class="risk">§div class="label">Risk index (0-1), a relative score, not a prediction of fire§/div>
 §div class="val" id="risk">-§/div>§div class="bar">§div id="fill">§/div>§/div>
 §div class="label" style="margin-top:8px">Stage 2: §b id="stage2">-§/b>§/div>§/div>
§svg id="chart" viewBox="0 0 600 160" preserveAspectRatio="none">§/svg>
§div class="risk">§div class="label">Fire-risk FORECAST, next 24 h (same model, Open-Meteo forecast weather) §span id="fupd">§/span>§/div>
 §div class="val" id="fpeak" style="font-size:20px">-§/div>
 §svg id="fchart" viewBox="0 0 600 170" preserveAspectRatio="none" style="margin-top:8px">§/svg>§/div>
§script>
const status = document.getElementById('status');   // window.status is a built-in string, so get the element explicitly
const fmt = (v, d, u) => (v === null || v === undefined) ? '-' : v.toFixed(d) + u;
async function tick(){
  try{
    const r = await (await fetch('/api/history?n=60')).json();
    const rows = r.rows; if(!rows.length) return;
    const l = rows[rows.length-1], age = r.now - l.ts;
    const hasRisk = l.risk !== null && l.risk !== undefined;
    const high = hasRisk && l.risk > r.threshold;
    temp.textContent = fmt(l.temp, 1, ' C');
    hum.textContent = fmt(l.hum, 1, ' %');
    pres.textContent = fmt(l.pres, 0, ' hPa');
    soil.textContent = fmt(l.soil, 0, ' %');
    risk.textContent = hasRisk ? l.risk.toFixed(2) : 'n/a (needs humidity + soil)';
    fill.style.width = hasRisk ? (l.risk*100)+'%' : '0%';
    fill.style.background = !hasRisk ? '#2a3542' : (l.risk§0.3?'#2e9e5b':(l.risk§r.threshold?'#e0a800':'#d93025'));
    stage2.textContent = !hasRisk ? '-' : (high ? 'ACTIVE' : 'sleeping');
    alert_.style.display = high ? 'block' : 'none';
    const on = age § 30;
    status.textContent = on ? 'node online' : 'node offline';
    status.style.background = on ? '#1f6f43' : '#7a2e2e';
    src.textContent = 'source: ' + l.source;
    const rr = rows.filter(x => x.risk !== null && x.risk !== undefined);
    if (rr.length) {
      const pts = rr.map((x,i)=>((rr.length>1? i/(rr.length-1):0)*600)+','+(160-x.risk*150-5)).join(' ');
      chart.innerHTML = '§line x1="0" x2="600" y1="'+(160-r.threshold*150-5)+'" y2="'+(160-r.threshold*150-5)+'" stroke="#d93025" stroke-dasharray="4"/>'
        + '§polyline fill="none" stroke="#5aa9ff" stroke-width="2" points="'+pts+'"/>';
    } else {
      chart.innerHTML = '';
    }
  }catch(e){}
}
const alert_ = document.getElementById('alert');
tick(); setInterval(tick, 2000);
async function ftick(){
  try{
    const f = await (await fetch('/api/forecast')).json();
    if(!f.hours.length){ fpeak.textContent = f.error ? 'forecast unavailable' : 'loading forecast...'; return; }
    const p = f.peak, d = new Date(p.time);
    const col = r => r§0.3?'#2e9e5b':(r§f.threshold?'#e0a800':(r§0.8?'#e8710a':'#d93025'));
    fpeak.innerHTML = 'Peak: §b style="color:'+col(p.risk)+'">'+p.risk.toFixed(2)+' '+p.level+'§/b> at '
      + d.toLocaleString([], {weekday:'short', hour:'2-digit', minute:'2-digit'})
      + ' (' + p.temp.toFixed(0) + ' C, ' + p.hum.toFixed(0) + '% humidity)';
    fupd.textContent = '· updated ' + f.updated;
    const n = f.hours.length, w = 600 / n;
    const ty = 150 - f.threshold * 140;
    let g = '§line x1="0" x2="600" y1="'+ty+'" y2="'+ty+'" stroke="#d93025" stroke-dasharray="4"/>';
    f.hours.forEach((h, i) => {
      const bh = Math.max(2, h.risk * 140);
      g += '§rect x="'+(i*w+1)+'" y="'+(150-bh)+'" width="'+(w-2)+'" height="'+bh+'" fill="'+col(h.risk)+'">§title>'
        + h.time.slice(11,16) + '  risk ' + h.risk.toFixed(2) + '§/title>§/rect>';
      if (i % 3 === 0) g += '§text x="'+(i*w+w/2)+'" y="166" fill="#8a97a6" font-size="10" text-anchor="middle">'+h.time.slice(11,13)+'h§/text>';
    });
    fchart.innerHTML = g;
  }catch(e){}
}
ftick(); setInterval(ftick, 60000);
§/script>§/body>§/html>"""
# the page above is written with § instead of the "less than" sign; this puts it back
PAGE = PAGE.replace("§", chr(60))


@app.get("/")
def index():
    return Response(PAGE, mimetype="text/html")


if __name__ == "__main__":
    import os
    os.system("")          # lets the Windows console show the red ALERT colour
    threading.Thread(target=forecast_loop, daemon=True).start()
    app.run(host="0.0.0.0", port=5000, debug=False)