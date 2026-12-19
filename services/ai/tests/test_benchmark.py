import json

import pytest

from training.benchmark import benchmark, peak_rss_mib, run_once
from training.eval_intent import ABSTAIN, validation_scores
from training.prepare import LABELS, digest
from training.report import render_report


def test_m0_profile_and_portable_report():
    sentences = ["tìm lịch", "???"]
    predicted = ["FIND_SLOT", ABSTAIN]
    timings = run_once("M0", None, [], [], sentences, predicted)
    assert timings["p95_ms"] >= 0 and peak_rss_mib() > 0
    assert "fit_ms" not in timings
    score = validation_scores([{"intent": label} for label in LABELS[:2]], predicted)
    html = render_report(
        {
            "validation": {"M0": score},
            "mode": "demo",
            "seed": 42,
            "dataset_sha256": "abcd",
            "train_size": 0,
            "validation_size": 2,
        },
        {
            "models": {"M0": {"median": timings, "peak_mib": 100}},
            "cpu": "<cpu>",
            "platform": "test",
            "ram_gib": 16,
        },
    )
    assert "M3 chưa chạy" in html and "1 lượt hỏi lại" in html
    assert "&lt;cpu&gt;" in html and "<cpu>" not in html
    assert all(label in html for label in LABELS)
    assert "tìm lịch" not in html and "50.00%" in html


def test_refuse_stale_or_incompatible_benchmark(tmp_path):
    split = tmp_path / "split.json"
    split.write_text("{}")
    report = {"mode": "demo", "split_sha256": digest(split), "encoder_version": "v1"}
    (tmp_path / "validation.json").write_text(json.dumps(report))
    with pytest.raises(ValueError, match="encoder revision"):
        benchmark(tmp_path, demo=True)
    split.write_text("changed")
    with pytest.raises(ValueError, match="Stale"):
        benchmark(tmp_path, demo=True, encoder_version="v1")
