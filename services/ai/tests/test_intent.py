import json
import sys
from dataclasses import replace
from types import ModuleType

import numpy as np
import pytest

from app.nlu.intent import load_intent, predict_intent
from app.schemas import Intent
from training.lock_intent import MODELS, lock
from training.prepare import DEMO_FILES, LABELS, digest, prepare, read_rows, write_csv
from training.split import create_split
from training.train_intent import train


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    folder = tmp_path_factory.mktemp("demo")
    write_csv(folder / "intents.csv", prepare(DEMO_FILES, demo=True))
    create_split(folder, demo=True)
    (folder / "test.csv").rename(folder / "sealed.csv")
    train(folder, demo=True, tune=True)
    return folder


@pytest.mark.parametrize("name", ["M1", "M2"])
def test_runtime_matches_validation_row_by_row(demo, name):
    model = load_intent(demo, candidate=name, demo=True)
    report = json.loads((demo / "tuned/validation.json").read_text(encoding="utf-8"))
    asked = report["tuning"][name]["asked_ids"]
    rows = read_rows(demo / "validation.csv")
    for row, raw in zip(rows, report["predictions"], strict=True):
        result = predict_intent(row["text"], model)
        assert result.ask_again == (row["id"] in asked)
        assert result.intent == (None if result.ask_again else Intent(raw[name]))
        assert result.score >= 0
    for text in ["    ", "zzzzzqqqq"]:
        result = predict_intent(text, model)
        assert result.ask_again and result.intent is None and result.score == 0
    result = predict_intent("tìm lịch", model)
    assert predict_intent("tìm lịch", replace(model, threshold=result.score)).ask_again


def test_demo_cannot_be_implicitly_served(demo):
    with pytest.raises(ValueError, match="provenance"):
        load_intent(demo)
    with pytest.raises(ValueError, match="explicit"):
        load_intent(demo, demo=True)
    for name in ("M3", "SVC_WORD", "M0"):
        with pytest.raises(ValueError, match="Unavailable"):
            load_intent(demo, candidate=name, demo=True)


def test_lock_and_load_with_test_double_only(monkeypatch, tmp_path):
    # A small vocabulary repeated with distinct indices exercises real file I/O.
    rows = [
        {
            "id": f"{label}-{i}",
            "text": f"{label} {i}",
            "intent": label,
            "group_id": f"{label}-{i // 2}",
            "source": "test_fixture",
        }
        for label in LABELS
        for i in range(120)
    ]
    write_csv(tmp_path / "intents.csv", sorted(rows, key=lambda row: row["id"]))
    create_split(tmp_path, demo=False)
    (tmp_path / "test.csv").rename(tmp_path / "sealed.csv")
    encoder = ModuleType("app.ml.encoder")
    calls = []

    def encode(texts):
        calls.append(len(texts))
        return np.eye(8, 384)[[len(t) % 8 for t in texts]]

    encoder.encode = encode
    monkeypatch.setitem(sys.modules, "app.ml.encoder", encoder)
    train(tmp_path, demo=False, tune=True, encoder_version="fixture")
    assert calls == [672, 156]  # No additional calls for the other C values.
    dest = tmp_path / "tuned"
    report = dest / "validation.json"
    evidence = {
        "validation_sha256": digest(report),
        "models": {
            m: {
                "safety_passed": m == "M3",
                "api_p95_ms": 1000,
                "peak_ram_bytes": 100_000_000,
            }
            for m in MODELS
        },
    }
    assert lock(tmp_path, evidence) == "M3"
    with pytest.raises(FileExistsError):
        lock(tmp_path, evidence)
    with pytest.raises(ValueError, match="locked"):
        create_split(tmp_path, demo=False)
    with pytest.raises(ValueError, match="locked"):
        train(tmp_path, demo=False, tune=True)
    with pytest.raises(ValueError, match="revision"):
        load_intent(tmp_path, encoder_version="other")
    result = predict_intent(
        "xin chào", load_intent(tmp_path, encoder_version="fixture")
    )
    assert calls[-1] == 1 and result.ask_again == (result.intent is None)
    (dest / "M3.joblib").write_bytes(b"changed")
    with pytest.raises(ValueError, match="file has changed"):
        load_intent(tmp_path, encoder_version="fixture")
    report.write_text(report.read_text(encoding="utf-8") + " ", encoding="utf-8")
    with pytest.raises(ValueError, match="report has changed"):
        load_intent(tmp_path, encoder_version="fixture")
