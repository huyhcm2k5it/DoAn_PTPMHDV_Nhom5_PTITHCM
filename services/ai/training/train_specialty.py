"""Fit only on train. Select the abstention margin on validation."""

import argparse
import json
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


def predict(model, encode, texts, version):
    if version != model["encoder"] or model["labels"] != sorted(NAMES):
        raise ValueError("Incompatible encoder or department list")
    scores = vectors(encode, texts) @ np.asarray(model["weights"]).T + model["bias"]
    order = np.sort(scores, axis=1)
    return [
        model["labels"][idx] if gap > model["margin"] else "?"
        for idx, gap in zip(
            scores.argmax(axis=1), order[:, -1] - order[:, -2], strict=True
        )
    ]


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

    def score(margin):
        pred = predict({**model, "margin": margin}, lambda _: features, x, version)
        return f1_score(y, pred, labels=sorted(NAMES), average="macro", zero_division=0)

    model["margin"] = max([0.05, 0.1, 0.2, 0.3, 0.5, 0.75], key=score)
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
