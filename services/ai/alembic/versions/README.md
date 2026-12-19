# Lược đồ PostgreSQL của AI Service

Chuỗi Alembic hiện tại có một đầu cuối `001 → 001a → 003_models` và chín bảng nghiệp vụ.

1. Quân · `001_chat.py` tạo `chat_sessions`, `chat_session_slots`, `chat_messages` và `chat_suggestions`.
2. Quân · `001a_dialogue.py` thêm cột JSONB `dialogue_context` vào `chat_session_slots`. Hạ về `001` sẽ mất dữ liệu trong cột này.
3. Huy · `003_models.py` tạo `dataset_versions`, `dataset_samples`, `model_versions`, `model_parameters` và `model_metrics`. Các khóa ngoại chỉ tham chiếu bảng của nhóm này.

Phần nội dung của Hưng chưa có trên develop. Khi bổ sung `002_content` cho `faq_entries`, `faq_versions`, `faq_variants`, `chat_feedback` và `feedback_reviews`, đặt `down_revision` theo đầu cuối hiện hành (`003_models` nếu chưa có bản mới). Alembic đi theo quan hệ này, không theo số thứ tự tên tệp. Giữ nguyên lịch sử của các bản đã áp dụng.

## Kiểm thử

Từ `services/ai/`, dùng `python -m alembic heads` và `python -m alembic history` để kiểm tra chuỗi. Đặt `AI_TEST_DATABASE_URL` cho PostgreSQL thử để chạy `python -m pytest tests/test_migration.py -q`. Mỗi ca dùng một schema riêng. Kiểm tra cả nâng lên head, hạ về 001a và giữ dữ liệu chat.

Từ `services/ai/`, chạy `python -m pytest tests/test_models_migration.py -q` để thử riêng trên SQLite trong bộ nhớ. CI đặt `AI_TEST_POSTGRES_URL` trỏ tới PostgreSQL 18 tạm, chỉ dùng cơ sở dữ liệu `hqh_ai_test` trên 127.0.0.1. Mỗi bài thử tạo và dọn lược đồ riêng. Kiểm tra cả hai chiều, giữ bảng có sẵn, ngăn hai mô hình cùng hoạt động và từ chối khóa ngoại sai.

Chỉ thử hạ phiên bản trên cơ sở dữ liệu dùng cho kiểm thử. Hạ từ `003_models` về `001a` xóa năm bảng mô hình và dữ liệu trong đó. Khi chỉ cần quay về mô hình trước, dùng lệnh chọn phiên bản ở [registry](../../app/ml/).
