# Các phiên bản lược đồ dự kiến

Hai bản đầu của Quân đã có trong repo. Các bản 002 và 003 dự kiến bổ sung 10 bảng còn lại.

1. Quân · `001_chat.py` — `chat_sessions`, `chat_session_slots`, `chat_messages`, `chat_suggestions`.
2. Quân · `001a_dialogue.py` sau `001` thêm cột JSONB `dialogue_context` vào `chat_session_slots`. Nâng đến `001a` trước khi chạy hội thoại. Hạ về `001` sẽ mất dữ liệu trong cột này.
3. Hưng · `002_content.py` với `down_revision = "001a"` — `faq_entries`, `faq_versions`, `faq_variants`, `chat_feedback`, `feedback_reviews`.
4. Huy · `003_models.py` — `dataset_versions`, `dataset_samples`, `model_versions`, `model_parameters`, `model_metrics`.
