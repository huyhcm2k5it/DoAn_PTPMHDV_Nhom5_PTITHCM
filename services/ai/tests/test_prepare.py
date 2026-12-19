import csv
import unicodedata
from collections import Counter

import pytest

from training.prepare import (
    DEMO_FILES,
    LABELS,
    normalize,
    prepare,
    read_rows,
    write_csv,
)


def test_drafts_are_separate_from_team_data():
    rows = prepare(DEMO_FILES, demo=True)
    assert Counter(r["intent"] for r in rows) == {label: 120 for label in LABELS}
    assert Counter(r["source"] for r in rows) == {
        "ai_draft_huy": 320,
        "ai_synthetic": 640,
    }
    assert prepare(list(reversed(DEMO_FILES)), demo=True) == rows
    with pytest.raises(ValueError, match="synthetic"):
        prepare(DEMO_FILES, demo=False)


def test_huy_handoff_sizes():
    root = DEMO_FILES[0].parent
    rows = read_rows(DEMO_FILES[0])
    assert Counter(r["intent"] for r in rows) == {label: 40 for label in LABELS}
    for name, size in (("specialties", 52), ("faq", 16), ("dialogues", 34)):
        with (root / f"{name}.csv").open(encoding="utf-8", newline="") as f:
            items = list(csv.DictReader(f))
        assert len(items) == size and all(
            None not in r and all(r.values()) for r in items
        )
        if name == "faq":
            assert len({r[k] for r in items for k in ("query_1", "query_2")}) == 32
            assert all(r["status"] == "needs_review" for r in items)


def test_normalize_preserves_vietnamese_and_constraints():
    text = unicodedata.normalize("NFD", "  KHÔNG   quá 300k\t >= 17:00 ")
    assert normalize(text) == "không quá 300k >= 17:00"


@pytest.mark.parametrize(
    "change, error",
    [
        ({"id": "a"}, "duplicate id"),
        ({"text": "  KHÁM MẮT? "}, "duplicate text"),
        ({"text": "kham mat", "group_id": "different"}, "accent family"),
        ({"intent": "SEARCH_SLOT"}, "unknown intent"),
        ({"intent": "ASK_PRICE"}, "conflicting labels"),
        ({"text": "  "}, "missing"),
        ({"text": "???"}, "invalid utterance"),
    ],
)
def test_invalid_contributions_fail_before_merge(tmp_path, change, error):
    row = {
        "id": "a",
        "text": "Khám mắt",
        "intent": "ASK_SERVICE",
        "group_id": "G1",
        "source": "sample",
    }
    other = {**row, "id": "b", "text": "Có khoa mắt không?", **change}
    files = [tmp_path / "a.csv", tmp_path / "b.csv"]
    write_csv(files[0], [row])
    write_csv(files[1], [other])
    with pytest.raises(ValueError, match=error):
        prepare(files, demo=False)
