"""Step 1: NASA FIRMS VIIRS fire detections + NASA POWER daily weather for Nepal."""
import json, sys, time
from datetime import date, timedelta
from io import StringIO
from pathlib import Path

import numpy as np
import pandas as pd
import requests

MAP_KEY = "c55c476f8b63b568339db5ed4629cba3"

W, S, E, N = 80.0, 26.3, 88.3, 30.5      # Nepal bounding box
YEARS = list(range(2013, 2026))          # 13 dry seasons (Feb-May), 2013-2025
SOURCE = "VIIRS_SNPP_SP"
FIRMS_DIR, POWER_DIR = Path("data/firms"), Path("data/power")
FIRMS_DIR.mkdir(parents=True, exist_ok=True)
POWER_DIR.mkdir(parents=True, exist_ok=True)


def snap(x):
    return np.round(np.asarray(x) * 2) / 2   # 0.5 degree grid


def get(url, params=None, tries=5):
    for i in range(tries):
        try:
            r = requests.get(url, params=params, timeout=120)
            if r.status_code == 200:
                return r
            if 400 <= r.status_code < 500 and r.status_code != 429:
                raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
            print(f"  HTTP {r.status_code}, retry {i + 1}/{tries}")
        except requests.RequestException as e:
            print(f"  {e!r}, retry {i + 1}/{tries}")
        time.sleep(2 * 2 ** i)
    raise RuntimeError(f"Failed after {tries} tries: {url}")


def download_firms():
    frames = []
    for year in YEARS:
        d, end = date(year, 2, 1), date(year, 5, 31)
        while d <= end:
            n = min(5, (end - d).days + 1)           # API allows 1-5 days per request
            f = FIRMS_DIR / f"{SOURCE}_{d}.csv"
            if f.exists():
                text = f.read_text()
            else:
                url = (f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/"
                       f"{MAP_KEY}/{SOURCE}/{W},{S},{E},{N}/{n}/{d}")
                text = get(url).text
                if text.strip() and "latitude" not in text.splitlines()[0]:
                    sys.exit(f"FIRMS error (bad MAP_KEY?): {text[:200]}")
                f.write_text(text)
                time.sleep(1)
            df = pd.read_csv(StringIO(text)) if text.strip() else pd.DataFrame()
            print(f"FIRMS {d} +{n}d: {len(df)} detections")
            if len(df):
                frames.append(df)
            d += timedelta(days=n)
    fires = pd.concat(frames, ignore_index=True)
    conf = fires["confidence"].astype(str).str.lower().str[0]
    fires = fires[conf.isin(["n", "h"])]
    fires.to_csv("data/firms.csv", index=False)
    print(f"Saved data/firms.csv: {len(fires)} nominal/high detections")


def download_power():
    lats = np.arange(snap(S), snap(N) + 0.25, 0.5)
    lons = np.arange(snap(W), snap(E) + 0.25, 0.5)
    cells = [(float(a), float(b)) for a in lats for b in lons]
    frames = []
    for i, (la, lo) in enumerate(cells, 1):
        cid = f"{la:.1f}_{lo:.1f}"
        f = POWER_DIR / f"{cid}.json"
        try:
            if f.exists():
                js = json.loads(f.read_text())
            else:
                params = dict(parameters="T2M,RH2M,PS,GWETTOP", community="AG",
                              latitude=la, longitude=lo,
                              start=f"{YEARS[0]}0201", end=f"{YEARS[-1]}0531", format="JSON")
                r = get("https://power.larc.nasa.gov/api/temporal/daily/point", params)
                f.write_text(r.text)
                js = r.json()
                time.sleep(0.5)
        except RuntimeError as e:
            print(f"POWER {cid}: skipped ({e})")
            continue
        df = pd.DataFrame(js["properties"]["parameter"]).replace(-999, np.nan)
        df.index = pd.to_datetime(df.index, format="%Y%m%d")
        df = df.rename(columns=str.lower).rename_axis("date").reset_index()
        df = df[df["date"].dt.month.between(2, 5)]
        df["grid_cell"] = cid
        frames.append(df)
        print(f"POWER {i}/{len(cells)} {cid}")
    pd.concat(frames).to_csv("data/power_all.csv", index=False)
    print("Saved data/power_all.csv")


if __name__ == "__main__":
    download_firms()
    download_power()