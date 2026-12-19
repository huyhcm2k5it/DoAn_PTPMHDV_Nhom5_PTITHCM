"""Section 5.3.4 experiment on already eligible slots only. Never used by Web."""

from fractions import Fraction

from app.nlu.slots import local_time
from app.reco.filters import Candidate


def score(candidate: Candidate) -> Fraction:
    local = local_time(candidate.start_at)
    seconds = (local.hour - 17) * 3600 + local.minute * 60 + local.second
    time = Fraction(max(0, min(5400, 5400 - seconds)), 5400)
    price = Fraction(max(0, min(100000, 300000 - candidate.price)), 100000)
    return (time + price) / 2


def balanced(matches):
    return sorted(matches, key=lambda x: (-score(x), x.start_at, x.price, x.slot_id))[
        :3
    ]
