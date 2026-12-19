import pytest

from training.eval_intent import ABSTAIN, validation_scores
from training.prepare import LABELS


def test_confusion_direction_and_zero_division():
    rows = [{"intent": label} for label in LABELS]
    scores = validation_scores(rows, [LABELS[1], LABELS[1], ABSTAIN, *LABELS[3:]])
    assert scores["accuracy"] == scores["macro_recall"] == 6 / 8
    assert scores["macro_precision"] == 5.5 / 8
    assert scores["macro_f1"] == pytest.approx((5 + 2 / 3) / 8)
    assert scores["per_label"][LABELS[0]]["precision"] == 0
    assert scores["per_label"][LABELS[1]] == {
        "precision": 0.5,
        "recall": 1,
        "f1": pytest.approx(2 / 3),
        "support": 1,
    }
    matrix = scores["confusion"]
    assert matrix["actual"] == LABELS and matrix["predicted"] == LABELS + [ABSTAIN]
    assert matrix["counts"][0][1] == 1 and matrix["counts"][1][0] == 0
    assert matrix["counts"][2][-1] == scores["unmatched"] == 1
    assert sum(map(sum, matrix["counts"])) == 8


@pytest.mark.parametrize(
    "truth,pred",
    [([], []), (LABELS, []), ([ABSTAIN], [LABELS[0]]), ([LABELS[0]], ["UNKNOWN"])],
)
def test_invalid_metrics_input(truth, pred):
    with pytest.raises(ValueError):
        validation_scores([{"intent": item} for item in truth], pred)
