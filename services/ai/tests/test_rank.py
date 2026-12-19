from datetime import datetime, timedelta
from uuid import UUID

import pytest

from app.reco.filters import Candidate, FilterResult, matches_price, matches_time
from app.reco.rank import rank
from app.schemas import Action, Slots


@pytest.mark.parametrize(
    "priority,cap,expected",
    [
        ("earliest", True, [3, 4]),
        ("cheapest", True, [4, 3]),
        ("earliest", False, [2, 3, 4]),
        ("cheapest", False, [4, 3, 2]),
    ],
)
def test_rank_boundary(priority, cap, expected):
    start = datetime.fromisoformat("2027-05-21T17:00:00+07:00")
    slots = Slots(
        date=start.date(),
        time_after={"operator": ">", "value": "17:00"},
        priority=priority,
        **({"max_price": {"operator": "<", "value": 300000}} if cap else {}),
    )
    rows = []
    for idx, (minutes, fee) in enumerate(
        [(0, 280000), (15, 300000), (30, 280000), (60, 250000)], 1
    ):
        t = start + timedelta(minutes=minutes)
        if matches_time(t, slots) and matches_price(fee, slots):
            rows.append(
                Candidate(
                    UUID(int=idx), t, UUID(int=5), UUID(int=6), "A", UUID(int=fee), fee
                )
            )
    answer = rank(FilterResult(tuple(reversed(rows + rows)), True), slots, "HQH")
    assert [c.slot_id.int for c in answer.cards] == expected
    assert "một phần" in answer.message
    assert rank(FilterResult((), True), slots, "HQH").action == Action.DATA_UNAVAILABLE
    with pytest.raises(ValueError):
        rank(FilterResult((), False), slots, "")


def test_reason_and_time_ambiguity():
    from app.reco.explanation import explain
    from training.eval_conversations import BASE, NOW, START

    rows = [
        Candidate(
            UUID(int=i),
            START + timedelta(minutes=m),
            BASE.department_id,
            UUID(int=9),
            "A",
            BASE.service_id,
            p,
        )
        for i, m, p in [(2, 15, 300000), (3, 30, 280000), (4, 60, 250000)]
    ]
    answer = rank(FilterResult(tuple(rows), False), BASE, "HQH")
    assert "Cả 3 giờ" in answer.message
    message = explain("Vì sao giờ 17:15 đứng đầu?", answer.cards, NOW)
    assert "15 phút" in message and "20.000" in message
    assert explain("Sao giờ 17:15 đứng đầu?", answer.cards[:1] * 2, NOW) is None
    assert explain("Vì sao chọn giờ này?", answer.cards, NOW) is None
