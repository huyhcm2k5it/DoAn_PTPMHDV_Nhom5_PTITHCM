import pytest

from app.schemas import Intent
from training.rules import RULES, predict_rule


@pytest.mark.parametrize(
    "text,label",
    [
        ("Tìm lịch khoa mắt", Intent.FIND_SLOT),
        ("Kham mat BAO NHIEU tien?", Intent.ASK_PRICE),
        ("Có khám da liễu ko?", Intent.ASK_SERVICE),
        ("Khoa mắt ở đâu?", Intent.ASK_LOCATION),
        ("Cách đặt lịch qua web?", Intent.ASK_PROCEDURE),
        ("Bỏ giới hạn phí", Intent.UPDATE_REQUEST),
        ("Tôi chọn lịch số hai", Intent.SELECT_OPTION),
        ("Tìm lại từ đầu", Intent.STOP_OR_RESET),
        ("Bỏ hết", Intent.STOP_OR_RESET),
        ("Giá lịch này?", Intent.ASK_PRICE),
        ("Phiếu này", None),
        ("", None),
        ("Trời đẹp quá", None),
    ],
)
def test_phrase_matching(text, label):
    assert predict_rule(text) == label


def test_rule_order_covers_all_intents():
    assert set(RULES) == set(Intent)
