from collections import Counter
from itertools import combinations

import pytest

from training.prepare import DEMO_FILES, LABELS, prepare, write_csv
from training.split import SEED, create_split, development_data, partition


def test_reproducible_disjoint_families():
    rows = prepare(DEMO_FILES, demo=True)
    parts = partition(rows, SEED)
    assert parts == partition(rows[::-1], SEED)
    assert parts != partition(rows, SEED + 1)
    for name, count in (("train", 84), ("validation", 18), ("test", 18)):
        assert Counter(r["intent"] for r in parts[name]) == {k: count for k in LABELS}
    for key in ("id", "group_id"):
        for left, right in combinations(parts.values(), 2):
            assert {r[key] for r in left}.isdisjoint(r[key] for r in right)
    assert sorted(r["id"] for part in parts.values() for r in part) == [
        r["id"] for r in rows
    ]


def test_impossible_split_never_divides_a_family():
    rows = prepare(DEMO_FILES, demo=True)
    for row in rows:
        if row["intent"] == LABELS[0]:
            row["group_id"] = "one"
    with pytest.raises(ValueError, match="without splitting"):
        partition(rows, SEED)


def test_freeze_and_load_only_development_data(tmp_path):
    write_csv(tmp_path / "intents.csv", prepare(DEMO_FILES, demo=True))
    manifest = create_split(tmp_path, demo=True)
    assert create_split(tmp_path, demo=True) == manifest
    # A sealed holdout can be moved away before running any model.
    (tmp_path / "test.csv").rename(tmp_path / "sealed.csv")
    train, val, actual = development_data(tmp_path, demo=True)
    assert actual == manifest
    assert (len(train), len(val)) == (672, 144)
    with pytest.raises(ValueError, match="provenance"):
        development_data(tmp_path, demo=False)
    for name in ("train", "validation", "intents"):
        path = tmp_path / f"{name}.csv"
        data = path.read_bytes()
        path.write_bytes(data + b"tamper")
        with pytest.raises(ValueError, match="changed"):
            development_data(tmp_path, demo=True)
        path.write_bytes(data)
