# API của trợ lý

Huy phụ trách `system.py`, Quân phụ trách `chat.py`, Hưng phụ trách `auth.py` và `feedback.py`.

Ba tuyến POST cho bệnh nhân nằm trong [mẫu API](../../../../contracts/http/ai-examples/). Xác thực qua Identity (IA-010) và kiểm tra chủ phiên trước khi đọc hoặc ghi dữ liệu.

`GET /ai/health` dành cho kiểm tra nội bộ. `GET /admin/models` yêu cầu quyền quản trị.

Hưng truyền hàm bất đồng bộ `verify_actor(token)` cho `create_app`. Hàm xác minh qua Identity, trả `VerifiedActor` với loại tài khoản và tập quyền đã xác thực, hoặc `None` nếu token không hợp lệ. Khi mất kết nối, báo lỗi HTTP hoặc lỗi I/O. Không dùng header khai quyền. Chỉ `STAFF` có `ADMIN` được đọc danh sách.

Thiếu token hoặc token sai trả 401. Thiếu quyền trả 403. Chưa ghép xác thực hoặc không đọc được kho phiên bản trả 503. `macro_f1` lấy từ phép đo `test` đã lưu. Khi chỉ có điểm hiệu chỉnh thì trường này là `null`. Cờ `active` biểu thị phiên bản đã chọn trong cơ sở dữ liệu.

Quân và Hưng ghép hàm `readiness` kiểm tra các phụ thuộc cần cho chat. Khi chưa có hàm này, dịch vụ giữ `AI_NOT_READY` ngay cả khi đã nạp mô hình.
