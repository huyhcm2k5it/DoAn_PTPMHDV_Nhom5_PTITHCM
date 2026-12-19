from datetime import UTC, datetime
from uuid import UUID

import pytest

from app.dialogue.dst import update_state
from app.nlu.slots import SlotPatch, extract_slots
from app.schemas import Intent, Slots

NOW = datetime(2027, 5, 20, 4, tzinfo=UTC)


def search():
    return Slots(
        department_id=UUID(int=1),
        service_id=UUID(int=2),
        doctor_id=UUID(int=3),
        specialty="Mắt",
        date="2027-05-21",
        selection_index=2,
        priority="earliest",
        time_after={"operator": ">", "value": "17:00"},
        max_price={"operator": "<", "value": 300000},
    )


def turn(current, text, intent=Intent.UPDATE_REQUEST, count=0):
    return update_state(
        current,
        intent,
        extract_slots(text, now=NOW, intent=intent),
        offered_count=count,
    )


@pytest.mark.parametrize(
    "intent",
    [Intent.ASK_PRICE, Intent.ASK_SERVICE, Intent.ASK_LOCATION, Intent.ASK_PROCEDURE],
)
def test_interruption_keeps_all_constraints(intent):
    old = search()
    result = turn(old, "Khám nhi ngày mai dưới 200k phải mang gì?", intent)
    assert result.slots == old and not result.invalidate_cards and not result.ask_again


def test_removal_is_atomic_and_invalidates_old_suggestions():
    old = search()
    result = turn(old, "Bỏ giới hạn phí đi")
    expected = old.model_dump(exclude={"max_price", "selection_index"})
    assert result.slots.model_dump() == expected
    assert result.invalidate_cards and not result.ask_again
    assert old == search()
    assert not turn(result.slots, "bo tran phi").invalidate_cards


def test_change_only_the_boundary_or_priority():
    first = turn(search(), "Từ 17h cũng được")
    assert first.invalidate_cards and first.slots.time_after.operator == ">="
    second = turn(first.slots, "Lấy cả đúng 300 nghìn")
    assert second.slots.max_price.operator == "<="
    third = turn(second.slots, "Ưu tiên rẻ nhất")
    assert third.slots.priority == "cheapest"
    assert third.slots.time_after == first.slots.time_after
    assert third.slots.max_price == second.slots.max_price
    assert third.slots.service_id == search().service_id


def test_remove_both_limits_and_refuse_negated_or_incomplete_edits():
    old = search()
    result = turn(old, "Bỏ giới hạn phí và giờ")
    assert result.invalidate_cards and not result.ask_again
    assert result.slots.max_price is result.slots.time_after is None
    assert result.slots.priority == old.priority
    for text in ("Đừng bỏ giới hạn phí", "bỏ phí, đổi ngày sang 21/05/28"):
        updated = turn(old, text)
        assert updated.ask_again and updated.slots == old


def test_unknown_or_partial_change_cannot_modify_any_field():
    old = search()
    for text in ("Bỏ cái đó đi", "bỏ phí nhưng ngày 31/2", "đổi đi", "mai hay hôm nay"):
        result = turn(old, text)
        assert result.ask_again and result.slots == old and not result.invalidate_cards
    assert update_state(old, None, SlotPatch(Slots(priority="cheapest"))).slots == old
    assert update_state(
        old, Intent.UPDATE_REQUEST, SlotPatch(Slots(), frozenset({"oops"}))
    ).ask_again


def test_new_specialty_discards_stale_ids_until_resolved():
    old = search()
    updated = turn(old, "chuyển qua khoa nhi")
    assert updated.slots.specialty == "Nhi"
    assert (
        updated.slots.department_id
        is updated.slots.service_id
        is updated.slots.doctor_id
        is None
    )
    assert updated.slots.max_price == old.max_price
    resolved = Slots(department_id=UUID(int=77), service_id=UUID(int=88))
    bound = update_state(updated.slots, Intent.FIND_SLOT, SlotPatch(resolved))
    assert bound.slots.department_id == resolved.department_id
    assert (
        bound.slots.specialty == "Nhi" and bound.slots.service_id == resolved.service_id
    )
    changed = update_state(
        old, Intent.UPDATE_REQUEST, SlotPatch(Slots(service_id=UUID(int=89)))
    )
    assert (
        changed.slots.doctor_id is None
        and changed.slots.department_id == old.department_id
    )


def test_selection_requires_current_cards_and_reset_clears_even_selection():
    old = search()
    for n in (0, 1):
        rejected = turn(old, "chọn lịch thứ hai", Intent.SELECT_OPTION, n)
        assert rejected.ask_again and rejected.slots == old
    result = turn(old, "Chọn số 1", Intent.SELECT_OPTION, 2)
    assert result.slots.selection_index == 1 and not result.invalidate_cards
    stopped = turn(result.slots, "dừng tìm", Intent.STOP_OR_RESET)
    assert stopped.slots == Slots() and stopped.invalidate_cards
