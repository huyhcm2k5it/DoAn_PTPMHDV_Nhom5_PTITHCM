# Lưu trữ trên Neon PostgreSQL

Quân quản lý kết nối SQLAlchemy và phiên hội thoại trong `connection.py` và `sessions.py`. Ghi tin, điều kiện và thẻ trong cùng giao dịch. Kiểm tra phiên bản ngữ cảnh để tránh ghi đè từ lượt cũ.

Hưng phụ trách `feedback.py`. Phản hồi gắn với đúng tin nhắn và lưu riêng quyền cho phép dùng mẫu để huấn luyện. Xem [lược đồ dự kiến](../../alembic/versions/).
