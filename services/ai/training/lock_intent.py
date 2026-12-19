"""Freeze a team selection using separate end-to-end development measurements."""

import argparse
import json
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, StrictBool

from .prepare import digest, output_dir
from .split import development_data

MODELS = ("M1", "M2", "M3")


class Measurement(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    safety_passed: StrictBool
    api_p95_ms: float = Field(gt=0)
    peak_ram_bytes: int = Field(gt=0)


def choose(tuning: dict, measurements: dict) -> str:
    if set(measurements) != set(MODELS) or not set(MODELS).issubset(tuning):
        raise ValueError(
            "Need all three trained candidates and their development measurements"
        )
    eligible = []
    for name in MODELS:
        row = Measurement.model_validate(measurements[name])
        if (
            row.safety_passed
            and row.api_p95_ms <= 2000
            and row.peak_ram_bytes < 1_000_000_000
        ):
            score = tuning[name]["with_clarification"]["macro_f1"]
            eligible.append((-score, row.api_p95_ms, row.peak_ram_bytes, name))
    if not eligible:
        raise ValueError("No model meets the safety, API latency and memory criteria")
    return min(eligible)[-1]


def lock(folder: Path, evidence: dict) -> str:
    dest = folder / "tuned"
    report_path = dest / "validation.json"
    report = json.loads(report_path.read_text(encoding="utf-8"))
    if report["mode"] != "team" or not report.get("encoder_version"):
        raise ValueError("A team run with the shared encoder is required")
    development_data(folder, demo=False)
    if report["split_sha256"] != digest(folder / "split.json"):
        raise ValueError("Split changed since training")
    if digest(report_path) != evidence["validation_sha256"]:
        raise ValueError("Measurements must match this validation report")
    for name in MODELS:
        path = dest / f"{name}.joblib"
        if digest(path) != report["artifacts"][path.name]:
            raise ValueError(f"Changed model file for {name}")
    selected = choose(report["tuning"], evidence["models"])
    record = {
        "selected": selected,
        "validation_sha256": evidence["validation_sha256"],
        "models": evidence["models"],
        "split_sha256": report["split_sha256"],
    }
    with (dest / "selection.lock.json").open("x", encoding="utf-8") as stream:
        json.dump(record, stream, indent=2, allow_nan=False)
    return selected


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("measurements", type=Path)
    args = parser.parse_args()
    try:
        print(
            lock(
                output_dir(False),
                json.loads(args.measurements.read_text(encoding="utf-8")),
            )
        )
    except (ValueError, KeyError, OSError, TypeError) as exc:
        parser.error(str(exc))
