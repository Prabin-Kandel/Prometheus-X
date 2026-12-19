"""Downloads daily mean PM2.5 / PM10 (CAMS, via Open-Meteo, no key) for every grid cell in dataset.csv.
Writes data/air_quality.csv with grid_cell,date,pm25,pm10."""
import time
from pathlib import Path
import pandas as pd
import requests

df = pd.read_csv("dataset.csv")
start, end = df.date.min(), df.date.max()
start = (pd.Timestamp(start) - pd.Timedelta(days=1)).strftime("%Y-%m-%d")   # for the 1-day lag
out = Path("data/air_quality.csv")
done = set(pd.read_csv(out).grid_cell) if out.exists() else set()
rows = []
for i, cell in enumerate(sorted(df.grid_cell.unique())):
    if cell in done:
        continue
    lat, lon = map(float, cell.split("_"))
    for attempt in range(4):
        try:
            r = requests.get("https://air-quality-api.open-meteo.com/v1/air-quality", timeout=60, params={
                "latitude": lat, "longitude": lon, "hourly": "pm2_5,pm10",
                "start_date": start, "end_date": end, "timezone": "Asia/Kathmandu"})
            r.raise_for_status()
            h = pd.DataFrame(r.json()["hourly"])
            break
        except Exception as e:
            print(cell, "retry", attempt, e); time.sleep(5 * (attempt + 1))
    else:
        continue
    h["date"] = h.time.str[:10]
    d = h.groupby("date")[["pm2_5", "pm10"]].mean().reset_index().rename(columns={"pm2_5": "pm25"})
    d.insert(0, "grid_cell", cell)
    d.to_csv(out, mode="a", header=not out.exists(), index=False)
    print(f"{i+1}: {cell} {len(d)} days, {d.pm25.isna().mean():.0%} missing")
    time.sleep(0.5)
