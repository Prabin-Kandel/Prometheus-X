"""Prediction module: node values in, risk index (0-1) out.
Inputs: temp in C, humidity in %, pressure in hPa, soil moisture in %."""
import joblib
import numpy as np
import pandas as pd
from xgboost import XGBClassifier

FEATURES = ["t2m", "rh2m", "ps", "gwettop", "dryness"]   # must match train_stage1.py

_model = XGBClassifier()
_model.load_model("model.json")
_cal = joblib.load("calibrator.joblib")


def predict_risk(temp, hum, pres_hpa, soil_pct):
    row = pd.DataFrame([{
        "t2m": temp,
        "rh2m": hum,
        "ps": pres_hpa / 10,            # hPa -> kPa (POWER unit)
        "gwettop": soil_pct / 100,      # % -> 0-1
        "dryness": temp / max(hum, 1.0),
    }])
    p = _model.predict_proba(row[FEATURES])[:, 1]
    return float(np.clip(_cal.predict(p), 0, 1)[0])


if __name__ == "__main__":
    # FAKE TEST INPUTS (hand-made, not real measurements)
    tests = [
        ("cool and humid",   15, 85, 900, 60),
        ("mild",             24, 55, 900, 35),
        ("warm and dry",     34, 25, 900, 15),
        ("hot and very dry", 38, 15, 900, 8),
    ]
    for name, t, h, p, s in tests:
        print(f"{name:18s} temp {t} hum {h} pres {p} soil {s} -> risk {predict_risk(t, h, p, s):.2f}")