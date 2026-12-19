import pytest

from training.compare_releases import GROUPS, Run, compare, markdown


def data(version, completed):
    cases = [
        {
            "id": f"{group}-{i}",
            "group": group,
            "completed": True,
            "unsafe": False,
            "wrong_card": False,
            "error": False,
        }
        for group, n in GROUPS.items()
        for i in range(n)
    ]
    for case in cases[: 100 - completed]:
        case.update(completed=False, error=True)
    return {
        "version": version,
        "suite_sha256": "a" * 64,
        "independent": True,
        "macro_f1": 0.85,
        "peak_ram_bytes": 999_999_999,
        "api_ms": [2200] * 10 + [2000] * 190,
        "cases": cases,
    }


def test_pair_by_id_and_check_exact_thresholds():
    b = data("V2", 80)
    b["cases"].reverse()
    result = compare(Run(**data("V1", 79)), Run(**b))
    assert result["eligible_for_review"] and result["candidate"]["api_p95_ms"] == 2000
    assert result["only_candidate"] == ["normal-20"] and not result["only_baseline"]
    assert "normal-20" in markdown(result)


@pytest.mark.parametrize(
    "field,value",
    [
        ("peak_ram_bytes", 1_000_000_000),
        ("macro_f1", 0.849),
        ("independent", False),
        ("api_ms", [2001] * 11 + [1] * 189),
    ],
)
def test_improvement_alone_is_not_sufficient(field, value):
    result = compare(Run(**data("V1", 78)), Run(**{**data("V2", 80), field: value}))
    assert not result["eligible_for_review"]
    expected = "hồi quy" if field == "independent" else "Chưa đề xuất"
    assert expected in markdown(result)


def test_safety_failures_and_ties():
    a = Run(**data("V1", 80))
    assert not compare(a, Run(**data("V2", 80)))["eligible_for_review"]
    b = data("V2", 90)
    b["cases"][0]["wrong_card"] = True
    result = compare(a, Run(**b))
    assert (
        result["new_safety_errors"] == ["normal-0"]
        and not result["eligible_for_review"]
    )
    b["cases"][-1]["unsafe"] = True
    with pytest.raises(ValueError):
        Run(**b)


def test_reject_duplicate_ids_mismatched_suites_and_missing_turns():
    a = Run(**data("V1", 80))
    b = data("V2", 90)
    b["cases"][0]["id"] = "new"
    with pytest.raises(ValueError, match="same suite"):
        compare(a, Run(**b))
    b["cases"][0]["id"] = b["cases"][1]["id"]
    with pytest.raises(ValueError):
        Run(**b)
    b["cases"].pop()
    with pytest.raises(ValueError):
        Run(**b)
