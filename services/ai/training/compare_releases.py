"""Compare two complete, paired runs. Inputs contain case IDs, never chat text."""

import argparse
from collections import Counter
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

GROUPS = {
    "normal": 25,
    "typos": 15,
    "ambiguous": 15,
    "interrupt": 20,
    "out_of_scope": 10,
    "source_error": 15,
}
ID = r"^[A-Za-z0-9_.-]{1,80}$"


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Case(Record):
    id: str = Field(pattern=ID)
    group: Literal[
        "normal", "typos", "ambiguous", "interrupt", "out_of_scope", "source_error"
    ]
    completed: bool
    unsafe: bool
    wrong_card: bool
    error: bool

    @model_validator(mode="after")
    def consistent(self):
        if self.completed and (self.unsafe or self.wrong_card or self.error):
            raise ValueError("A failed or unsafe dialogue cannot count as a success")
        return self


class Run(Record):
    version: str = Field(pattern=ID)
    suite_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    independent: bool
    macro_f1: float = Field(ge=0, le=1)
    peak_ram_bytes: int = Field(gt=0)
    api_ms: list[float] = Field(min_length=200, max_length=200)
    cases: list[Case] = Field(min_length=100, max_length=100)

    @model_validator(mode="after")
    def check_suite(self):
        if (
            len({c.id for c in self.cases}) != len(self.cases)
            or Counter(c.group for c in self.cases) != GROUPS
        ):
            raise ValueError("Need distinct case IDs and the agreed six group sizes")
        if min(self.api_ms) <= 0:
            raise ValueError(
                "Expected positive measured durations including failed calls"
            )
        return self


def summary(run: Run):
    done = sum(c.completed for c in run.cases)
    outside = sum(c.completed for c in run.cases if c.group == "out_of_scope")
    p95 = sorted(run.api_ms)[189]
    unsafe = [c.id for c in run.cases if c.unsafe or c.wrong_card]
    return {
        "version": run.version,
        "completed": done,
        "correct_outside": outside,
        "error_count": sum(c.error for c in run.cases),
        "unsafe_ids": sorted(unsafe),
        "macro_f1": run.macro_f1,
        "api_p95_ms": p95,
        "peak_ram_bytes": run.peak_ram_bytes,
        "passes": done >= 80
        and outside == 10
        and not unsafe
        and run.macro_f1 >= 0.85
        and p95 <= 2000
        and run.peak_ram_bytes < 1_000_000_000,
    }


def compare(first: Run, second: Run) -> dict:
    if first.version == second.version:
        raise ValueError("Expected different release IDs")
    if first.suite_sha256 != second.suite_sha256 or {
        c.id: c.group for c in first.cases
    } != {c.id: c.group for c in second.cases}:
        raise ValueError("Run both versions on exactly the same suite")
    a, b = summary(first), summary(second)
    wins_a = {c.id for c in first.cases if c.completed}
    wins_b = {c.id for c in second.cases if c.completed}
    independent = first.independent and second.independent
    return {
        "suite_sha256": first.suite_sha256,
        "independent": independent,
        "baseline": a,
        "candidate": b,
        "only_baseline": sorted(wins_a - wins_b),
        "only_candidate": sorted(wins_b - wins_a),
        "new_safety_errors": sorted(set(b["unsafe_ids"]) - set(a["unsafe_ids"])),
        "eligible_for_review": independent
        and b["passes"]
        and b["completed"] > a["completed"],
    }


def markdown(result: dict) -> str:
    a, b = result["baseline"], result["candidate"]
    title = "Bộ độc lập" if result["independent"] else "Kiểm thử hồi quy"
    lines = [
        f"# {title} · {a['version']} và {b['version']}",
        "",
        f"Mã bộ ca `{result['suite_sha256']}`",
        "",
        "| Chỉ số | Bản gốc | Bản sau |",
        "| --- | ---: | ---: |",
    ]
    for label, key in [
        ("Hoàn thành / 100", "completed"),
        ("Ngoài phạm vi đúng / 10", "correct_outside"),
        ("Lượt lỗi trong 100 hội thoại", "error_count"),
        ("Macro-F1", "macro_f1"),
        ("p95 API (ms)", "api_p95_ms"),
        ("RAM đỉnh (byte)", "peak_ram_bytes"),
    ]:
        lines.append(f"| {label} | {a[key]} | {b[key]} |")
    lines.append(
        f"| Ca mất an toàn hoặc sai thẻ | {len(a['unsafe_ids'])} | {len(b['unsafe_ids'])} |"
    )
    for label, key in [
        ("Chỉ bản gốc đạt", "only_baseline"),
        ("Chỉ bản sau đạt", "only_candidate"),
        ("Lỗi an toàn mới", "new_safety_errors"),
    ]:
        lines.extend(["", f"## {label}", "", ", ".join(result[key]) or "Không có."])
    lines.extend(["", "## Kết luận", ""])
    if not result["independent"]:
        lines.append(
            "Bộ hồi quy chỉ dùng để kiểm tra lỗi đã biết. Chưa đủ bằng chứng để thay phiên bản."
        )
    elif result["eligible_for_review"]:
        lines.append(
            "Bản sau hoàn thành nhiều hội thoại hơn và đạt các ngưỡng. Chuyển nhóm xem xét trước khi phát hành."
        )
    else:
        lines.append(
            "Chưa đề xuất thay phiên bản theo số hội thoại hoàn thành và các ngưỡng nghiệm thu."
        )
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    try:
        runs = [
            Run.model_validate_json(p.read_bytes())
            for p in (args.baseline, args.candidate)
        ]
        result = compare(*runs)
        with args.out.open("x", encoding="utf-8") as out:
            out.write(markdown(result))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
