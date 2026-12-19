"""Load a trusted local intent pipeline once and reuse it across dialogue turns."""

import hashlib
import json
import math
from dataclasses import dataclass
from pathlib import Path

import joblib
import sklearn
from sklearn.pipeline import Pipeline

from app.schemas import Intent

from .features import normalize
from .scoring import classify


@dataclass(frozen=True)
class IntentModel:
    name: str
    pipeline: Pipeline
    threshold: float


@dataclass(frozen=True)
class IntentPrediction:
    intent: Intent | None
    score: float
    ask_again: bool


def predict_intent(text: str, model: IntentModel) -> IntentPrediction:
    """A withheld label must not trigger a state change in the FSM."""
    if not normalize(text):
        return IntentPrediction(None, 0.0, True)
    features = model.pipeline["features"].transform([text])
    labels, margins = classify(model.pipeline["classifier"], features)
    score = float(margins[0])
    if score <= model.threshold:
        return IntentPrediction(None, score, True)
    return IntentPrediction(Intent(labels[0]), score, False)


def _sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_intent(
    folder: Path,
    *,
    candidate: str | None = None,
    demo: bool = False,
    encoder_version: str | None = None,
) -> IntentModel:
    """Only use artifacts built locally. Explicit candidates are for development."""
    dest = folder / "tuned"
    report_path = dest / "validation.json"
    report = json.loads(report_path.read_text(encoding="utf-8"))
    if report["mode"] != ("demo" if demo else "team"):
        raise ValueError("Intent model provenance mismatch")
    if report["split_sha256"] != _sha(folder / "split.json"):
        raise ValueError("The dataset split has changed")
    if report["scikit_learn"] != sklearn.__version__:
        raise ValueError("Rebuild the model with the current scikit-learn version")

    if candidate is None:
        if demo:
            raise ValueError("Demo runs require an explicit development candidate")
        lock = json.loads((dest / "selection.lock.json").read_text(encoding="utf-8"))
        if lock["validation_sha256"] != _sha(report_path):
            raise ValueError("The locked validation report has changed")
        candidate = lock["selected"]

    if candidate not in ("M1", "M2", "M3") or candidate not in report["tuning"]:
        raise ValueError("Unavailable intent candidate")
    if candidate == "M3" and (
        not encoder_version or encoder_version != report["encoder_version"]
    ):
        raise ValueError("Expected the same MiniLM revision as training")
    threshold = float(report["tuning"][candidate]["threshold"])
    if not math.isfinite(threshold) or threshold < 0:
        raise ValueError("Invalid clarification threshold")
    path = dest / f"{candidate}.joblib"
    if _sha(path) != report["artifacts"][path.name]:
        raise ValueError("The intent model file has changed")
    pipeline = joblib.load(path)
    if set(pipeline.classes_) != set(Intent):
        raise ValueError("Unexpected intent label mapping")
    return IntentModel(candidate, pipeline, threshold)
