# Huấn luyện và đánh giá ngoại tuyến

## Chạy lại PR 2 trên CPU

Từ `services/ai/`, dùng Python 3.13 trong [môi trường ảo](../README.md#chay-fastapi). Nếu đã tạo môi trường từ PR 1, cài lại các thư viện dev để có scikit-learn. Chưa cần tải MiniLM hay kết nối Neon.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m training.prepare --demo
.\.venv\Scripts\python.exe -m training.split --demo
.\.venv\Scripts\python.exe -m training.train_intent --demo
```

Ở chế độ nhóm, thay bước gộp bằng `python -m training.prepare --inputs huy.csv quan.csv hung.csv` trong môi trường đã kích hoạt, sau đó bỏ `--demo` khỏi hai lệnh còn lại. Xem [quy tắc dữ liệu](../data/). Mỗi lần chạy ghi vào `artifacts/demo/` hoặc `artifacts/team/` và thay thế kết quả trước trong cùng chế độ. Lưu riêng các phiên bản cần đối chiếu.

- `split.json` ghi mã mẫu và dấu kiểm tra dữ liệu. Bước huấn luyện kiểm tra SHA-256 của dữ liệu đầu vào, tập học và tập hiệu chỉnh. Không dùng `test.csv` để chấm hay chọn mô hình trong PR 2.
- `M1.joblib` và `M2.joblib` lưu cả bộ biến đổi và bộ phân loại. M0 là luật cố định. Các tệp sinh ra chỉ lưu cục bộ. Dùng lại mô hình do nhóm tự tạo từ nguồn tin cậy.
- `validation.json` ghi phiên bản, mã dữ liệu, điểm và dự đoán theo mã câu trên tập hiệu chỉnh. Khi đổi dữ liệu, cần chạy lại cả ba bước.

### Kết quả chạy thử trên dữ liệu mô phỏng

Toàn bộ 960 câu đều do AI soạn để thử quy trình. Trong đó 320 câu là bản nháp cho Huy và 640 câu là dữ liệu bổ sung tạm thời. Chưa dùng các bản nháp này làm kết quả nghiệm thu. Lần chạy dùng Python 3.13.2, scikit-learn 1.8.0, seed 42, 672 câu học và 144 câu hiệu chỉnh. SHA-256 của CSV sau chuẩn hóa bắt đầu bằng `a31a9c20b868`.

| Cấu hình                                                      | Đúng / 144 | Accuracy | Macro-F1 |
| ------------------------------------------------------------- | ---------: | -------: | -------: |
| M0 · Luật từ khóa                                             |         69 |   47,92% |   0,5528 |
| M1 · TF-IDF từ 1–2, MultinomialNB với α = 1                   |        116 |   80,56% |   0,8080 |
| M2 · TF-IDF từ 1–2 và ký tự 3–5 trong từ, LinearSVC với C = 1 |        118 |   81,94% |   0,8181 |

M0 không khớp luật 48 lần, tính cả 48 vào số câu sai. M2 đúng riêng 8 câu, M1 đúng riêng 6 câu. Chênh lệch ròng chỉ 2 câu. M2 còn nhầm 3 yêu cầu sửa điều kiện thành hỏi giá và 3 câu tìm lịch thành hỏi dịch vụ. M1 và M2 khác cả đặc trưng lẫn thuật toán. Cần phép thử [tách ảnh hưởng của ký tự](../docs/NGHIEM_THU.md) trước khi quy chênh lệch cho n-gram ký tự. Chưa chọn mô hình triển khai.

### Việc còn lại trước khi đánh giá chính thức

- [ ] Nhóm rà soát nhãn, nguồn, trùng họ và thay dữ liệu mô phỏng bằng các phần đóng góp thật.
- [ ] Chạy lại cách chia đã thống nhất, lưu phiên bản bộ dữ liệu nhóm và so sánh với M3 ở giai đoạn 3.
- [ ] Hiệu chỉnh cấu hình, khóa lựa chọn rồi mới đo kết quả kiểm tra độc lập.

## Huy · Nhận diện ý định (SVM 1)

M0 là bộ luật đối chứng. M1–M3 là ba cấu hình thử nghiệm của cùng bài toán 8 ý định. **M2 và SVM 2 là hai khái niệm khác nhau.** SVM 2 của Quân dự đoán khoa trên bộ dữ liệu riêng.

| Mã  | Phương pháp                                                     | Điểm cần kiểm chứng                                      |
| --- | --------------------------------------------------------------- | -------------------------------------------------------- |
| M0  | Dò từ khóa, ưu tiên cụm dài nhất rồi theo thứ tự luật cố định   | Nếu không khớp thì hỏi lại và tính sai khi chấm Accuracy |
| M1  | TF-IDF từ và cụm từ + Multinomial Naive Bayes (`MultinomialNB`) | Mốc học máy cơ bản, hiệu chỉnh n-gram và hệ số làm trơn  |
| M2  | TF-IDF từ và ký tự + LinearSVC                                  | Đánh giá lỗi gõ và câu thiếu dấu, hiệu chỉnh C           |
| M3  | MiniLM cố định + LinearSVC                                      | Đánh giá câu diễn đạt lại và chi phí mã hóa trên CPU     |

Huy phụ trách `split.py`, `train_intent.py` và `eval_intent.py`. Dùng cùng [cách chia theo họ câu](../data/). Chỉ học từ vựng và trọng số TF-IDF trên tập huấn luyện. M3 dùng [encoder của Hưng](../app/ml/) và chỉ huấn luyện bộ phân loại.

1. Hiệu chỉnh tham số và ngưỡng hỏi lại riêng cho từng cấu hình. Điểm quyết định của SVM không phải xác suất. Thử cả câu mơ hồ và ghi số lần trả lời sai, hỏi lại đúng hoặc hỏi lại thừa.
2. Trên bộ ca phát triển, loại cấu hình vi phạm điều kiện an toàn, p95 API vượt 2 giây hoặc RAM đỉnh của AI từ 1 GB trở lên. Trong M1–M3 còn lại, chọn Macro-F1 cao nhất trên tập hiệu chỉnh. Nếu hòa, ưu tiên p95 thấp hơn rồi RAM thấp hơn.
3. Khóa lựa chọn trước khi mở tập kiểm tra. Báo cáo M0–M3 trên cùng 144 câu bằng Accuracy, Macro-Precision, Macro-Recall, Macro-F1, F1 từng nhãn và ma trận nhầm lẫn. Báo riêng số câu thiếu dấu hoặc lỗi gõ và kết quả trên 64 câu ngoài nhóm.
4. Đo riêng thời gian nạp, tạo đặc trưng, huấn luyện và đánh giá trên cùng CPU. Chạy ba lần, báo trung vị. Với M3, tách lần đầu và lần dùng lại vector. Lưu cấu hình máy, phiên bản thư viện, mã chia tập, tham số, ngưỡng và phiên bản mô hình.

## Quân · Gợi ý chuyên khoa (SVM 2)

`train_specialty.py` và `eval_specialty.py` so sánh **từ điển tên khoa** với **MiniLM + LinearSVC** trên 4 khoa. Dùng 112 câu học, 16 câu hiệu chỉnh và 32 câu kiểm tra. Báo Macro-F1, số mẫu mỗi khoa, tỷ lệ hỏi lại và số gợi ý sai. Kiểm tra trường hợp từ chối gợi ý. Chạy đánh giá riêng dù tính năng trên Web mặc định tắt.

## Hưng · Truy xuất FAQ

`index_faq.py` và `eval_faq.py` so sánh **BM25** với **MiniLM + cosine** trên cùng 48 FAQ và 96 truy vấn độc lập. Báo Recall@3, MRR và thời gian truy xuất. Phân tích trường hợp hai cách xếp hạng khác nhau, câu thiếu căn cứ và FAQ hết hạn. `review_feedback.py` chỉ xuất mẫu đủ quyền và đã duyệt.

## Phiên bản tích hợp

V1 dùng cấu hình đã chọn. Với V2, xác định bước sai trước khi sửa nhãn, luật, FAQ hoặc mô hình. Chạy lại ca lỗi để kiểm tra hồi quy. Chỉ kết luận có cải thiện khi so V1 và V2 trên cùng bộ độc lập chưa dùng để sửa. Giữ V1 nếu chưa đủ bằng chứng hoặc V2 phát sinh lỗi an toàn. Xem [kế hoạch nghiệm thu](../docs/NGHIEM_THU.md).
