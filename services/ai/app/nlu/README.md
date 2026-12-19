# Hiểu yêu cầu tiếng Việt

- Huy phụ trách `intent.py` và `slots.py`. Với bài toán SVM 1, `predict_intent` trả nhãn trong [8 ý định](../../data/), điểm và cờ hỏi lại. `extract_slots` nhận diện điều kiện cần thêm, sửa hoặc bỏ, kể cả phép so sánh giờ và phí.
- Quân phụ trách `specialty.py`. SVM 2 là thử nghiệm riêng dùng MiniLM và LinearSVC để gợi ý khoa từ tên dịch vụ. Tính năng mặc định tắt trên Web.

Hỏi lại khi chưa đủ căn cứ. Chỉ lưu khoa đã được bệnh nhân xác nhận và ưu tiên lựa chọn trực tiếp của họ. Câu ngoài phạm vi và yêu cầu giải thích thẻ đang xem được điều phối riêng. Xem [các phương pháp đối chứng](../../training/).

## Bàn giao cho FSM

Sau khi [hiệu chỉnh](../../training/#pr-3), thử từ `services/ai/`. Nạp một lần khi khởi tạo, rồi truyền cùng mô hình cho các lượt chat.

```python
from pathlib import Path

from app.nlu.intent import load_intent, predict_intent

model = load_intent(Path("artifacts/demo"), candidate="M2", demo=True)
result = predict_intent("Khám mắt hết bao nhiêu tiền?", model)
print(result.intent, result.score, result.ask_again)
```

- `ask_again=True` đi với `intent=None`. FSM hỏi rõ và giữ nguyên trạng thái. Không xóa bộ lọc hoặc chọn thẻ dựa vào dự đoán bị giữ lại.
- `ask_again=False` trả về một `Intent`. Quân vẫn kiểm tra phạm vi, ngữ cảnh, quyền và hiệu lực thẻ. Điểm cao không thay thế các bước này.
- `score` là chênh lệch giữa hai nhãn dẫn đầu. M1 dùng chênh lệch xác suất mô hình, M2 và M3 dùng chênh lệch điểm quyết định. Không so điểm giữa hai mô hình. Câu trắng hoặc TF-IDF không có đặc trưng khớp nhận điểm 0.
- Chỉ dùng `candidate` khi phát triển. Sau khi khóa, nạp bằng `load_intent(Path("artifacts/team"))`. Nếu chọn M3, truyền thêm `encoder_version` đúng phiên bản đã chạy. Chỉ nạp tệp joblib do nhóm tự tạo từ nguồn tin cậy. Khi thiếu tệp hoặc sai phiên bản, dừng nạp và giữ đường tìm lịch thủ công.

PR 3 chưa nối FSM hoặc mở API chat thật.
