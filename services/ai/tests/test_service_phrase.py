import pytest

from app.nlu.service_phrase import service_phrases


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Tôi muốn đặt dịch vụ đo mắt ngày mai", ["đo mắt"]),
        ("Tìm lịch đo thị lực sau 17 giờ", ["đo thị lực"]),
        ("Tôi muốn soi da dưới 300k", ["soi da"]),
        ("Mai sau 17 giờ", []),
        ("Tôi thấy khó chịu ở mắt", []),
        ("DO THI LUC", ["đo thị lực"]),
        ("soi da đầu", ["soi da đầu"]),
        ("đo mắt và soi da", ["soi da", "đo mắt"]),
        ("khám da mặt", []),
    ],
)
def test_phrases(text, expected):
    assert sorted(
        service_phrases(
            text, ["đo mắt", "đo thị lực", "soi da", "soi da đầu", "khám mắt"]
        )
    ) == sorted(expected)
