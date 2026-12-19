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


def test_report_examples():
    import pytest

    from app.schemas import Slots
    from training.eval_conversations import BASE, fields, ranking_metrics

    grades = {"B": 2, "C": 1, "D": 1}
    assert ranking_metrics("BCD", grades) == (1, 1)
    hit, score = ranking_metrics("DCB", grades)
    assert hit == 1 and score == pytest.approx(0.84, abs=0.001)
    assert ranking_metrics("C", grades)[0] == 1
    expected = Slots(
        **BASE.model_dump(),
        time_after={"operator": ">", "value": "17:00"},
        priority="earliest",
    )
    actual = Slots(
        **expected.model_dump(), max_price={"operator": "<", "value": 300000}
    )
    a, b = fields(actual), fields(expected)
    assert a != b and 2 * len(a & b) / (len(a) + len(b)) == pytest.approx(8 / 9)
