# Tra cứu câu hỏi thường gặp

Hưng phụ trách `faq.py`. Chỉ tìm trong nội dung đã duyệt, đúng cơ sở và còn hiệu lực. Trả câu trả lời kèm nguồn hoặc hỏi lại nếu thiếu căn cứ.

So sánh BM25 với độ tương đồng cosine của vector MiniLM trên cùng 48 mục và 96 truy vấn đánh giá. Đo Recall@3, MRR và thời gian truy xuất. Mỗi truy vấn có một mã FAQ đúng. Không đưa câu kiểm tra vào chỉ mục. Xem [cách chia dữ liệu](../../data/).
