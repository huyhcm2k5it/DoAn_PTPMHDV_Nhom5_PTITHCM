"""Lock briefly to snapshot, release during inference, then check again before writing."""

from dataclasses import dataclass, field
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict
from sqlalchemy import Engine, text

from app.schemas import Action, Meta, Reply, Session, SlotCard, Slots, Turn


class ChatError(Exception):
    def __init__(self, status: int, code: str):
        self.status = status
        self.code = code
        super().__init__(code)


class Context(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    phrase: str | None = None
    rejected: UUID | None = None
    doctor: UUID | None = None
    resume: str | None = None
    paused: bool = False


@dataclass(frozen=True)
class Snapshot:
    slots: Slots
    cards: tuple[SlotCard, ...] = ()
    pending_department: UUID | None = None
    pending_suggestion: UUID | None = None
    context: Context = field(default_factory=Context)


@dataclass(frozen=True)
class Decision:
    reply: Reply
    invalidate: bool = False
    pending_department: UUID | None = None
    pending_suggestion: UUID | None = None
    context: Context = field(default_factory=Context)


class Sessions:
    def __init__(self, engine: Engine):
        self.engine = engine

    def create(self, owner: UUID, meta: Meta) -> Session:
        sid = uuid4()
        with self.engine.begin() as c:
            expiry = c.execute(
                text("""INSERT INTO chat_sessions(session_id,owner_id,expires_at)
                VALUES(:sid,:owner,now()+interval '30 minutes') RETURNING expires_at"""),
                {"sid": sid, "owner": owner},
            ).scalar_one()
            c.execute(
                text("INSERT INTO chat_session_slots(session_id) VALUES(:sid)"),
                {"sid": sid},
            )
        return Session(session_id=sid, expires_at=expiry, context_version=0, meta=meta)

    def _read(self, c, owner, sid, turn):
        params = {"sid": sid, "owner": owner, "rid": turn.request_id}
        version = c.execute(
            text("""SELECT context_version FROM chat_sessions
            WHERE session_id=:sid AND owner_id=:owner AND expires_at>clock_timestamp() FOR UPDATE"""),
            params,
        ).scalar()
        if version is None:
            raise ChatError(404, "SESSION_NOT_FOUND")
        previous = c.execute(
            text("""SELECT request,response FROM chat_messages
            WHERE session_id=:sid AND request_id=:rid"""),
            params,
        ).first()
        if previous:
            if previous.request != turn.model_dump(mode="json"):
                raise ChatError(409, "REQUEST_ID_CONFLICT")
            return Reply.model_validate(previous.response)
        if version != turn.context_version:
            raise ChatError(409, "STALE_CONTEXT")
        row = c.execute(
            text("SELECT * FROM chat_session_slots WHERE session_id=:sid"), params
        ).one()
        cards = c.execute(
            text("""SELECT card FROM chat_suggestions WHERE session_id=:sid
             AND active AND NOT EXISTS (SELECT 1 FROM chat_suggestions WHERE session_id=:sid
                AND active AND expires_at<=statement_timestamp()) ORDER BY position"""),
            params,
        ).scalars()
        return Snapshot(
            Slots.model_validate(row.slots),
            tuple(SlotCard.model_validate(card) for card in cards),
            row.pending_department,
            row.pending_suggestion,
            Context.model_validate(row.dialogue_context),
        )

    def read(self, owner: UUID, sid: UUID, turn: Turn) -> Snapshot | Reply:
        with self.engine.begin() as c:
            return self._read(c, owner, sid, turn)

    def save(self, owner: UUID, sid: UUID, turn: Turn, decision: Decision) -> Reply:
        reply = decision.reply
        if reply.session_id != sid or reply.context_version != turn.context_version + 1:
            raise ValueError("Wrong reply context")
        with self.engine.begin() as c:
            current = self._read(c, owner, sid, turn)
            if isinstance(current, Reply):
                return current
            if (
                reply.action in (Action.ASK_CONFIRMATION, Action.HANDOFF)
                and reply.cards[0] not in current.cards
            ):
                raise ChatError(409, "STALE_SUGGESTION")
            p = {
                "sid": sid,
                "mid": reply.message_id,
                "version": reply.context_version,
                "rid": turn.request_id,
                "request": turn.model_dump_json(),
                "response": reply.model_dump_json(),
                "slots": reply.slots.model_dump_json(),
                "dept": decision.pending_department,
                "suggestion": decision.pending_suggestion,
                "ctx": decision.context.model_dump_json(exclude_none=True),
            }
            c.execute(
                text(
                    "UPDATE chat_sessions SET context_version=:version WHERE session_id=:sid"
                ),
                p,
            )
            c.execute(
                text("""UPDATE chat_session_slots SET slots=CAST(:slots AS jsonb),
                dialogue_context=CAST(:ctx AS jsonb),pending_department=:dept,pending_suggestion=:suggestion WHERE session_id=:sid"""),
                p,
            )
            c.execute(
                text("""INSERT INTO chat_messages(message_id,session_id,context_version,request_id,request,response)
                VALUES(:mid,:sid,:version,:rid,CAST(:request AS jsonb),CAST(:response AS jsonb))"""),
                p,
            )
            if decision.invalidate or reply.action in (
                Action.PRESENT_OPTIONS,
                Action.HANDOFF,
                Action.CANCEL,
            ):
                c.execute(
                    text(
                        "UPDATE chat_suggestions SET active=false WHERE session_id=:sid AND active"
                    ),
                    p,
                )
            if reply.action == Action.PRESENT_OPTIONS:
                for position, card in enumerate(reply.cards, 1):
                    c.execute(
                        text("""INSERT INTO chat_suggestions(suggestion_id,session_id,message_id,position,slot_id,price,card,expires_at)
                    VALUES(:id,:sid,:mid,:pos,:slot,:price,CAST(:card AS jsonb),LEAST(:start,clock_timestamp()+interval '5 minutes'))"""),
                        dict(
                            **p,
                            id=card.suggestion_id,
                            pos=position,
                            slot=card.slot_id,
                            price=card.price,
                            card=card.model_dump_json(),
                            start=card.start_at,
                        ),
                    )
        return reply
