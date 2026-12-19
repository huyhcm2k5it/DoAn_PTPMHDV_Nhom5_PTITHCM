import sys
from types import ModuleType

import joblib
import numpy as np
import pytest

from app.nlu.features import minilm_features
from training.prepare import LABELS
from training.train_intent import build_model


@pytest.fixture
def encoder(monkeypatch):
    module = ModuleType("app.ml.encoder")
    monkeypatch.setitem(sys.modules, module.__name__, module)
    return module


def test_missing_encoder_only_blocks_m3(monkeypatch):
    monkeypatch.setitem(sys.modules, "app.ml.encoder", None)
    build_model("M2")
    with pytest.raises(ValueError, match="encoder.py"):
        minilm_features(["học phí"])


@pytest.mark.parametrize(
    "vectors",
    [
        np.zeros((2, 384)),
        np.zeros((1, 384)),
        np.ones((2, 383)),
        np.full((2, 384), np.nan),
        np.full((2, 384), np.inf),
        np.ones((2, 384)),
    ],
)
def test_invalid_shared_vectors(encoder, vectors):
    encoder.encode = lambda _: vectors
    with pytest.raises(ValueError):
        minilm_features(["một", "hai"])


def test_m3_preserves_order_and_reuses_encoder_after_reload(encoder, tmp_path):
    # Test double for the interface only. These vectors never enter a benchmark.
    calls = []
    samples = [f"mẫu {i}" for i in range(len(LABELS))]

    def encode(texts):
        calls.append(texts)
        return np.eye(len(samples), 384)[[samples.index(s) for s in texts]]

    encoder.encode = encode
    model = build_model("M3").fit(samples, LABELS)
    path = tmp_path / "M3.joblib"
    joblib.dump(model, path)
    result = joblib.load(path).predict(["  MẪU  3 ", "mẫu 1"])
    assert result.tolist() == [LABELS[3], LABELS[1]]
    assert calls == [samples, ["mẫu 3", "mẫu 1"]]
