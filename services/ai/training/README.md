# Huấn luyện và đánh giá ngoại tuyến

- Huy so sánh M1 (TF-IDF và Naive Bayes), M2 (TF-IDF từ và ký tự với LinearSVC), M3 (MiniLM và LinearSVC). Chia theo họ câu với mục tiêu 672 câu huấn luyện, 144 câu hiệu chỉnh và 144 câu kiểm tra.
- Quân đánh giá riêng SVM 2 với đối chứng từ điển chuyên khoa. Đo Macro-F1, tỷ lệ hỏi lại và số gợi ý sai.
- Hưng lập chỉ mục FAQ, so sánh BM25 và MiniLM bằng Recall@3 và MRR, rà soát phản hồi được phép sử dụng.

Khóa ngưỡng trước khi đo trên tập kiểm tra. So sánh V1 và V2 trên cùng bộ ca độc lập. Chỉ dùng phản hồi đã được cho phép, duyệt và khử định danh.
