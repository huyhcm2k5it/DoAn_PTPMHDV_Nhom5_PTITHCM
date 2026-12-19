# Bộ mã hóa và phiên bản mô hình

Hưng phụ trách `encoder.py`. M3 của Huy, SVM 2 của Quân và truy xuất FAQ của Hưng dùng chung một bản `paraphrase-multilingual-MiniLM-L12-v2` trên CPU. `encode(texts)` trả mảng N × 384 theo thứ tự đầu vào, chuẩn hóa L2 từng vector. Giữ nguyên trọng số MiniLM.

Chỉ dùng lại vector khi văn bản, cách chuẩn hóa và phiên bản encoder đều khớp. Nếu thay encoder, Hưng tạo lại chỉ mục FAQ và báo Huy, Quân tạo lại vector liên quan trước khi đánh giá.

Huy phụ trách `registry.py`. Lưu phiên bản, bộ biến đổi, ánh xạ nhãn, ngưỡng và chỉ số đo được. Khi phục vụ, chỉ nạp cấu hình phân loại ý định đã chọn. Giữ khả năng khôi phục phiên bản trước.

## Phát hành sau khi ghép đủ các mô-đun

Chạy trong `services/ai/` với môi trường Python của nhóm. Cần có chuỗi migration 001–003, biến môi trường `DATABASE_URL` trỏ đến `ai_db` qua TLS và [bản chạy nhóm đã khóa](../../training/#pr-3). Không dùng bộ `demo`. Các tên sau minh họa cách đặt phiên bản. Thay đúng mã luật, FAQ và encoder đã được xác minh khi đo.

```powershell
python -m app.ml.release publish V1 --dataset D1 --rules rules1 --faq faq1 --encoder enc1
python -m app.ml.release activate V1 --rules rules1 --faq faq1 --encoder enc1
```

1. `publish` kiểm tra dữ liệu, cách chia, lựa chọn, ngưỡng và tệp mô hình. Lệnh ghi mã mẫu, nguồn, nhãn, họ và phần chia vào database. Chỉ lưu bộ phân loại đã chọn cùng báo cáo và các tệp kiểm chứng trong `artifacts/releases/V1`. Giữ riêng thư mục học và chỉ nạp joblib từ nguồn tin cậy. Nếu lần ghi database bị gián đoạn, đối chiếu thư mục với bản ghi trước khi phát hành lại.
2. `activate` xác minh gói và phiên bản phụ thuộc trước khi chuyển cờ hoạt động trong một giao dịch. Tại thời điểm khởi động, cấu hình `AI_RULES_VERSION`, `AI_FAQ_VERSION` và `AI_ENCODER_VERSION` tương ứng. Dùng `AI_RELEASE_DIR` khi thư mục phát hành nằm ngoài đường dẫn mặc định. FastAPI nạp mô hình một lần vào `app.state.intent_model`. Sau khi chuyển bản cần khởi động lại các tiến trình phục vụ và kiểm tra readiness.
3. Giữ nguyên V1 khi tạo V2. Để quay lại V1, khôi phục mã luật và kho FAQ tương thích, rồi chạy `python -m app.ml.release rollback V1 --rules rules1 --faq faq1 --encoder enc1` và khởi động lại. Lệnh kiểm tra mã phiên bản người vận hành cung cấp. Việc phục hồi nội dung FAQ và mã nguồn dùng bản phát hành của nhóm.

Lần thử trong [test_registry.py](../../tests/test_registry.py) dùng mô hình và dữ liệu thử cục bộ để kiểm tra V1 → V2 → V1, đối chiếu dự đoán và chặn gói sai mã kiểm tra. Chưa có V1 hoặc V2 được phát hành thực tế.
