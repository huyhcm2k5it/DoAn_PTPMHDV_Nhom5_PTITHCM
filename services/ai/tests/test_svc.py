import json

import numpy as np
import pytest

from training.eval_specialty import report
from training.prepare_specialty import DEMO, prepare
from training.train_specialty import fit, predict, vectors


def test_svc_pipeline_with_stub_embeddings():
    data = prepare(DEMO)
    rng = np.random.default_rng(12)

    def encode(texts):
        x = rng.normal(size=(len(texts), 384))
        return x / np.linalg.norm(x, axis=1, keepdims=True)

    model = json.loads(
        json.dumps(fit(data["train"], data["validation"], encode, "stub"))
    )
    result = report(data["test"], model, encode, "stub")
    for metrics in result.values():
        assert np.sum(metrics["confusion_matrix"]) == 32
        assert 0 <= metrics["ask_rate"] <= 1
    with pytest.raises(ValueError):
        predict(model, encode, ["x"], "changed")
    for bad in [np.ones((1, 384)), np.zeros((1, 3)), np.full((1, 384), np.nan)]:
        with pytest.raises(ValueError):
            vectors(lambda _, x=bad: x, ["x"])


def test_both_thresholds_and_group_errors():
    from training.train_specialty import decisions

    scores = np.array([[0.2, 0.0], [0.8, 0.79], [0.8, 0.5], [0.8, 0.8]])
    answers = decisions(scores, ["a", "b"], 0.5, 0.1)
    assert [a.ask_again for a in answers] == [True, True, False, True]
    assert answers[2].code == "a" and answers[2].gap == pytest.approx(0.3)
    data = [("Mắt", "DEMO-DEP-04", "group"), ("khoa mắt", "DEMO-DEP-04", "group")]
    metrics = report(data)["dictionary"]
    assert metrics["wrong"] == 2 and metrics["wrong_groups"] == 1
