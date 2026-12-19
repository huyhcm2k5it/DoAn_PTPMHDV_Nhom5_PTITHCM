"""Fit only on train. Select the abstention margin on validation."""

import argparse
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from sklearn.metrics import f1_score
from sklearn.svm import LinearSVC

from app.nlu.departments import NAMES


def vectors(encode, texts):
    x = np.asarray(encode(texts), dtype=float)
    if (
        x.shape != (len(texts), 384)
        or not np.isfinite(x).all()
        or not np.allclose(np.linalg.norm(x, axis=1), 1, atol=1e-4)
    ):
        raise ValueError("Expected normalized 384-dimensional MiniLM embeddings")
    return x


@dataclass(frozen=True)
class Prediction:
    code: str | None
    score: float
    gap: float
    ask_again: bool


def decisions(scores, labels, minimum, margin):
    if (
        not np.isfinite(scores).all()
        or not np.isfinite([minimum, margin]).all()
        or margin < 0
    ):
        raise ValueError("Invalid specialty scores or thresholds")
    ranked = np.sort(scores, axis=1)
    result = []
    for i, row in enumerate(ranked):
        top = float(row[-1])
        gap = top - float(row[-2])
        ask = top < minimum or gap < margin or gap == 0
        result.append(
            Prediction(
                None if ask else labels[int(np.argmax(scores[i]))], top, gap, ask
            )
        )
    return result


def classify(model, encode, texts, version):
    if (
        version != model.get("encoder")
        or model.get("labels") != sorted(NAMES)
        or "minimum" not in model
    ):
        raise ValueError("Incompatible specialty model, retrain with this encoder")
    scores = vectors(encode, texts) @ np.asarray(model["weights"]).T + model["bias"]
    if scores.shape != (len(texts), len(NAMES)):
        raise ValueError("Invalid weights")
    return decisions(scores, model["labels"], model["minimum"], model["margin"])


def predict(model, encode, texts, version):
    return [p.code or "?" for p in classify(model, encode, texts, version)]


def fit(train, validation, encode, version):
    if not version.strip():
        raise ValueError("Missing encoder version")
    x, y, _ = zip(*train, strict=True)
    clf = LinearSVC(random_state=17).fit(vectors(encode, list(x)), y)
    model = {
        "encoder": version,
        "labels": clf.classes_.tolist(),
        "weights": clf.coef_.tolist(),
        "bias": clf.intercept_.tolist(),
    }
    x, y, _ = zip(*validation, strict=True)
    features = vectors(encode, list(x))

    scores = clf.decision_function(features)

    def quality(pair):
        pred = [p.code or "?" for p in decisions(scores, model["labels"], *pair)]
        correct = sum(a == b for a, b in zip(y, pred, strict=True))
        errors = sum(a != b and b != "?" for a, b in zip(y, pred, strict=True))
        return (
            correct,
            -errors,
            f1_score(y, pred, labels=sorted(NAMES), average="macro", zero_division=0),
        )

    pairs = [
        (minimum, gap)
        for minimum in (-1.0, -0.5, -0.25, 0.0, 0.25, 0.5)
        for gap in (0.05, 0.1, 0.2, 0.3, 0.5, 0.75)
    ]
    model["minimum"], model["margin"] = max(pairs, key=quality)
    return model


ROOT = Path("artifacts/demo")


def options():
    parser = argparse.ArgumentParser()
    parser.add_argument("--encoder-version", required=True)
    return parser.parse_args().encoder_version


if __name__ == "__main__":
    version = options()
    from app.ml.encoder import encode

    data = json.loads((ROOT / "specialties.json").read_text(encoding="utf8"))
    model = fit(data["train"], data["validation"], encode, version)
    (ROOT / "specialty-model.json").write_text(
        json.dumps(model, allow_nan=False), encoding="utf8"
    )
