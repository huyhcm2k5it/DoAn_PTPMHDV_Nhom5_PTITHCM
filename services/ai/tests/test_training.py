import json

import joblib
import pytest
from sklearn.naive_bayes import MultinomialNB
from sklearn.svm import LinearSVC

from training.eval_intent import ABSTAIN, validation_scores
from training.prepare import DEMO_FILES, LABELS, prepare, write_csv
from training.split import create_split
from training.train_intent import build_model, train


def test_m0_abstentions_are_counted_as_errors():
    rows = [{"intent": label} for label in LABELS]
    scores = validation_scores(rows, [ABSTAIN] + LABELS[1:])
    assert scores["unmatched"] == 1
    assert scores["accuracy"] == scores["macro_f1"] == 7 / 8


def test_m1_features_fit_on_train_only():
    model = build_model("M1").fit(["khám mắt", "hỏi giá"], ["ASK_SERVICE", "ASK_PRICE"])
    assert isinstance(model["classifier"], MultinomialNB)
    model.predict(["giá dịchvụmới"])
    vocab = model["features"].vocabulary_
    assert "khám mắt" in vocab
    assert "dịchvụmới" not in vocab


def test_m2_combines_word_and_character_features_without_learning_from_queries():
    model = build_model("M2").fit(["khám mắt", "hỏi giá"], ["ASK_SERVICE", "ASK_PRICE"])
    assert isinstance(model["classifier"], LinearSVC)
    word, char = model["features"].transformer_list
    assert word[1].transform(["khámm"]).nnz == 0
    assert char[1].transform(["khámm"]).nnz > 0
    model.predict(["xyzxyz"])
    assert "xyz" not in char[1].vocabulary_
    assert "xyzxyz" not in word[1].vocabulary_
    assert model.predict(["KHÁM MẮT"])[0] == model.predict(["khám mắt"])[0]


def test_unknown_model_is_not_silently_replaced():
    with pytest.raises(ValueError, match="Unknown"):
        build_model("UNKNOWN")


def test_training_runs_without_test_and_local_model_reloads(tmp_path):
    rows = prepare(DEMO_FILES, demo=True)
    write_csv(tmp_path / "intents.csv", rows)
    split = create_split(tmp_path, demo=True)
    (tmp_path / "test.csv").rename(tmp_path / "sealed.csv")
    report = train(tmp_path, demo=True)
    assert report["mode"] == "demo"
    assert report["train_size"] == 672 and report["validation_size"] == 144
    assert set(report["validation"]) == {"M0", "M1", "M2"}
    assert [row["id"] for row in report["predictions"]] == split["parts"]["validation"][
        "ids"
    ]
    assert report == json.loads(
        (tmp_path / "validation.json").read_text(encoding="utf-8")
    )
    texts = {row["id"]: row["text"] for row in rows}
    for name in ("M1", "M2"):
        model = joblib.load(tmp_path / f"{name}.joblib")
        assert set(model.classes_) == set(LABELS)
        assert model.predict(
            [texts[r["id"]] for r in report["predictions"]]
        ).tolist() == [r[name] for r in report["predictions"]]
    assert train(tmp_path, demo=True)["validation"] == report["validation"]
