"""One pure search-state transition. The FSM owns sessions, versions and cards."""

from dataclasses import dataclass

from app.nlu.slots import SlotPatch
from app.schemas import Intent, Slots

FAQ = frozenset(
    {Intent.ASK_PRICE, Intent.ASK_PROCEDURE, Intent.ASK_LOCATION, Intent.ASK_SERVICE}
)


@dataclass(frozen=True)
class StateUpdate:
    slots: Slots
    ask_again: bool = False
    invalidate_cards: bool = False


def update_state(
    current: Slots, intent: Intent | None, patch: SlotPatch, *, offered_count: int = 0
) -> StateUpdate:
    """Apply a complete, unambiguous turn or leave the prior state intact."""
    if intent is None:
        return StateUpdate(current, ask_again=True)
    if intent in FAQ:
        return StateUpdate(current)
    if intent == Intent.STOP_OR_RESET:
        return StateUpdate(Slots(), invalidate_cards=True)
    if patch.clarify:
        return StateUpdate(current, ask_again=True)

    changes = patch.values.model_dump()
    if intent == Intent.SELECT_OPTION:
        index = patch.values.selection_index
        if (
            not index
            or not index <= offered_count <= 3
            or patch.clear
            or len(changes) != 1
        ):
            return StateUpdate(current, ask_again=True)
        return StateUpdate(current.model_copy(update={"selection_index": index}))

    if intent not in (Intent.FIND_SLOT, Intent.UPDATE_REQUEST):
        return StateUpdate(current, ask_again=True)
    if intent == Intent.UPDATE_REQUEST and not (changes or patch.clear):
        return StateUpdate(current, ask_again=True)
    if (
        "selection_index" in changes
        or not patch.clear.issubset(Slots.model_fields)
        or patch.clear.intersection(changes)
    ):
        return StateUpdate(current, ask_again=True)

    prior = current.model_dump()
    updated = {key: value for key, value in prior.items() if key not in patch.clear}
    updated.update(changes)
    # A new department makes old service and doctor bindings unsafe. Explicit
    # IDs resolved together by the caller belong to the new department.
    if any(updated.get(k) != prior.get(k) for k in ("specialty", "department_id")):
        for key in ("department_id", "service_id", "doctor_id"):
            if key not in changes:
                updated.pop(key, None)
        if (
            "department_id" in changes
            and "specialty" not in changes
            and current.department_id
        ):
            updated.pop("specialty", None)
    if (
        updated.get("service_id") != prior.get("service_id")
        and "doctor_id" not in changes
    ):
        updated.pop("doctor_id", None)
    if updated == prior:
        return StateUpdate(current)
    updated.pop("selection_index", None)
    return StateUpdate(Slots.model_validate(updated), invalidate_cards=True)
