# API của trợ lý

Huy phụ trách `system.py`, Quân phụ trách `chat.py`, Hưng phụ trách `auth.py` và `feedback.py`.

Ba tuyến POST cho bệnh nhân nằm trong [mẫu API](../../../../contracts/http/ai-examples/). Xác thực qua Identity (IA-010) và kiểm tra chủ phiên trước khi đọc hoặc ghi dữ liệu.

`GET /ai/health` dành cho kiểm tra nội bộ. `GET /admin/models` yêu cầu quyền quản trị.
