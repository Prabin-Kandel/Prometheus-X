"""Step 4: key findings + figures for the judges.
Reads data/firms.csv, dataset.csv, test.csv, model.json, calibrator.joblib
Writes results/findings/*.png and results/findings/findings.txt

Usage:  py findings.py
"""
from pathlib import Path

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import (average_precision_score, precision_recall_curve,
                             roc_auc_score, roc_curve)
from xgboost import XGBClassifier

OUT = Path("results/findings")
OUT.mkdir(parents=True, exist_ok=True)
FEATURES = ["t2m", "rh2m", "ps", "gwettop", "dryness"]
FIRE, CALM, INK, GRID = "#d1495b", "#2e86ab", "#222222", "#e6e6e6"
POKHARA = (28.2096, 83.9856)

plt.rcParams.update({"figure.dpi": 110, "savefig.dpi": 200, "axes.spines.top": False,
                     "axes.spines.right": False, "axes.grid": True, "grid.color": GRID,
                     "axes.axisbelow": True, "font.size": 11})
notes = []


def save(fig, name, finding):
    fig.tight_layout()
    fig.savefig(OUT / name, bbox_inches="tight")
    plt.close(fig)
    notes.append(f"[{name}]\n  {finding}\n")
    print("saved", OUT / name)


# ---------------- data ----------------
fires = pd.read_csv("data/firms.csv", parse_dates=["acq_date"])
fires = fires[fires.acq_date.dt.month.between(2, 5)]
df = pd.read_csv("dataset.csv", parse_dates=["date"])
test = pd.read_csv("test.csv")
model = XGBClassifier()
model.load_model("model.json")
cal = joblib.load("calibrator.joblib")


def risk(frame):
    return np.clip(cal.predict(model.predict_proba(frame[FEATURES])[:, 1]), 0, 1)


years = sorted(fires.acq_date.dt.year.unique())
span = f"{years[0]}-{years[-1]}"

# ---------- 1. fires per season ----------
per_year = fires.groupby(fires.acq_date.dt.year).size()
fig, ax = plt.subplots(figsize=(9, 4))
bars = ax.bar(per_year.index.astype(str), per_year.values, color=CALM)
top = per_year.idxmax()
bars[list(per_year.index).index(top)].set_color(FIRE)
ax.set_title(f"Satellite fire detections in Nepal, Feb-May {span}")
ax.set_ylabel("VIIRS detections (nominal/high)")
ax.tick_params(axis="x", rotation=45)
ratio = per_year.max() / per_year.min()
save(fig, "1_fires_per_season.png",
     f"{len(fires):,} fire detections over {len(years)} seasons. Worst season {top} "
     f"({per_year.max():,}); best season {per_year.idxmin()} ({per_year.min():,}): a {ratio:.1f}x swing "
     f"between years, so fire risk depends strongly on each year's weather.")

# ---------- 2. when in the season ----------
wk = fires.acq_date.dt.isocalendar().week.astype(int)
by_week = fires.groupby(wk).size() / len(years)
fig, ax = plt.subplots(figsize=(9, 4))
ax.fill_between(by_week.index, by_week.values, color=FIRE, alpha=0.25)
ax.plot(by_week.index, by_week.values, color=FIRE, lw=2)
peak = int(by_week.idxmax())
ax.axvline(peak, color=INK, ls="--", lw=1)
ax.set_xticks([5, 9, 14, 18, 22], ["Feb", "Mar", "Apr", "May", "Jun"])
ax.set_title("When fires happen: average detections per week")
ax.set_ylabel("Detections per week (avg per season)")
month_share = fires.acq_date.dt.month.value_counts(normalize=True).sort_index() * 100
save(fig, "2_fire_season_timing.png",
     f"Fires peak in ISO week {peak} (mid-April). Share by month: "
     + ", ".join(f"{['', '', 'Feb', 'Mar', 'Apr', 'May'][m]} {v:.0f}%" for m, v in month_share.items())
     + ". March-April is when early warning matters most.")

# ---------- 3. where ----------
fig, ax = plt.subplots(figsize=(10, 5.2))
hb = ax.hexbin(fires.longitude, fires.latitude, gridsize=70, bins="log", cmap="inferno_r", mincnt=1)
ax.plot(POKHARA[1], POKHARA[0], marker="*", ms=16, color=CALM, mec="white", mew=1.2)
ax.annotate("Pokhara (our node)", (POKHARA[1], POKHARA[0]), xytext=(8, 8),
            textcoords="offset points", fontsize=10, color=INK,
            bbox=dict(boxstyle="round,pad=0.2", fc="white", ec="none", alpha=0.85))
ax.set_xlim(80, 88.3); ax.set_ylim(26.3, 30.5); ax.set_aspect("equal")
ax.set_xlabel("Longitude"); ax.set_ylabel("Latitude")
ax.set_title(f"Where fires happen in Nepal ({span})")
fig.colorbar(hb, ax=ax, label="detections (log scale)", shrink=0.8)
fires["cell"] = (np.round(fires.latitude * 2) / 2).astype(str) + "N " + (np.round(fires.longitude * 2) / 2).astype(str) + "E"
top_cells = fires.cell.value_counts().head(3)
save(fig, "3_fire_map.png",
     "Fires cluster in the Terai and Chure/Siwalik hills (south) and thin out in the high Himalaya. "
     f"Top 0.5-degree hotspots: " + "; ".join(f"{c} ({n:,})" for c, n in top_cells.items()) + ".")

# ---------- 4. fire days vs normal days ----------
items = [("t2m", "Temperature (C)"), ("rh2m", "Humidity (%)"),
         ("gwettop", "Topsoil wetness (0-1)"), ("dryness", "Dryness = temp / humidity")]
fig, axes = plt.subplots(1, 4, figsize=(14, 3.8))
lines = []
for ax, (col, lab) in zip(axes, items):
    a, b = df.loc[df.label == 0, col], df.loc[df.label == 1, col]
    bins = np.linspace(df[col].quantile(0.01), df[col].quantile(0.99), 40)
    ax.hist(a, bins=bins, density=True, alpha=0.55, color=CALM, label="no fire")
    ax.hist(b, bins=bins, density=True, alpha=0.55, color=FIRE, label="fire")
    ax.axvline(a.median(), color=CALM, lw=2); ax.axvline(b.median(), color=FIRE, lw=2)
    ax.set_title(lab, fontsize=11); ax.set_yticks([])
    lines.append(f"{lab}: fire median {b.median():.2f} vs no-fire {a.median():.2f}")
axes[0].legend(frameon=False)
fig.suptitle("Fire days vs normal days in the same places (same factors our node measures)", y=1.02)
save(fig, "4_fire_vs_normal_days.png", " | ".join(lines))

# ---------- 5. what the node sees -> risk ----------
hum = np.linspace(10, 95, 120)
fig, axes = plt.subplots(1, 2, figsize=(12, 4.2), sharey=True)
for t, c in zip([15, 22, 30, 38], ["#7fb3d5", "#2e86ab", "#f39c4a", FIRE]):
    g = pd.DataFrame({"t2m": t, "rh2m": hum, "ps": 90.0, "gwettop": 0.35})
    g["dryness"] = g.t2m / g.rh2m.clip(lower=1)
    axes[0].plot(hum, risk(g), color=c, lw=2.2, label=f"{t} C")
axes[0].set_xlabel("Humidity (%)"); axes[0].set_ylabel("Risk index (0-1)")
axes[0].set_title("Risk vs humidity (soil wetness 35%)"); axes[0].legend(title="Temperature", frameon=False, loc="upper right")
soil = np.linspace(0.05, 0.9, 120)
for h, c in zip([20, 40, 60, 80], [FIRE, "#f39c4a", "#2e86ab", "#7fb3d5"]):
    g = pd.DataFrame({"t2m": 28.0, "rh2m": h, "ps": 90.0, "gwettop": soil})
    g["dryness"] = g.t2m / g.rh2m.clip(lower=1)
    axes[1].plot(soil * 100, risk(g), color=c, lw=2.2, label=f"{h}%")
axes[1].set_xlabel("Soil wetness (%)"); axes[1].set_title("Risk vs soil wetness (28 C)")
axes[1].legend(title="Humidity", frameon=False, loc="upper left", bbox_to_anchor=(1.01, 1))
fig.suptitle("How the trained model turns node readings into a risk score", y=1.02)
lo = risk(pd.DataFrame({"t2m": [15.0], "rh2m": [85.0], "ps": [90.0], "gwettop": [0.6], "dryness": [15 / 85]}))[0]
hi = risk(pd.DataFrame({"t2m": [35.0], "rh2m": [20.0], "ps": [90.0], "gwettop": [0.15], "dryness": [35 / 20]}))[0]
save(fig, "5_node_reading_to_risk.png",
     f"Cool & humid with wet soil (15 C, 85%, soil 60%) -> risk {lo:.2f}; hot & dry with dry soil "
     f"(35 C, 20%, soil 15%) -> risk {hi:.2f}. Risk rises as humidity and soil wetness fall, as fire science expects.")

# ---------- 6. how good is the model (cells it never saw) ----------
yt, pt = test.label, risk(test)
auc, ap = roc_auc_score(yt, pt), average_precision_score(yt, pt)
fpr, tpr, _ = roc_curve(yt, pt)
prec, rec, _ = precision_recall_curve(yt, pt)
fig, axes = plt.subplots(1, 2, figsize=(11, 4.4))
axes[0].plot(fpr, tpr, color=FIRE, lw=2.4, label=f"model AUC {auc:.2f}")
axes[0].plot([0, 1], [0, 1], "--", color="#999999", label="random guess 0.50")
axes[0].set_xlabel("False alarm rate"); axes[0].set_ylabel("Fires caught")
axes[0].set_title("ROC on unseen grid cells"); axes[0].legend(frameon=False, loc="lower right")
axes[1].plot(rec, prec, color=FIRE, lw=2.4, label=f"model AP {ap:.2f}")
axes[1].axhline(yt.mean(), ls="--", color="#999999", label=f"random guess {yt.mean():.2f}")
axes[1].set_xlabel("Fires caught (recall)"); axes[1].set_ylabel("Alarms that were real (precision)")
axes[1].set_title("Precision-recall on unseen grid cells"); axes[1].legend(frameon=False)
save(fig, "6_model_performance.png",
     f"Tested on {len(test):,} days from grid cells the model never saw: ROC-AUC {auc:.2f} "
     f"(0.5 = guessing), AUC-PR {ap:.2f} vs {yt.mean():.2f} for guessing ({ap / yt.mean():.1f}x better).")

# ---------- summary ----------
head = (f"PROMETHEUS - KEY FINDINGS ({span}, {len(years)} fire seasons)\n"
        f"Training rows: {len(df):,} ({int(df.label.sum()):,} fire cell-days, {int((df.label == 0).sum()):,} no-fire)\n\n")
(OUT / "findings.txt").write_text(head + "\n".join(notes), encoding="utf-8")
print("\n" + head + "\n".join(notes))