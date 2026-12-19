# Các phiên bản lược đồ dự kiến

Ba bản migration tạo tổng cộng 14 bảng theo thứ tự sau.

1. Quân · `001_chat.py` — `chat_sessions`, `chat_session_slots`, `chat_messages`, `chat_suggestions`.
2. Hưng · `002_content.py` — `faq_entries`, `faq_versions`, `faq_variants`, `chat_feedback`, `feedback_reviews`.
3. Huy · `003_models.py` — `dataset_versions`, `dataset_samples`, `model_versions`, `model_parameters`, `model_metrics`.

## Thử riêng phiên bản 003

`003_models` dự kiến nối vào revision `002_content`. Khi Hưng bàn giao, đối chiếu đúng mã revision trong tệp 002. Quân giữ cấu hình Alembic và chuỗi 001 → 002 → 003. Chưa chạy lệnh nâng cấp toàn bộ trên Neon khi thiếu hai bản đầu.

Từ `services/ai/`, chạy `python -m pytest tests/test_models_migration.py -q` để thử riêng trên SQLite trong bộ nhớ. CI đặt `AI_TEST_POSTGRES_URL` trỏ tới PostgreSQL 18 tạm, chỉ dùng cơ sở dữ liệu `hqh_ai_test` trên 127.0.0.1. Mỗi bài thử tạo và dọn lược đồ riêng. Kiểm tra cả hai chiều, giữ bảng có sẵn, ngăn hai mô hình cùng hoạt động và từ chối khóa ngoại sai.

Sau khi đủ chuỗi, thử `alembic upgrade 003_models` và `alembic downgrade 002_content` trên cơ sở dữ liệu thử. Hạ phiên bản sẽ xóa năm bảng và dữ liệu trong đó. Khi chỉ cần quay về mô hình trước, dùng lệnh chọn phiên bản ở [registry](../../app/ml/).
