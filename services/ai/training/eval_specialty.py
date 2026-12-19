import json

from sklearn.metrics import classification_report, confusion_matrix

from app.nlu.departments import NAMES, dictionary
from training.train_specialty import ROOT, options, predict


def report(rows, model=None, encode=None, version=None):
    texts, truth, groups = zip(*rows, strict=True)
    labels = sorted(NAMES)

    def measure(pred):
        metrics = classification_report(
            truth, pred, labels=labels, output_dict=True, zero_division=0
        )
        return {
            "macro_f1": metrics["macro avg"]["f1-score"],
            "per_class": {k: metrics[k] for k in labels},
            "labels": [*labels, "?"],
            "confusion_matrix": confusion_matrix(
                truth, pred, labels=[*labels, "?"]
            ).tolist(),
            "ask_rate": pred.count("?") / len(rows),
            "wrong_groups": len(
                {
                    g
                    for g, x, y in zip(groups, truth, pred, strict=True)
                    if x != y and y != "?"
                }
            ),
            "test_groups": len(set(groups)),
            "wrong": sum(x != y and y != "?" for x, y in zip(truth, pred, strict=True)),
        }

    out = {"dictionary": measure([dictionary(t) or "?" for t in texts])}
    if model is not None:
        out["svc"] = measure(predict(model, encode, list(texts), version))
    return out


if __name__ == "__main__":
    version = options()
    from app.ml.encoder import encode

    test = json.loads((ROOT / "specialties.json").read_text(encoding="utf8"))["test"]
    model = json.loads((ROOT / "specialty-model.json").read_text(encoding="utf8"))
    result = report(test, model, encode, version)
    (ROOT / "specialty-metrics.json").write_text(
        json.dumps(result, indent=2), encoding="utf8"
    )
