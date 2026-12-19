import csv
from collections import Counter
from pathlib import Path

from app.schemas import Intent


def read(name):
    with (Path("data/drafts") / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def test_cross_review():
    seen = set()
    for name, source in [("huy", "ai_draft_huy"), ("quan/quan", "ai_draft_quan")]:
        rows = read(name + ".csv")
        assert Counter(row["intent"] for row in rows) == {i.value: 40 for i in Intent}
        for row in rows:
            key = row["text"].strip().casefold()
            assert key not in seen and row["source"] == source
            seen.add(key)
    assert len(read("quan/specialties.csv")) == 56
    faq = read("quan/faq.csv")
    assert (
        len(faq) == 16
        and len({r[q] for r in faq for q in ("query_1", "query_2")}) == 32
    )
    assert all(r["status"] == "needs_review" and r["source"] for r in faq)
    cases = read("quan/dialogues.csv")
    assert len(cases) == 33 and all(len(r["expected"].split(" > ")) == 2 for r in cases)
