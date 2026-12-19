"""Step 3: Stage 1 model. Output is a fire-RISK INDEX (0-1), NOT a prediction that a fire will happen."""
from pathlib import Path
import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.calibration import calibration_curve
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import (ConfusionMatrixDisplay, average_precision_score,
                             precision_recall_curve, roc_auc_score)
from sklearn.model_selection import GroupKFold, GroupShuffleSplit, StratifiedKFold
from xgboost import XGBClassifier

FEATURES = ["t2m", "rh2m", "ps", "gwettop", "dryness"]   # no lat/lon/month
Path("results").mkdir(exist_ok=True)

df = pd.read_csv("dataset.csv")
# held-out test: whole grid cells never seen in training (used later by sim_node.py)
tr_idx, te_idx = next(GroupShuffleSplit(test_size=0.15, random_state=42).split(df, groups=df.grid_cell))
train, test = df.iloc[tr_idx].reset_index(drop=True), df.iloc[te_idx].reset_index(drop=True)
test.to_csv("test.csv", index=False)
X, y, groups = train[FEATURES], train.label, train.grid_cell
print(f"train {len(train)}  test {len(test)}  positive rate (baseline AUC-PR) {y.mean():.3f}")


def make_model(y_fit):
    spw = (y_fit == 0).sum() / (y_fit == 1).sum()          # class imbalance
    # order = FEATURES: t2m up, rh2m down, ps free, gwettop down, dryness up
    return XGBClassifier(n_estimators=300, max_depth=4, learning_rate=0.05, subsample=0.8,
                         colsample_bytree=0.8, scale_pos_weight=spw, eval_metric="logloss",
                         monotone_constraints="(1,-1,0,-1,1)",
                         random_state=42, n_jobs=-1)


def cv(splitter, name, grp=None):
    oof, aucs, aps = np.zeros(len(y)), [], []
    for tr, va in splitter.split(X, y, grp):
        m = make_model(y.iloc[tr]).fit(X.iloc[tr], y.iloc[tr])
        p = m.predict_proba(X.iloc[va])[:, 1]
        oof[va] = p
        aucs.append(roc_auc_score(y.iloc[va], p))
        aps.append(average_precision_score(y.iloc[va], p))
    print(f"{name}: ROC-AUC {np.mean(aucs):.3f} ± {np.std(aucs):.3f} | "
          f"AUC-PR {np.mean(aps):.3f} ± {np.std(aps):.3f} (baseline {y.mean():.3f})")
    return oof, (np.mean(aucs), np.std(aucs), np.mean(aps), np.std(aps))


_, strat = cv(StratifiedKFold(5, shuffle=True, random_state=42), "Stratified 5-fold")
oof_g, grouped = cv(GroupKFold(5), "Grouped 5-fold (by grid cell)", groups)

# calibration: isotonic fitted on grouped out-of-fold scores, output clipped to 0-1
cal = IsotonicRegression(out_of_bounds="clip", y_min=0, y_max=1).fit(oof_g, y)
cal_oof = cal.predict(oof_g)
prec, rec, thr = precision_recall_curve(y, cal_oof)
f1 = 2 * prec[:-1] * rec[:-1] / (prec[:-1] + rec[:-1] + 1e-9)
threshold = float(thr[f1.argmax()])                          # threshold maximising F1

final = make_model(y).fit(X, y)
final.save_model("model.json")
joblib.dump(cal, "calibrator.joblib")

# ---- held-out test
risk = np.clip(cal.predict(final.predict_proba(test[FEATURES])[:, 1]), 0, 1)
yt = test.label
print(f"Held-out cells: ROC-AUC {roc_auc_score(yt, risk):.3f} | "
      f"AUC-PR {average_precision_score(yt, risk):.3f} (baseline {yt.mean():.3f})")
print(f"Confusion-matrix threshold: {threshold:.2f}")

ConfusionMatrixDisplay.from_predictions(yt, risk > threshold, display_labels=["no fire", "fire"])
plt.title(f"Held-out test, risk > {threshold:.2f}")
plt.savefig("results/confusion_matrix.png", dpi=200, bbox_inches="tight"); plt.close()

imp = pd.Series(final.get_booster().get_score(importance_type="gain")).sort_values()
imp.plot.barh(title="Feature importance (gain)")
plt.savefig("results/feature_importance.png", dpi=200, bbox_inches="tight"); plt.close()

frac, mean_pred = calibration_curve(yt, risk, n_bins=10, strategy="quantile")
plt.plot([0, 1], [0, 1], "--", label="perfect"); plt.plot(mean_pred, frac, "o-", label="model")
plt.xlabel("Risk index"); plt.ylabel("Observed fire fraction"); plt.title("Calibration (held-out)")
plt.legend(); plt.savefig("results/calibration.png", dpi=200, bbox_inches="tight"); plt.close()

print("\n=== 3 NUMBERS FOR YOUR SLIDE ===")
print(f"1. ROC-AUC (stratified 5-fold): {strat[0]:.3f} ± {strat[1]:.3f}")
print(f"2. AUC-PR (stratified 5-fold):  {strat[2]:.3f} ± {strat[3]:.3f}  vs baseline {y.mean():.3f}")
print(f"3. Grouped split ROC-AUC / AUC-PR: {grouped[0]:.3f} ± {grouped[1]:.3f} / {grouped[2]:.3f} ± {grouped[3]:.3f}")