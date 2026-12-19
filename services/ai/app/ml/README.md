# Bộ mã hóa và phiên bản mô hình

Hưng phụ trách `encoder.py`. M3 của Huy, SVM 2 của Quân và truy xuất FAQ của Hưng dùng chung một bản `paraphrase-multilingual-MiniLM-L12-v2` trên CPU. `encode(texts)` trả mảng N × 384 theo thứ tự đầu vào, chuẩn hóa L2 từng vector. Giữ nguyên trọng số MiniLM.

Chỉ dùng lại vector khi văn bản, cách chuẩn hóa và phiên bản encoder đều khớp. Nếu thay encoder, Hưng tạo lại chỉ mục FAQ và báo Huy, Quân tạo lại vector liên quan trước khi đánh giá.

Huy phụ trách `registry.py`. Lưu phiên bản, bộ biến đổi, ánh xạ nhãn, ngưỡng và chỉ số đo được. Khi phục vụ, chỉ nạp cấu hình phân loại ý định đã chọn. Giữ khả năng khôi phục phiên bản trước.
