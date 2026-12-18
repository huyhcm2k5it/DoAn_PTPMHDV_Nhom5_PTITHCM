# Bộ mã hóa và phiên bản mô hình

Hưng phụ trách `encoder.py`. Các tác vụ sử dụng MiniLM dùng chung một bản `paraphrase-multilingual-MiniLM-L12-v2` trên CPU. Mỗi câu tạo một vector 384 chiều, chuẩn hóa L2.

Huy phụ trách `registry.py`. Lưu phiên bản, bộ biến đổi, ánh xạ nhãn, ngưỡng và chỉ số đo được. Khi phục vụ, chỉ nạp cấu hình phân loại ý định đã chọn. Giữ khả năng khôi phục phiên bản trước.
