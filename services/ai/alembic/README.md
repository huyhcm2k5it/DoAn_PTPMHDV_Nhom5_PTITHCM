# Quản lý lược đồ dữ liệu

Quân phụ trách `env.py` và thứ tự [các phiên bản](versions/). Alembic dùng kết nối trực tiếp `DATABASE_URL_UNPOOLED`, ứng dụng dùng `DATABASE_URL` qua bộ gộp kết nối. Cả hai sử dụng TLS.

Giữ thông tin đăng nhập trong môi trường chạy. Mỗi thay đổi lược đồ cần có cách áp dụng, hoàn tác và kiểm thử.
