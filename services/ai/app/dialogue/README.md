# Điều phối hội thoại

Huy phụ trách `dst.py` để cập nhật từng điều kiện. Ví dụ, “bỏ giới hạn phí” xóa cả số tiền và phép so sánh, giữ nguyên ngày, giờ và khoa.

Quân phụ trách `manager.py`, `fsm.py`, `scope.py` và `safety.py`. Máy trạng thái chọn hỏi lại, tra FAQ, tìm lịch hoặc chuyển sang Web. Sau câu hỏi chen, tiếp tục tác vụ đang làm. Khi điều kiện đổi, vô hiệu hóa các thẻ cũ.

## Ghép từng lượt với FSM

Từ `services/ai/`, có thể chạy đoạn sau với một nhãn đã biết. Trong ứng dụng, lấy nhãn từ [bộ nhận diện](../nlu/) sau khi kiểm tra phạm vi và ngữ cảnh. Dùng cùng mốc thời gian có múi giờ cho cả lượt.

```python
from datetime import datetime

from app.dialogue.dst import update_state
from app.nlu.slots import extract_slots
from app.schemas import Intent, Slots

now = datetime.fromisoformat("2027-05-20T12:00:00+07:00")
intent = Intent.FIND_SLOT
patch = extract_slots("Mai sau 17h, dưới 300k", now=now, intent=intent)
result = update_state(Slots(), intent, patch)
print(result.slots.model_dump(mode="json"))
```

1. `SlotPatch.values` chứa điều kiện mới. `clear` nêu trường cần xóa. Trường bỏ trống được giữ nguyên. Nếu không rõ một phần yêu cầu, `clarify` ghi trường cần hỏi và DST giữ nguyên toàn bộ trạng thái. Câu hỏi chen có thể dùng thông tin vừa trích để trả lời riêng.
2. Với `intent=None` hoặc `result.ask_again=True`, hỏi lại trước khi thay đổi điều kiện hay tạo thẻ. Với `invalidate_cards=True`, vô hiệu hóa danh sách cũ. Khi đổi khoa hoặc dịch vụ, kiểm tra lại các mã phụ thuộc. `STOP_OR_RESET` chỉ kết thúc tác vụ tìm lịch.
3. Quân kiểm tra quyền sở hữu phiên, tin gửi lại và `context_version` khi ghi trạng thái. DST không truy cập Neon. Truyền `offered_count` bằng số thẻ còn hiệu lực của lượt hiện tại khi chọn theo số thứ tự. Với thao tác bấm thẻ, kiểm tra trực tiếp `suggestion_id`, phiên, giá và chỗ theo [hợp đồng](../../../../contracts/http/ai-examples/).

Xem [ca tích hợp](../../tests/test_search_flow.py) để chuyển tên khoa thành mã đã xác nhận và kiểm tra lại cấu trúc `slots` trước khi bàn giao.
