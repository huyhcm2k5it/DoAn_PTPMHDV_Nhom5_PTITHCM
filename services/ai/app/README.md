# Ứng dụng FastAPI

Huy phụ trách `main.py`, `schemas.py`, `settings.py`, `Dockerfile`, `requirements.txt` và cấu hình Compose. Quân cung cấp kết nối Neon và hàm `run_turn`. Hưng cung cấp xác thực và bộ mã hóa dùng chung. Xem [phân công theo tuần](../docs/).

- [api](api/) tiếp nhận yêu cầu và xác thực người dùng.
- [nlu](nlu/) nhận diện ý định và trích điều kiện tìm lịch.
- [dialogue](dialogue/) theo dõi ngữ cảnh và chọn hành động tiếp theo.
- [clients](clients/) đọc danh mục, giá và giờ trống qua API nghiệp vụ.
- [reco](reco/) lọc, xếp hạng và kiểm tra thẻ trước khi chuyển sang Web.
- [retrieval](retrieval/) tìm câu trả lời trong kho FAQ.
- [response](response/) tạo câu trả lời và giải thích từng gợi ý.
- [db](db/) lưu phiên, tin nhắn, thẻ và phản hồi.
- [ml](ml/) quản lý bộ mã hóa và phiên bản mô hình.
