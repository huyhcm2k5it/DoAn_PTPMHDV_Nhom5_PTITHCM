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
