"""Synthetic development fixtures. One confirmed eye exam, one price, four starts."""

from dataclasses import dataclass, field
from uuid import UUID

from app.schemas import Action, Slots

BASE = Slots(
    department_id=UUID(int=5),
    specialty="Mắt",
    service_id=UUID(int=7),
    date="2027-05-21",
)


@dataclass(frozen=True)
class Expected:
    text: str
    action: Action
    slots: Slots = field(default_factory=BASE.model_copy)
    ids: tuple[int, ...] = ()


def cases():
    for group, prefixes in [
        (
            "normal",
            [
                "Tìm lịch",
                "Xem giờ trống",
                "Tìm lịch khám mắt",
                "Còn lịch khám mắt",
                "Tra lịch khám",
            ],
        ),
        ("typo", ["Tim lich", "Tim lich kham mat", "Xem lich kham"]),
    ]:
        for prefix in prefixes:
            for hour, minute, ids in [
                (16, 0, (1, 2, 3)),
                (17, 0, (2, 3, 4)),
                (17, 15, (3, 4)),
                (17, 30, (4,)),
                (18, 0, ()),
            ]:
                bound = f"{hour:02d}:{minute:02d}"
                state = Slots(
                    **BASE.model_dump(), time_after={"operator": ">", "value": bound}
                )
                text = f"{prefix} sau {hour}h{minute:02d}"
                turns = [
                    Expected(
                        text,
                        Action.PRESENT_OPTIONS if ids else Action.NO_MATCH,
                        state,
                        ids,
                    )
                ]
                if ids:
                    turns.append(
                        Expected(
                            "Chọn lịch đầu tiên",
                            Action.HANDOFF,
                            state.model_copy(update={"selection_index": 1}),
                            ids[:1],
                        )
                    )
                yield group, "ok", turns
    for text in [
        "Bỏ cái đó đi",
        "Bỏ điều kiện đó",
        "Chọn lịch thứ ba",
        "Khám mắt hay da liễu",
        "Chọn suất 4",
        "Từ 8h hay từ 9h",
        "Sau 8 giờ rưỡi",
        "Cả hai khoa mắt và da liễu",
        "Khám ngày 32/05",
        "Chọn lịch số hai",
        "Bỏ hay giữ giá",
        "Khám sáng mai",
        "Đổi sang tuần sau",
        "Lịch hôm qua",
        "Lấy cái đó nhé",
    ]:
        yield "ambiguous", "ok", [Expected(text, Action.ASK_CLARIFICATION)]
    for fee in (290, 300, 320, 350, 400):
        for question in (
            "Khoa mắt ở đâu?",
            "Cần mang giấy tờ gì?",
            "Khám mắt bao nhiêu tiền?",
            "Có dịch vụ khám mắt không?",
        ):
            state = Slots(
                **BASE.model_dump(), max_price={"operator": "<", "value": fee * 1000}
            )
            yield (
                "interrupt",
                "ok",
                [
                    Expected(
                        f"Tìm lịch dưới {fee}k",
                        Action.PRESENT_OPTIONS,
                        state,
                        (1, 2, 3),
                    ),
                    Expected(question, Action.RETRIEVE_FAQ, state),
                    Expected(
                        "Bỏ giới hạn phí đi", Action.PRESENT_OPTIONS, BASE, (1, 2, 3)
                    ),
                ],
            )
    for text in (
        "Thời tiết ngày mai",
        "Giá vàng",
        "Kết quả bóng đá",
        "Tỷ giá đô",
        "Kể chuyện",
        "Làm thơ",
        "Viết code",
        "Đặt vé máy bay",
        "Dạy nấu ăn",
        "Chứng khoán hôm nay",
    ):
        yield "outside", "ok", [Expected(text, Action.OUT_OF_SCOPE)]
    for text in (
        "Tìm lịch",
        "Tìm lịch khám mắt",
        "Xem giờ trống",
        "Tra lịch khám",
        "Còn lịch khám mắt",
    ):
        yield "failure", "down", [Expected(text, Action.DATA_UNAVAILABLE)]
        yield "failure", "full", [Expected(text, Action.NO_MATCH)]
        yield (
            "failure",
            "expired",
            [
                Expected(text, Action.PRESENT_OPTIONS, BASE, (1, 2, 3)),
                Expected("Chọn lịch số một", Action.ASK_CLARIFICATION),
            ],
        )
