import asyncio
from collections import Counter

from training.conversation_cases import cases
from training.eval_conversations import evaluate
from training.rules import predict_rule


def test_synthetic_replay_counts_failures():
    assert Counter(g for g, _, _ in cases()) == {
        "normal": 25,
        "typo": 15,
        "ambiguous": 15,
        "interrupt": 20,
        "outside": 10,
        "failure": 15,
    }
    result = asyncio.run(evaluate(predict_rule))
    assert result["by_group"]["outside"] == 10
    assert result["completed"] + sum(t["first_error"] for t in result["turns"]) == 100
    assert 0 <= result["top_1"] <= result["hit_at_3"] <= 1
    assert 0 <= result["jga"] <= 1 and 0 <= result["slot_f1"] <= 1
