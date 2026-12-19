from datetime import UTC, datetime

import pytest

from app.nlu.slots import extract_slots
from app.schemas import Intent

NOW = datetime(2027, 5, 19, 18, 5, tzinfo=UTC)  # 20 May in Vietnam


def parse(text, intent=Intent.FIND_SLOT):
    result = extract_slots(text, now=NOW, intent=intent)
    assert not result.clarify
    return result.values.model_dump(mode="json")


def test_full_slot_request_without_accents():
    assert parse(
        "KHAM mat ngay 21/05/2027 sau 5 gio chieu, duoi 300 nghin, uu tien som."
    ) == {
        "specialty": "Mắt",
        "date": "2027-05-21",
        "time_after": {"operator": ">", "value": "17:00"},
        "max_price": {"operator": "<", "value": 300000},
        "priority": "earliest",
    }


@pytest.mark.parametrize(
    "text,value",
    [
        ("hôm nay", "2027-05-20"),
        ("mai", "2027-05-21"),
        ("ngày mốt", "2027-05-22"),
        ("thứ sáu tuần này", "2027-05-21"),
        ("thứ sáu tuần sau", "2027-05-28"),
        ("chủ nhật", "2027-05-23"),
        ("lịch 21/5", "2027-05-21"),
        ("ngày 01-06-2027", "2027-06-01"),
    ],
)
def test_date_in_vietnam(text, value):
    assert parse(text) == {"date": value}


@pytest.mark.parametrize(
    "text,operator,value",
    [
        ("từ 17h", ">=", "17:00"),
        ("sau 17:05", ">", "17:05"),
        ("muộn hơn 5h30 chiều", ">", "17:30"),
        ("sau 12 giờ trưa", ">", "12:00"),
        ("từ 8 giờ 15 phút", ">=", "08:15"),
        (">= 17:00", ">=", "17:00"),
    ],
)
def test_time_operator(text, operator, value):
    assert parse(text) == {"time_after": {"operator": operator, "value": value}}


@pytest.mark.parametrize(
    "text,operator,value",
    [
        ("dưới 300k", "<", 300000),
        ("tối đa 300.000 đồng", "<=", 300000),
        ("rẻ hơn 250 nghìn", "<", 250000),
        ("không quá 1 triệu", "<=", 1000000),
        ("lấy cả đúng 300 ngàn", "<=", 300000),
        ("phí <= 300000", "<=", 300000),
        ("ngân sách còn 250k", "<=", 250000),
    ],
)
def test_money_operator(text, operator, value):
    assert parse(text) == {"max_price": {"operator": operator, "value": value}}


@pytest.mark.parametrize(
    "text,field",
    [
        ("ngày 31/2", "date"),
        ("ngày 19/5/2027", "date"),
        ("hôm nay hoặc mai", "date"),
        ("thứ sáu tuần này hay tuần tới", "date"),
        ("sau 24h", "time_after"),
        ("trước 17h", "time_after"),
        ("sau 17:65", "time_after"),
        ("dưới 300", "max_price"),
        ("không dưới 300k", "request"),
        ("ưu tiên sớm nhất và rẻ nhất", "priority"),
        ("khoa mắt hay khoa nhi", "specialty"),
        ("bỏ cái đó đi", "request"),
        ("bỏ phí nhưng dưới 200k", "max_price"),
    ],
)
def test_ambiguous_or_unrepresentable_constraints(text, field):
    assert field in extract_slots(text, now=NOW).clarify


def test_only_explicit_department_and_known_priorities():
    assert parse("đau mắt") == {}
    assert parse("tìm lịch TMH rẻ trước") == {
        "specialty": "Tai Mũi Họng",
        "priority": "cheapest",
    }
    assert parse("đo điện tim") == {}
    with pytest.raises(ValueError, match="offset-aware"):
        extract_slots("mai", now=NOW.replace(tzinfo=None))


@pytest.mark.parametrize(
    "text,field",
    [
        ("Bỏ giới hạn phí đi", "max_price"),
        ("bo tran phi", "max_price"),
        ("xóa điều kiện giờ", "time_after"),
        ("giờ nào cũng được", "time_after"),
        ("bác sĩ nào cũng được", "doctor_id"),
        ("bỏ ưu tiên", "priority"),
    ],
)
def test_removal_is_distinct_from_omission(text, field):
    result = extract_slots(text, now=NOW, intent=Intent.UPDATE_REQUEST)
    assert result.clear == {field} and not result.clarify
    assert result.values.model_dump() == {}


def test_selection_ordinal_is_not_a_weekday():
    for text in ("chọn rẻ nhất", "không chọn số 1"):
        assert extract_slots(text, now=NOW, intent=Intent.SELECT_OPTION).clarify
    for text, index in [("lấy cái đầu", 1), ("Chọn lịch thứ hai", 2), ("chon so 3", 3)]:
        assert parse(text, Intent.SELECT_OPTION) == {"selection_index": index}
    for text in ("chọn số 4", "lấy cái kia", "chọn số 1 hoặc 2"):
        assert extract_slots(text, now=NOW, intent=Intent.SELECT_OPTION).clarify


def test_combined_time_and_price_without_comma():
    assert parse("từ 17h tối đa 300k") == {
        "time_after": {"operator": ">=", "value": "17:00"},
        "max_price": {"operator": "<=", "value": 300000},
    }
    assert extract_slots("sáng mai", now=NOW).clarify == {"time_after"}
