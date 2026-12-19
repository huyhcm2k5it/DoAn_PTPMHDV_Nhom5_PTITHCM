"""Evaluate the eight intent classes. Abstentions are errors, never a ninth class."""

import numpy as np
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support

from .prepare import LABELS

# An offline abstention is distinct from the API action NO_MATCH (no slots).
ABSTAIN = "ABSTAIN"
COLUMNS = [*LABELS, ABSTAIN]


def validation_scores(rows, predictions) -> dict:
    expected = [row["intent"] for row in rows]
    if not expected or len(expected) != len(predictions):
        raise ValueError("Expected one prediction per validation row")
    if set(expected).difference(LABELS) or set(predictions).difference(COLUMNS):
        raise ValueError("Unexpected intent in evaluation")
    p, r, f1, support = precision_recall_fscore_support(
        expected, predictions, labels=LABELS, zero_division=0
    )
    matrix = confusion_matrix(expected, predictions, labels=COLUMNS)[:-1]
    correct = int(np.trace(matrix))
    return {
        "correct": correct,
        "unmatched": int(matrix[:, -1].sum()),
        "accuracy": correct / len(expected),
        "macro_precision": float(p.mean()),
        "macro_recall": float(r.mean()),
        "macro_f1": float(f1.mean()),
        "per_label": {
            label: {
                "precision": float(p[i]),
                "recall": float(r[i]),
                "f1": float(f1[i]),
                "support": int(support[i]),
            }
            for i, label in enumerate(LABELS)
        },
        "confusion": {
            "actual": LABELS,
            "predicted": COLUMNS,
            "counts": matrix.tolist(),
        },
    }
