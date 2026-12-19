"""Step 2: positives = fire cell-days; negatives = no-fire days from the SAME fire-prone cells."""
import calendar
import numpy as np
import pandas as pd
from sklearn.neighbors import BallTree

SEED, RATIO = 42, 5
W, S, E, N = 80.0, 26.3, 88.3, 30.5


def snap(x):
    return np.round(np.asarray(x) * 2) / 2


def cells_of(lat, lon):
    return [f"{a:.1f}_{b:.1f}" for a, b in zip(snap(lat), snap(lon))]


firms = pd.read_csv("data/firms.csv", parse_dates=["acq_date"])
power = pd.read_csv("data/power_all.csv", parse_dates=["date"])

# ---- positives: one row per (grid cell, day) with at least one detection, joined with weather
firms["grid_cell"] = cells_of(firms.latitude, firms.longitude)
pos = (firms.drop_duplicates(["grid_cell", "acq_date"])[["grid_cell", "acq_date"]]
       .rename(columns={"acq_date": "date"}))
pos = pos.merge(power, on=["grid_cell", "date"]).dropna()
pos["label"] = 1
print("positives:", len(pos))

# ---- negatives: same months, no detection within 5 km and +-2 days.
# Negatives are drawn ONLY from cells that have fires (fire_cells). Otherwise the model can
# cheat by learning elevation (pressure), because fires cluster in the low Terai while random
# negatives land on high mountains. Now it has to learn from weather on different days.
# The target ratio is 5:1; the real ratio is lower if there are not enough unique no-fire days.
rng = np.random.default_rng(SEED)
tree = BallTree(np.radians(firms[["latitude", "longitude"]].to_numpy()), metric="haversine")
fire_days = firms.acq_date.values.astype("datetime64[D]").astype(np.int64)
pos_keys = set(zip(pos.grid_cell, pos.date))
fire_cells = set(pos.grid_cell)
yrs, mos = pos.date.dt.year.values, pos.date.dt.month.values

target = RATIO * len(pos)
neg = {}
stale = 0
for _ in range(300):
    if len(neg) >= int(target * 1.15) or stale >= 5:
        break
    before = len(neg)
    k = 5000
    idx = rng.integers(0, len(pos), k)                       # copies the positives' month mix
    days = [int(rng.integers(1, calendar.monthrange(int(y), int(m))[1] + 1))
            for y, m in zip(yrs[idx], mos[idx])]
    dates = pd.to_datetime(pd.DataFrame({"year": yrs[idx], "month": mos[idx], "day": days}))
    lat, lon = rng.uniform(S, N, k), rng.uniform(W, E, k)
    cells = cells_of(lat, lon)
    near = tree.query_radius(np.radians(np.c_[lat, lon]), r=5 / 6371.0)
    dd = dates.values.astype("datetime64[D]").astype(np.int64)
    for i in range(k):
        if cells[i] not in fire_cells:
            continue                                         # only fire-prone cells
        key = (cells[i], dates.iloc[i])
        if key in pos_keys or key in neg:
            continue                                         # same cell-day as a fire
        if len(near[i]) and np.any(np.abs(fire_days[near[i]] - dd[i]) <= 2):
            continue
        neg[key] = 1
    stale = stale + 1 if len(neg) == before else 0           # stop if nothing new is found
    print("negative candidates:", len(neg))

neg = pd.DataFrame(list(neg), columns=["grid_cell", "date"]).merge(power, on=["grid_cell", "date"]).dropna()
neg = neg.sample(min(target, len(neg)), random_state=SEED)
neg["label"] = 0

# ---- features: only what the node can measure (dryness = temp / humidity)
df = pd.concat([pos, neg], ignore_index=True)
df["dryness"] = df.t2m / df.rh2m.clip(lower=1)
df = df[["grid_cell", "date", "label", "t2m", "rh2m", "ps", "gwettop", "dryness"]]
df.to_csv("dataset.csv", index=False)
print(f"dataset.csv: {len(df)} rows, positives {df.label.sum()}, negatives {(df.label == 0).sum()}")