"""Writes film-model.json: the numbers and the decision map the film's model chapter draws.

    python frontend/dev/film-data.py

The map is the deployed model asked about every mix of attendance (x) and internal marks (y), with the
other six signals held at the values in HELD. The dots are the training students closest to those values,
coloured by their true outcome, so some of them sit on the wrong side of a line.
"""

import json
from pathlib import Path
import sys

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT), str(ROOT / "src")]
from explainability import load_default_bundle  # noqa: E402
from model_features import build_feature_frame  # noqa: E402

CLASSES = ["Low", "Average", "Good", "Excellent"]
HELD = {"previous_marks": 64, "study_hours": 3.0, "assignment_score": 66, "backlogs": 0,
        "weak_subject": "mathematics", "learning_style": "practice"}
X, Y = (40, 100), (15, 100)
COLS, ROWS = 97, 55

bundle = load_default_bundle()
model = bundle["model"]
data = pd.read_csv(ROOT / "dataset" / "student_data.csv")
columns = [c for c in data.columns if c != "performance"]
xs, ys = np.meshgrid(np.linspace(*X, COLS), np.linspace(*Y, ROWS))
grid = pd.DataFrame({"attendance": xs.ravel(), "internal_score": ys.ravel(), **HELD})[columns]


proba = model.predict_proba(build_feature_frame(grid.to_dict("records")))
names = [str(c) for c in bundle["performance_encoder"].inverse_transform(model.classes_)]
proba = proba[:, [names.index(c) for c in CLASSES]]

inside = data[data.attendance.between(*X) & data.internal_score.between(*Y) & (data.backlogs <= 1)]
distance = sum(((inside[c] - HELD[c]) / data[c].std()) ** 2 * w for c, w in
               (("previous_marks", 1.0), ("study_hours", 0.6), ("assignment_score", 0.4)))
near = inside.loc[distance.nsmallest(420).index]

metrics = json.loads((ROOT / "ml" / "model_metrics.json").read_text())
json.dump({
    "x": X, "y": Y, "cols": COLS, "rows": ROWS,
    "p": [[round(float(v), 3) for v in row] for row in proba],
    "dots": [[int(a), int(i), CLASSES.index(c)] for a, i, c in
             zip(near.attendance, near.internal_score, near.performance)],
    "models": sorted(([name, round(r["cv_accuracy"] * (100 if r["cv_accuracy"] <= 1 else 1) + 1e-6, 1)]
                      for name, r in metrics["results"].items()), key=lambda m: -m[1]),
}, (ROOT / "frontend" / "dev" / "film-model.json").open("w"), separators=(",", ":"))
