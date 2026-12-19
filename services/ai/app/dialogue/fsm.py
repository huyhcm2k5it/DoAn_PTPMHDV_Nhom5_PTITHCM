"""One dialogue transition. No persistence or booking side effects."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from uuid import UUID, uuid4

from starlette.concurrency import run_in_threadpool

from app.clients.catalog import CatalogClient, CatalogUnavailable
from app.db.sessions import ChatError, Context, Decision, Snapshot
from app.dialogue.dst import FAQ, update_state
from app.dialogue.interrupt import information
from app.dialogue.requests import interpret, requested_doctors
from app.dialogue.resolution import named, resolve
from app.dialogue.safety import sensitive
from app.dialogue.scope import ambiguous, outside
from app.nlu.departments import canonical, fold
from app.nlu.service_phrase import service_phrases, wants_search
from app.nlu.slots import SlotPatch
from app.nlu.specialty import Specialty, affirmative, confirm
from app.reco.explanation import explain
from app.schemas import Action, Intent, Meta, Reply, SlotCard, Slots, Turn


@dataclass(frozen=True)
class Answer:
    action: Action
    message: str
    cards: tuple[SlotCard, ...] = ()


UNAVAILABLE = Answer(
    Action.DATA_UNAVAILABLE, "Chưa tra được dữ liệu. Bạn có thể tìm lịch thủ công."
)
CLARIFY = Answer(
    Action.ASK_CLARIFICATION, "Bạn nói rõ yêu cầu hoặc chọn lại một gợi ý nhé."
)


def clock():
    return datetime.now(UTC)


@dataclass
class Dialogue:
    predict: Callable[[str], Intent | None]
    version: str
    catalog: Callable[[str], CatalogClient]
    options: Callable[..., Awaitable[Answer]]
    handoff: Callable[..., Awaitable[Answer]]
    faq: Callable[..., Awaitable[str | None]] | None = None
    specialty: Specialty = field(default_factory=Specialty)
    now: Callable[[], datetime] = clock

    async def __call__(
        self, state: Snapshot, sid: UUID, turn: Turn, meta: Meta
    ) -> Decision:
        text = turn.text
        now = self.now()
        intent = None

        prefix = ""
        words = fold(text)

        def respond(
            answer,
            slots=state.slots,
            *,
            invalidate=False,
            pending=None,
            selection=None,
            context=None,
        ):
            return Decision(
                Reply(
                    session_id=sid,
                    message_id=uuid4(),
                    context_version=turn.context_version + 1,
                    intent=intent,
                    action=answer.action,
                    message=prefix + answer.message,
                    slots=slots,
                    cards=list(answer.cards),
                    model_version=self.version,
                    meta=meta,
                ),
                invalidate,
                pending,
                selection,
                context or Context(),
            )

        if sensitive(text):
            return respond(
                Answer(
                    Action.SAFETY_REDIRECT,
                    "Trợ lý chỉ hỗ trợ tra cứu lịch. Hãy liên hệ nhân viên y tế hoặc cấp cứu khi khẩn cấp.",
                )
            )
        if outside(text):
            return respond(
                Answer(Action.OUT_OF_SCOPE, "Mình hỗ trợ tra cứu dịch vụ và lịch khám.")
            )
        if ambiguous(text):
            return respond(CLARIFY)
        cid = meta.correlationId
        if words.startswith(("vi sao ", "tai sao ", "sao ", "giai thich ")):
            explanation = explain(text, state.cards, now)
            return respond(
                Answer(Action.RESPOND, explanation) if explanation else CLARIFY,
                pending=state.pending_department,
                context=state.context,
            )
        yes = affirmative(text)
        # Accent folding conflates "đúng" (yes) with "dừng" (stop).
        stop = canonical(text) in {"dừng", "dừng rồi"}
        if (
            words in {"dung", "dung roi"}
            and not stop
            and (
                not yes
                or not (
                    state.pending_department
                    or state.context.doctor
                    or state.pending_suggestion
                )
            )
        ):
            return respond(
                Answer(
                    Action.ASK_CLARIFICATION, "Bạn muốn xác nhận hay dừng tìm lịch?"
                ),
                pending=state.pending_department,
                selection=state.pending_suggestion,
                context=state.context,
            )
        if words in {"xin chao", "chao", "cam on", "cam on ban"}:
            return respond(
                Answer(Action.RESPOND, "Mình có thể giúp bạn tra dịch vụ và tìm lịch."),
                pending=state.pending_department,
                context=state.context,
            )
        if state.context.doctor and words in {"khong", "khong can", "thoi"}:
            return respond(
                Answer(Action.RESPOND, "Đã bỏ đề xuất bác sĩ. Bạn muốn tìm lịch nào?")
            )
        if state.pending_department and (
            fold(text).startswith("khong ")
            or fold(text)
            in {
                "khong",
                "khong phai",
                "tu choi",
            }
        ):
            return respond(
                Answer(Action.ASK_MISSING_SLOT, "Bạn muốn chọn khoa nào?"),
                context=Context(rejected=state.pending_department, resume="service"),
            )
        selection = turn.suggestion_id or (state.pending_suggestion if yes else None)
        accepting = state.pending_department and yes
        doctor_accept = state.context.doctor if yes else None
        multiple = "bao nhieu" in words and ("con gio" in words or "tim lich" in words)
        if stop:
            intent = Intent.STOP_OR_RESET
        elif accepting or doctor_accept:
            intent = Intent.FIND_SLOT
        elif selection or words in {"cai thu hai", "gio thu hai", "chon gio dau tien"}:
            intent = Intent.SELECT_OPTION
        elif words == "thu hai" and state.cards:
            return respond(
                Answer(
                    Action.ASK_CLARIFICATION,
                    "Bạn muốn khám vào thứ Hai hay chọn lịch số 2?",
                )
            )
        elif words in {
            "tim lai tu dau",
            "dung tim",
            "dung tim lich",
            "xoa het",
        }:
            intent = Intent.STOP_OR_RESET
        elif (
            multiple
            or "kinh phi sinh vien" in words
            or "can bang" in words
            or words.startswith(
                (
                    "khong can duoi",
                    "neu duoc",
                    "toi chi kham",
                    "thu hai",
                    "sau ",
                    "tu ",
                    "doi sang sau",
                    "bo tran",
                    "bo gioi han",
                    "uu tien ",
                )
            )
            or (
                wants_search(text)
                and "chon lich" not in fold(text)
                and not fold(text).startswith(("dung", "ngung", "huy", "khong", "cach"))
            )
            or service_phrases(text, self.specialty.phrases)
            and not any(
                q in fold(text)
                for q in (
                    "bao nhieu",
                    "gia ",
                    "o dau",
                    "co dich vu",
                    "khong",
                    "dung tim",
                )
            )
        ):
            intent = Intent.FIND_SLOT
        else:
            intent = await run_in_threadpool(self.predict, text)
        if intent is None:
            return respond(CLARIFY)
        if intent == Intent.STOP_OR_RESET:
            reset = any(
                s in words
                for s in ("tu dau", "xoa", "bo het", "reset", "dat lai", "lam moi")
            )
            return respond(
                Answer(
                    Action.CANCEL, "Đã dừng tìm lịch. Lịch đã đặt vẫn được giữ nguyên."
                ),
                Slots() if reset else state.slots,
                context=Context(paused=not reset),
                invalidate=True,
            )
        if intent in FAQ:
            try:
                message, action = await information(self, state, text, intent, cid, now)
            except (CatalogUnavailable, TimeoutError, ConnectionError):
                message, action = UNAVAILABLE.message, UNAVAILABLE.action
            return respond(
                Answer(action, message),
                pending=state.pending_department,
                selection=state.pending_suggestion,
                context=state.context,
            )
        patch, question = interpret(text, intent, now)
        if question and not patch:
            return respond(Answer(Action.ASK_CLARIFICATION, question))
        if intent == Intent.SELECT_OPTION:
            if not selection:
                update = update_state(
                    state.slots, intent, patch, offered_count=len(state.cards)
                )
                if update.ask_again:
                    return respond(CLARIFY)
                selection = state.cards[update.slots.selection_index - 1].suggestion_id
            card = next((c for c in state.cards if c.suggestion_id == selection), None)
            if card is None:
                raise ChatError(409, "STALE_SUGGESTION")
            try:
                answer = await self.handoff(state.slots, card, cid, now)
            except CatalogUnavailable:
                answer = UNAVAILABLE
            return respond(
                answer,
                state.slots.model_copy(
                    update={"selection_index": state.cards.index(card) + 1}
                )
                if answer.action == Action.HANDOFF
                else state.slots,
                selection=selection
                if answer.action == Action.ASK_CONFIRMATION
                else None,
            )
        try:
            catalog = self.catalog(cid)
            departments = await catalog.departments()
            if accepting:
                dept = confirm(text, state.pending_department, departments)
                if not dept:
                    return respond(CLARIFY)
                patch = SlotPatch(Slots(specialty=dept.name, department_id=dept.id))
            elif "specialty" in patch.clear:
                patch = SlotPatch(
                    patch.values,
                    patch.clear | {"department_id", "service_id", "doctor_id"},
                    patch.clarify,
                )
            elif (
                intent == Intent.FIND_SLOT
                or patch.values.specialty
                or patch.clarify == {"request"}
            ):
                resolved = await resolve(
                    text, state.slots, catalog, departments, self.specialty, now
                )
                if resolved.question:
                    return respond(Answer(Action.ASK_CLARIFICATION, resolved.question))
                if resolved.department:
                    changes = {
                        "specialty": resolved.department.name,
                        "department_id": resolved.department.id,
                    }
                    if resolved.service:
                        changes["service_id"] = resolved.service.id
                    if patch.clear.intersection(changes):
                        return respond(CLARIFY)
                    patch = SlotPatch(
                        patch.values.model_copy(update=changes),
                        patch.clear,
                        patch.clarify - {"request"},
                    )
                elif resolved.phrase:
                    independent = patch.values.model_dump(
                        exclude={
                            "specialty",
                            "department_id",
                            "service_id",
                            "doctor_id",
                        }
                    )
                    independent_patch = SlotPatch(
                        Slots(**independent), patch.clear, patch.clarify - {"request"}
                    )
                    prior = update_state(
                        state.slots, Intent.FIND_SLOT, independent_patch
                    )
                    if prior.ask_again:
                        return respond(CLARIFY)
                    if (
                        resolved.proposal
                        and resolved.proposal.id != state.context.rejected
                    ):
                        proposed = resolved.proposal
                        return respond(
                            Answer(
                                Action.ASK_CLARIFICATION,
                                f"Bạn muốn xem dịch vụ của khoa {proposed.name} phải không?",
                            ),
                            prior.slots,
                            pending=proposed.id,
                            context=Context(
                                phrase=resolved.phrase, resume="department"
                            ),
                            invalidate=True,
                        )
                    return respond(
                        Answer(
                            Action.ASK_MISSING_SLOT,
                            "Bạn chọn giúp mình dịch vụ hoặc khoa trong danh mục nhé.",
                        ),
                        prior.slots,
                        context=Context(
                            phrase=resolved.phrase,
                            rejected=state.context.rejected,
                            resume="service",
                        ),
                        invalidate=True,
                    )
            if doctor_accept or ("bac si" in words and "doctor_id" not in patch.clear):
                dept_id = patch.values.department_id or state.slots.department_id
                candidates = requested_doctors(
                    text, await catalog.doctors(dept_id), doctor_accept
                )
                if len(candidates) != 1:
                    return respond(
                        Answer(
                            Action.ASK_CLARIFICATION,
                            "Bạn vui lòng xác nhận lại tên bác sĩ và khoa.",
                        )
                    )
                doctor = candidates[0]
                dept = next(
                    (d for d in departments if d.id == doctor.department_id), None
                )
                if not dept or (dept_id and dept.id != dept_id):
                    return respond(CLARIFY)
                if not doctor_accept and any(
                    k in words for k in ("neu duoc", "uu tien bac si", "neu co the")
                ):
                    prior = update_state(state.slots, Intent.FIND_SLOT, patch)
                    return respond(
                        Answer(
                            Action.ASK_CLARIFICATION,
                            f"Bạn có chấp nhận khám muộn hơn để chỉ khám với {doctor.display_name} không?",
                        ),
                        prior.slots,
                        context=Context(doctor=doctor.id, resume="doctor"),
                        invalidate=True,
                    )
                patch = SlotPatch(
                    patch.values.model_copy(
                        update={
                            "doctor_id": doctor.id,
                            "department_id": dept.id,
                            "specialty": dept.name,
                        }
                    ),
                    patch.clear,
                    patch.clarify - {"request"},
                )
            update = update_state(state.slots, intent, patch)
            if update.ask_again and not (
                patch.clarify == {"request"} and state.slots.department_id
            ):
                return respond(CLARIFY)
            slots = update.slots.model_copy(update={"selection_index": None})
            if question:
                return respond(
                    Answer(Action.ASK_CLARIFICATION, question),
                    slots,
                    context=Context(resume="date"),
                    invalidate=slots != state.slots,
                )
            matches = [
                d
                for d in departments
                if (
                    d.id == slots.department_id
                    if slots.department_id
                    else slots.specialty and fold(d.name) == fold(slots.specialty)
                )
            ]
            if not matches:
                return respond(
                    Answer(Action.ASK_MISSING_SLOT, "Bạn muốn khám dịch vụ nào?"),
                    slots,
                    invalidate=update.invalidate_cards,
                )
            if len(matches) != 1:
                return respond(CLARIFY)
            dept = matches[0]
            slots = slots.model_copy(
                update={"department_id": dept.id, "specialty": dept.name}
            )
            services = await catalog.services(dept.id, at=now)
            selected = named(text, services)
            if update.ask_again and not selected and "bac si" not in fold(text):
                return respond(CLARIFY)
            if len(selected) > 1:
                return respond(CLARIFY)
            if selected:
                changes = {"service_id": selected[0].id}
                if slots.service_id != selected[0].id:
                    changes["doctor_id"] = None
                slots = slots.model_copy(update=changes)
            if not any(s.id == slots.service_id for s in services):
                if not services:
                    return respond(UNAVAILABLE)
                return respond(
                    Answer(
                        Action.ASK_MISSING_SLOT,
                        "Bạn chọn dịch vụ nào? " + ", ".join(s.name for s in services),
                    ),
                    slots,
                    invalidate=True,
                )
            if multiple:
                item = next(s for s in services if s.id == slots.service_id)
                if not item.price:
                    return respond(UNAVAILABLE, slots, invalidate=True)
                prefix = f"{item.name} có giá {item.price.amount_vnd:,} đồng. ".replace(
                    ",", "."
                )
            if not slots.date:
                return respond(
                    Answer(Action.ASK_MISSING_SLOT, "Bạn muốn khám ngày nào?"),
                    slots,
                    invalidate=slots != state.slots,
                )
            answer = await self.options(slots, cid, now)
            return respond(answer, slots, invalidate=True)
        except CatalogUnavailable:
            return respond(UNAVAILABLE)
