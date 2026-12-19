"""Reads the LoRa gateway (receiver ESP32) over USB and sends every real reading to app.py.

The gateway prints one line per packet:
DATA,id,temp,hum,pres,soil_raw,mq2,dht_temp,lat,lng,sats,gps_fix,rssi,snr
A missing sensor value arrives as -999 and is sent as null.

Usage:  py serial_bridge_lora.py COM13     (the RECEIVER's port; close Serial Monitor first)
"""
import sys
import time

import requests
import serial

URL = "http://127.0.0.1:5000/ingest"
BAUD = 115200
NODE = "N1"

SOIL_DRY = 4095   # raw reading in dry air
SOIL_WET = 1500   # raw reading in water (re-check with your sensor)

FIELDS = ["id", "temp", "hum", "pres", "soil_raw", "mq2", "dht_temp",
          "lat", "lng", "sats", "gps_fix", "rssi", "snr"]


def clean(v):
    return None if v is None or v <= -998 else v


def soil_percent(raw):
    if raw is None:
        return None
    pct = (SOIL_DRY - raw) / (SOIL_DRY - SOIL_WET) * 100
    return round(max(0.0, min(100.0, pct)), 1)


def parse(line):
    """Accepts 'DATA,...' anywhere in the line, with 11 fields (no rssi/snr) or 13 fields."""
    if "DATA," in line:
        line = line[line.index("DATA,") + 5:]
    parts = [p.strip() for p in line.split(",")]
    if len(parts) not in (11, 13):
        return None
    try:
        vals = [float(x) for x in parts]
    except ValueError:
        return None
    if len(vals) == 11:
        vals += [0.0, 0.0]                   # no rssi / snr in this line
    return dict(zip(FIELDS, vals))


if len(sys.argv) < 2:
    print("Usage: py serial_bridge_lora.py COM13  (the RECEIVER's port)")
    sys.exit(1)

ser = serial.Serial(sys.argv[1], BAUD, timeout=2)
log = open("gateway_log.txt", "a", encoding="utf-8")   # every raw line is saved here
print(f"Reading LoRa gateway on {sys.argv[1]}. Ctrl+C to stop.")

while True:
    try:
        raw = ser.readline().decode("utf-8", errors="ignore").strip()
    except serial.SerialException as e:
        print("Serial error:", e)
        break
    if not raw:
        continue
    log.write(raw + "\n")
    log.flush()

    d = parse(raw)
    if d is None:
        print(raw)
        continue

    temp = clean(d["temp"])
    if temp is None:
        temp = clean(d["dht_temp"])          # fall back to the DHT22 temperature
    payload = {
        "node": NODE,
        "temp": temp,
        "hum": clean(d["hum"]),
        "pres": clean(d["pres"]),
        "soil": soil_percent(clean(d["soil_raw"])),
        "mq2": clean(d["mq2"]),
        "lat": d["lat"], "lng": d["lng"],
        "gps_fix": int(d["gps_fix"]), "sats": int(d["sats"]),
        "rssi": d["rssi"], "snr": d["snr"],
        "source": "sensor",
    }
    print(f"packet #{int(d['id'])}: T={payload['temp']} H={payload['hum']} P={payload['pres']} "
          f"soil={payload['soil']}% mq2={payload['mq2']} rssi={d['rssi']:.0f}")
    if payload["temp"] is None or payload["pres"] is None:
        print("  -> skipped (no temperature or pressure)")
        continue
    try:
        r = requests.post(URL, json=payload, timeout=15)
        print("  -> app.py:", r.status_code, r.text[:200])
    except requests.RequestException as e:
        print("  -> could not reach app.py:", e)
    time.sleep(0.1)