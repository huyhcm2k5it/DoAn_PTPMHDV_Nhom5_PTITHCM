from collections.abc import Awaitable, Callable
from uuid import UUID

from starlette.concurrency import run_in_threadpool

from app.db.sessions import Decision, Sessions, Snapshot
from app.schemas import Meta, Reply, Turn

Processor = Callable[[Snapshot, UUID, Turn, Meta], Awaitable[Decision]]


async def run_turn(
    db: Sessions, process: Processor, user: UUID, sid: UUID, turn: Turn, meta: Meta
) -> Reply:
    state = await run_in_threadpool(db.read, user, sid, turn)
    if isinstance(state, Reply):
        return state
    decision = await process(state, sid, turn, meta)
    return await run_in_threadpool(db.save, user, sid, turn, decision)
