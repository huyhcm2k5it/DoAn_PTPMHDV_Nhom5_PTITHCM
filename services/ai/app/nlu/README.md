# Hiểu yêu cầu tiếng Việt

- Huy phụ trách `intent.py` và `slots.py`. Với bài toán SVM 1, `predict_intent` trả nhãn trong [8 ý định](../../data/), điểm và cờ hỏi lại. `extract_slots` nhận diện điều kiện cần thêm, sửa hoặc bỏ, kể cả phép so sánh giờ và phí.
- Quân phụ trách `specialty.py`. SVM 2 là thử nghiệm riêng dùng MiniLM và LinearSVC để gợi ý khoa từ tên dịch vụ. Tính năng mặc định tắt trên Web.

Hỏi lại khi chưa đủ căn cứ. Chỉ lưu khoa đã được bệnh nhân xác nhận và ưu tiên lựa chọn trực tiếp của họ. Câu ngoài phạm vi và yêu cầu giải thích thẻ đang xem được điều phối riêng. Xem [các phương pháp đối chứng](../../training/).
