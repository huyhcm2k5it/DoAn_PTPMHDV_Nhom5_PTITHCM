from datetime import timedelta
from fractions import Fraction
from uuid import UUID

from app.reco.filters import Candidate
from training.balanced import balanced, score
from training.eval_conversations import BASE, START


def test_fixed_scales_and_stability():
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
        for i, m, p in [
            (2, 15, 300000),
            (3, 30, 280000),
            (4, 60, 250000),
            (5, 180, 300000),
        ]
    ]
    assert list(map(score, rows)) == [
        Fraction(5, 12),
        Fraction(13, 30),
        Fraction(5, 12),
        0,
    ]
    for options in (rows[:3], rows, list(reversed(rows))):
        assert [x.slot_id.int for x in balanced(options)] == [3, 2, 4]
