"""Receives node readings, scores them with the model (when humidity and soil are present),
stores them in SQLite, sends them to the website through the px-telemetry-ingest function,
and serves a local dashboard."""
import re
import sqlite3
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
    # only a REAL GPS fix is sent (the node's fixed fallback location is ignored)
    if values.get("gps_fix") and valid_location(lat, lng):   # saved in px_module_devices
        body["location"] = {"latitude": round(lat, 6), "longitude": round(lng, 6),
                            "gps_fix": True}
    if values["risk"] is not None:                 # goes to the px_fire_risk table
        body["fire_risk"] = {
            "fire_probability": round(values["risk"] * 100, 2),
            "risk_level": risk_level(values["risk"]),
            "prediction_status": "predicted",
            "model_version": MODEL_VERSION,
        }
    try:
        r = requests.post(
            INGEST_URL, json=body, timeout=10,
            headers={"apikey": PUBLISHABLE_KEY,
                     "x-device-code": DEVICE_CODE,
                     "x-device-token": DEVICE_TOKEN,
                     "Content-Type": "application/json"})
        if r.status_code == 400 and "mq2_raw" in r.text:
            # the module has no MQ-2 factor yet: send the other readings without it
            print("MQ-2 not sent: tick 'Smoke - MQ-2' on module M-1 in the website.")
            body["readings"] = [x for x in body["readings"] if x["factor"] != "mq2_raw"]
            if not body["readings"]:
                return False
            r = requests.post(
                INGEST_URL, json=body, timeout=10,
                headers={"apikey": PUBLISHABLE_KEY,
                         "x-device-code": DEVICE_CODE,
                         "x-device-token": DEVICE_TOKEN,
                         "Content-Type": "application/json"})
        if r.status_code != 200:
            print(f"Website ingest error {r.status_code}: {r.text[:300]}")
            return False
        reply = r.json()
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
    sent = push_to_website(values, source)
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
§script>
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
§/script>§/body>§/html>"""
# the page above is written with § instead of the "less than" sign; this puts it back
PAGE = PAGE.replace("§", chr(60))


@app.get("/")
def index():
    return Response(PAGE, mimetype="text/html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)