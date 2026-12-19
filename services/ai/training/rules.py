"""M0 baseline: longest matching phrase, stable rule order, otherwise abstain."""

import re

from app.schemas import Intent

from .prepare import fold_accents, normalize

# Human-readable priority order for ties. These are rules, not training samples.
RULES = {
    Intent.STOP_OR_RESET: (
        "dừng tìm",
        "ngừng tìm",
        "không tìm nữa",
        "không cần nữa",
        "kết thúc",
        "từ đầu",
        "bỏ hết",
        "xóa hết",
        "xóa toàn bộ",
        "đặt lại",
        "reset",
        "thoát",
        "đóng chat",
        "thôi",
        "dừng",
    ),
    Intent.UPDATE_REQUEST: (
        "bỏ giới hạn",
        "bỏ điều kiện",
        "đổi sang",
        "chuyển sang",
        "thay đổi",
        "giữ nguyên",
        "bỏ trần",
        "lọc lại",
        "ưu tiên",
        "xếp lại",
        "bỏ",
        "đổi",
        "tăng",
        "giảm",
        "thay",
        "sửa",
    ),
    Intent.SELECT_OPTION: (
        "chọn lịch",
        "chọn thẻ",
        "tôi chọn",
        "mình chọn",
        "tôi lấy",
        "mình lấy",
        "chọn cái",
        "chốt",
        "lấy lịch",
        "lấy suất",
        "đồng ý",
    ),
    Intent.ASK_LOCATION: (
        "ở đâu",
        "nằm đâu",
        "địa chỉ",
        "tầng mấy",
        "lầu mấy",
        "đường đi",
        "phòng nào",
        "cổng nào",
        "chỗ nào",
        "chỉ đường",
        "vị trí",
        "tòa nhà",
    ),
    Intent.ASK_PROCEDURE: (
        "làm thế nào",
        "làm sao",
        "thủ tục",
        "cần mang",
        "mang gì",
        "giấy tờ",
        "đăng ký như thế nào",
        "cách đặt lịch",
        "hướng dẫn",
        "quy trình",
    ),
    Intent.ASK_PRICE: (
        "bao nhiêu tiền",
        "bao nhiêu",
        "bao tiền",
        "mấy tiền",
        "phụ thu",
        "mức phí",
        "bảng giá",
        "chi phí",
        "phí",
        "giá",
        "tiền",
    ),
    Intent.FIND_SLOT: (
        "tìm lịch",
        "đặt lịch",
        "còn lịch",
        "còn chỗ",
        "giờ trống",
        "lịch trống",
        "còn giờ",
        "còn suất",
        "hẹn khám",
        "khung giờ",
        "giờ nào",
        "ngày mai",
        "hôm nay",
        "lịch",
    ),
    Intent.ASK_SERVICE: (
        "có khám",
        "có dịch vụ",
        "danh sách khoa",
        "có khoa",
        "nhận khám",
        "dịch vụ",
        "chuyên khoa",
        "khoa",
    ),
}


def words(text: str) -> tuple[str, ...]:
    return tuple(re.findall(r"\w+", fold_accents(normalize(text))))


# Stable sorting preserves declaration order on equal token counts.
PHRASES = sorted(
    [(words(phrase), label) for label, terms in RULES.items() for phrase in terms],
    key=lambda pair: -len(pair[0]),
)


def predict_rule(text: str) -> Intent | None:
    tokens = words(text)
    for phrase, label in PHRASES:
        n = len(phrase)
        if any(tokens[i : i + n] == phrase for i in range(len(tokens) - n + 1)):
            return label
    return None
