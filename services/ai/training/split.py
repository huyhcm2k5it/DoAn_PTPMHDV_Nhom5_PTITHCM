"""Deterministic, stratified holdouts with indivisible utterance families."""

import argparse
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from .prepare import (
    LABELS,
    digest,
    ensure_unlocked,
    output_dir,
    prepare,
    read_rows,
    write_csv,
)

PARTS = ("train", "validation", "test")
SEED = 42


def assign(groups: Counter, rng: random.Random) -> dict[str, str]:
    """Find disjoint validation and test subsets of 18, leaving 84 for fitting."""
    keys = sorted(groups)
    rng.shuffle(keys)
    # Each state stores one way to reach (validation size, test size).
    # Iterate over a snapshot so a family is never assigned to both sets.
    choices = {(0, 0): {}}
    for key in keys:
        size = groups[key]
        for (val, test), assigned in list(choices.items()):
            for pair, part in (
                ((val + size, test), "validation"),
                ((val, test + size), "test"),
            ):
                if max(pair) <= 18 and pair not in choices:
                    choices[pair] = {**assigned, key: part}
        if (18, 18) in choices:
            holdouts = choices[18, 18]
            return {key: holdouts.get(key, "train") for key in keys}
    raise ValueError(
        "Cannot allocate 18 validation and 18 test samples without splitting a family"
    )


def partition(rows: list[dict], seed: int) -> dict[str, list[dict]]:
    groups = defaultdict(Counter)
    owners = {}
    for row in rows:
        label, group = row["intent"], row["group_id"]
        if owners.setdefault(group, label) != label:
            raise ValueError(f"Family {group} has mixed labels")
        groups[label][group] += 1

    rng = random.Random(seed)
    by_group = {}
    for label in LABELS:
        if groups[label].total() != 120:
            raise ValueError(f"Expected 120 samples for {label}")
        by_group.update(assign(groups[label], rng))
    parts = {name: [] for name in PARTS}
    for row in sorted(rows, key=lambda r: r["id"]):
        parts[by_group[row["group_id"]]].append(row)
    return parts


def create_split(folder: Path, *, demo: bool, seed: int = SEED) -> dict:
    ensure_unlocked(folder)
    data = folder / "intents.csv"
    rows = prepare([data], demo=demo)
    parts = partition(rows, seed)
    manifest = {
        "mode": "demo" if demo else "team",
        "seed": seed,
        "dataset_sha256": digest(data),
        "parts": {},
    }
    for name, items in parts.items():
        path = folder / f"{name}.csv"
        write_csv(path, items)
        manifest["parts"][name] = {
            "sha256": digest(path),
            "ids": [row["id"] for row in items],
            "counts": dict(Counter(row["intent"] for row in items)),
        }
    (folder / "split.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    return manifest


def development_data(folder: Path, *, demo: bool) -> tuple[list, list, dict]:
    """Only the two development partitions are inputs to model selection."""
    manifest = json.loads((folder / "split.json").read_text(encoding="utf-8"))
    if manifest["mode"] != ("demo" if demo else "team"):
        raise ValueError("Split provenance does not match the selected mode")
    if digest(folder / "intents.csv") != manifest["dataset_sha256"]:
        raise ValueError("Dataset changed; rebuild split before training")
    rows = {}
    for name in ("train", "validation"):
        path = folder / f"{name}.csv"
        if digest(path) != manifest["parts"][name]["sha256"]:
            raise ValueError(f"{name} changed after splitting")
        rows[name] = read_rows(path)
    return rows["train"], rows["validation"], manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", action="store_true")
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()
    try:
        result = create_split(output_dir(args.demo), demo=args.demo, seed=args.seed)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    print(result["mode"], {k: len(v["ids"]) for k, v in result["parts"].items()})


if __name__ == "__main__":
    main()
