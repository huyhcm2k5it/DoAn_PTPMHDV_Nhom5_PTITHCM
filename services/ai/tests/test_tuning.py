import json
import sys

import numpy as np
import pytest

from training.lock_intent import MODELS, choose, lock
from training.prepare import DEMO_FILES, LABELS, prepare, write_csv
from training.report import clarification_table
from training.split import create_split
from training.train_intent import train
from training.tuning import AMBIGUOUS, MAX_F1_DROP, calibrate


def test_calibration_does_not_sacrifice_all_labelled_questions():
    validation = [{"id": i, "intent": label} for i, label in enumerate(LABELS)]
    labels = np.array(LABELS + [LABELS[0]] * len(AMBIGUOUS))
    margins = np.array([0.1] * len(LABELS) + [0.0, 0.05] + [0.2] * (len(AMBIGUOUS) - 2))
    result = calibrate(validation, labels, margins)
    assert result["threshold"] == 0.05
    assert result["ambiguous_asked"] == 2
    assert result["with_clarification"]["macro_f1"] == 1


@pytest.fixture
def tuned(tmp_path):
    write_csv(tmp_path / "intents.csv", prepare(DEMO_FILES, demo=True))
    create_split(tmp_path, demo=True)
    (tmp_path / "test.csv").rename(tmp_path / "sealed.csv")
    train(tmp_path, demo=True, tune=True)
    return tmp_path


def test_tuning_preserves_holdout_and_prevents_partial_m3_update(tuned, monkeypatch):
    path = tuned / "tuned" / "validation.json"
    report = json.loads(path.read_text(encoding="utf-8"))
    assert "M3" not in report["tuning"]
    assert not (tuned / "validation.json").exists()
    assert "LinearSVC" in clarification_table(report["tuning"])
    for name in ["M1", "M2"]:
        item = report["tuning"][name]
        assert report["validation"][name]["macro_f1"] == max(
            t["macro_f1"] for t in item["trials"]
        )
        assert (
            item["with_clarification"]["macro_f1"]
            >= report["validation"][name]["macro_f1"] - MAX_F1_DROP
        )
        assert len(item["asked_ids"]) == item["unnecessary"] + item["errors_prevented"]
    with pytest.raises(ValueError, match="team run"):
        lock(tuned, {})
    monkeypatch.setitem(sys.modules, "app.ml.encoder", None)
    old = {p: p.read_bytes() for p in path.parent.iterdir()}
    with pytest.raises(ValueError, match="encoder.py"):
        train(tuned, demo=True, tune=True, encoder_version="missing")
    assert all(p.read_bytes() == content for p, content in old.items())


def test_selection_uses_service_limits_before_score_and_tie_breaks():
    tuning = {m: {"with_clarification": {"macro_f1": 0.8}} for m in MODELS}
    tuning["M3"]["with_clarification"]["macro_f1"] = 0.99
    measurements = {
        m: {"safety_passed": True, "api_p95_ms": 2000, "peak_ram_bytes": 900_000_000}
        for m in MODELS
    }
    with pytest.raises(ValueError, match="three"):
        choose(tuning, {})
    assert choose(tuning, measurements) == "M3"
    measurements["M3"]["safety_passed"] = False
    measurements["M2"]["peak_ram_bytes"] -= 1
    assert choose(tuning, measurements) == "M2"
    measurements["M1"]["api_p95_ms"] -= 1
    assert choose(tuning, measurements) == "M1"
    measurements["M1"]["api_p95_ms"] = 2001
    measurements["M2"]["peak_ram_bytes"] = 1_000_000_000
    with pytest.raises(ValueError, match="No model"):
        choose(tuning, measurements)
