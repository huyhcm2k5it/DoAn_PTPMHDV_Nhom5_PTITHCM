import asyncio
from datetime import datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.db.sessions import ChatError
from app.reco.filters import Candidate, FilterResult
from app.reco.handoff import recheck
from app.reco.rank import rank
from app.schemas import Action, Slots


@pytest.mark.parametrize(
    "mode", ["ok", "price", "time", "other", "full", "timeout", "expired"]
)
def test_never_replace_card(mode, monkeypatch):
    now = datetime.fromisoformat("2027-05-20T10:00:00+07:00")
    c = Candidate(
        uuid4(), now + timedelta(hours=2), uuid4(), uuid4(), "Doctor", uuid4(), 280000
    )
    slots = Slots(
        date=now.date(), department_id=c.department_id, service_id=c.service_id
    )
    result = FilterResult((c,), False)
    card = rank(result, slots, "HQH").cards[0]
    if mode == "price":
        card = card.model_copy(update={"price": 270000})
    if mode == "time":
        card = card.model_copy(update={"start_at": now + timedelta(hours=1)})
    if mode == "other":
        card = card.model_copy(update={"slot_id": uuid4()})
    if mode == "expired":
        now = c.start_at
    if mode in {"full", "timeout"}:
        result = FilterResult((), mode == "timeout")
    catalog = AsyncMock()
    catalog.departments.return_value = [type("Dept", (), {"id": c.department_id})()]
    monkeypatch.setattr("app.reco.handoff.search", AsyncMock(return_value=result))
    call = recheck(slots, card, catalog, None, now, "HQH")
    if mode in {"ok", "timeout"}:
        answer = asyncio.run(call)
        assert answer.action == (
            Action.HANDOFF if mode == "ok" else Action.DATA_UNAVAILABLE
        )
        assert answer.cards == ((card,) if mode == "ok" else ())
    else:
        with pytest.raises(ChatError, match="STALE_SUGGESTION"):
            asyncio.run(call)
