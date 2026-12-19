"""Group-disjoint 70/10/20 split. Demo supplement has no team attribution."""

import csv
import random
from collections import defaultdict
from pathlib import Path

from app.nlu.departments import NAMES, canonical, fold

DEMO = [
    Path("data") / name
    for name in (
        "drafts/specialties.csv",
        "drafts/quan/specialties.csv",
        "demo/specialties.csv",
    )
]


def prepare(paths):
    groups = defaultdict(list)
    seen = {}
    sources = {}
    for path in paths:
        with path.open(encoding="utf-8-sig", newline="") as file:
            for row in csv.DictReader(file):
                group, code, text = (
                    row[k].strip() for k in ("group_id", "department_code", "text")
                )
                if sources.setdefault(group, path) != path:
                    raise ValueError("Group spans multiple input files")
                key = fold(text)
                if (
                    not group
                    or not key
                    or code not in NAMES
                    or seen.setdefault(key, group) != group
                ):
                    raise ValueError("Invalid or overlapping specialty group")
                groups[group].append((text, code, group))
    result = {"train": [], "validation": [], "test": []}
    for rows in groups.values():
        if (
            len(rows) != 4
            or len({canonical(r[0]) for r in rows}) != 4
            or len({r[1] for r in rows}) != 1
        ):
            raise ValueError("Expected four variants with one department")
    for code in NAMES:
        ids = sorted(k for k, v in groups.items() if v[0][1] == code)
        if len(ids) != 10:
            raise ValueError("Expected ten groups per department")
        random.Random("specialty-v1-" + code).shuffle(ids)
        for i, k in enumerate(ids):
            result["train" if i < 7 else "validation" if i == 7 else "test"].extend(
                groups[k]
            )
    return result


if __name__ == "__main__":
    import json

    target = Path("artifacts/demo/specialties.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(prepare(DEMO), ensure_ascii=False, indent=2), encoding="utf8"
    )
