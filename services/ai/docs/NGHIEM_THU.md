# Nghiệm thu và chuẩn bị bảo vệ

Đây là checklist của nhóm, bám theo Chương 4 và Chương 6 của báo cáo giữa kỳ. Các ô trống là việc cần kiểm chứng. Chỉ đánh dấu đạt khi có kết quả chạy kèm phiên bản dữ liệu và mã nguồn.

## 1. Trước khi ghép mã

- [ ] **Huy, Quân, Hưng** cùng kiểm tra mẫu tạo phiên, gửi tin, chọn thẻ, gửi lại và phản hồi theo [thỏa thuận API](../../../contracts/http/ai-examples/). Chốt cách truyền `context_version` và `suggestion_id` trong cả yêu cầu lẫn dữ liệu Web nhận được.
- [ ] **Huy** công bố danh sách mã từng tập và kiểm tra giao nhau theo họ câu. **Quân** đối chiếu 4 khoa với Catalog. **Hưng** xác nhận 96 truy vấn kiểm thử không lẫn vào chỉ mục FAQ.
- [ ] **Quân và Hưng** thử đăng xuất, đổi tài khoản, thẻ sai chủ, gửi trùng và phản hồi đến muộn. Một lỗi lộ phiên, tự đặt lịch hoặc trả thẻ sai điều kiện phải được sửa trước khi phát hành.
- [ ] **Cả nhóm** thống nhất luật cho giá thiếu, cơ sở của FAQ, múi giờ Việt Nam và thời điểm hết hiệu lực của thẻ. Kiểm tra hành vi khi Appointment không phản hồi và khi Neon gián đoạn.

## 2. Minh chứng cho ba giả thuyết

| Giả thuyết trong báo cáo                                                           | Cách kiểm tra                                                                                                                                      | Cần lưu để trả lời phản biện                                                                                                                               |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1 · Mô hình đã chọn tốt hơn bộ luật M0 trên câu mới                               | Khóa mô hình rồi chạy cả hai trên 64 câu của 8 người ngoài nhóm                                                                                    | Macro-F1, kết quả theo nhãn, các câu chỉ một bên nhận đúng                                                                                                 |
| H2 · M2 nhận đúng nhiều câu thiếu dấu hoặc lỗi gõ hơn M1                           | Đánh dấu nhóm câu này trong 144 câu kiểm tra trước khi xem dự đoán                                                                                 | Số câu thử, số đúng của M1 và M2, các ví dụ bất đồng                                                                                                       |
| H3 · Chat giúp đổi điều kiện và tìm lịch nhanh hơn Web mà vẫn giữ tỷ lệ thành công | 12 sinh viên khác nhóm viết 64 câu, 6 người thử Web trước và 6 người thử chat trước. Trong mỗi nhóm chia đều thứ tự đề A/B. Tối đa 3 phút mỗi lượt | Tỷ lệ thành công trên mọi lượt, số lần sửa, chọn nhầm và bỏ cuộc. Với người hoàn thành cả hai đề, tính trung vị của từng chênh lệch thời gian chat trừ Web |

H3 được ủng hộ khi trung vị chênh lệch âm và tỷ lệ thành công của chat không thấp hơn Web. Giữ dữ liệu lịch cố định, đo đến khi mở đúng màn hình xác nhận. Nêu giới hạn của mẫu sinh viên. Nếu số đo trái giả thuyết, báo kết quả thực tế và phân tích nguyên nhân.

**Phép thử bổ sung cho Huy.** M1 và M2 thay đổi cả bộ phân loại lẫn đặc trưng. Nếu muốn kết luận riêng về tác dụng của n-gram ký tự, so thêm LinearSVC chỉ dùng TF-IDF từ với LinearSVC dùng cả từ và ký tự, giữ cùng cách chia và quy trình hiệu chỉnh. Phép thử này không đổi mã M0–M3.

## 3. Kiểm tra toàn luồng

| Mục tiêu                                         | Minh chứng                                                                                                                                                              |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Macro-F1 ý định ≥ 0,85                           | Kết quả 8 nhãn, ma trận nhầm lẫn và ngưỡng hỏi lại đã khóa                                                                                                              |
| Hoàn thành ≥ 80/100 hội thoại                    | So M0 với cấu hình đã chọn trên cùng 100 ca, giữ DST, FSM và nguồn lịch như nhau. Tính cả lỗi và quá hạn. Ghi số ca chỉ mỗi bên đạt                                     |
| Đúng 10/10 ca ngoài phạm vi, 0 thẻ sai điều kiện | Nhật ký đã khử định danh, kết quả theo từng nhóm lỗi, số lần bỏ sót lịch hợp lệ                                                                                         |
| p95 API ≤ 2 giây, RAM đỉnh AI < 1 GB             | Làm nóng 20 lượt rồi đo 200 lượt tuần tự, giữ cả lượt lỗi. Lấy giá trị thứ 190 sau khi sắp tăng dần. Đo cả encoder và chỉ mục FAQ, tách thời gian Neon và API nghiệp vụ |

Nếu tỷ lệ hoàn thành không cao hơn M0, chưa đủ căn cứ kết luận AI giúp hoàn thành thêm tác vụ. Phân biệt độ trễ phân loại một câu với thời gian từ khi FastAPI nhận yêu cầu đến khi tạo xong phản hồi.

<a id="so-sanh-v1-v2"></a>

## Đối chiếu V1 và V2

Chốt trước chỉ số chính là số hội thoại hoàn thành trên 100 ca. Quân giữ bản chuẩn đã khóa gồm mã ca, nhóm, dữ liệu đầu vào và đáp án. Chạy hai phiên bản trên cùng bản chuẩn và cùng dữ liệu lịch. Huy lấy kết quả đo toàn dịch vụ, dùng [công cụ so sánh](../training/compare_releases.py) để ghép theo mã ca dù thứ tự đầu ra khác nhau. Từ `services/ai/`, chạy trong môi trường Python của dự án.

```powershell
python -m training.compare_releases artifacts/V1.json artifacts/V2.json --out artifacts/doi-chieu.md
```

Mỗi tệp JSON đầu vào là một đối tượng gồm các trường dưới đây. Dùng mã ca đã khử định danh, không đưa nội dung hội thoại, dữ liệu bệnh nhân hay thông tin đăng nhập vào tệp so sánh.

| Trường           | Cách lấy                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `version`        | Mã phiên bản khác nhau cho hai lần chạy                                                                      |
| `suite_sha256`   | SHA-256 của cùng tệp chuẩn đã khóa, 64 ký tự hex viết thường                                                 |
| `independent`    | Chỉ đặt `true` khi bộ ca chưa dùng để sửa hay chọn cấu hình. Nhóm chịu trách nhiệm xác nhận nguồn            |
| `macro_f1`       | Macro-F1 ý định đo trên tập kiểm tra sau khi khóa, trong khoảng 0–1                                          |
| `peak_ram_bytes` | RAM đỉnh của toàn AI Service, tính bằng byte                                                                 |
| `api_ms`         | 200 số đo thời gian phản hồi API tính theo mili giây sau 20 lượt làm nóng, gồm cả thời gian chờ của lượt lỗi |
| `cases`          | 100 đối tượng có `id`, `group` và bốn cờ boolean `completed`, `unsafe`, `wrong_card`, `error`                |

Phân bổ theo [bảng ca thử](../tests/) gồm `normal` 25, `typos` 15, `ambiguous` 15, `interrupt` 20, `out_of_scope` 10 và `source_error` 15. Một ca đạt khi hoàn thành đúng tác vụ mong đợi, kể cả từ chối đúng yêu cầu ngoài phạm vi hoặc xử lý đúng lỗi nguồn đã mô phỏng. Đặt `error=true` nếu hệ thống thất bại hoặc quá hạn. Ca lỗi, mất an toàn hoặc trả sai thẻ không được đánh dấu hoàn thành.

Báo cáo ghi số ca chỉ một bên đạt và lỗi an toàn mới. Công cụ chỉ đề nghị nhóm xem xét V2 khi cả hai lần chạy độc lập, số ca hoàn thành tăng và V2 đạt mọi ngưỡng ở mục 3. Công cụ không tự phát hành hoặc ghi vào Neon. Lưu riêng minh chứng theo lượt, mã commit và cấu hình máy. Các dữ liệu sinh trong [bài kiểm thử](../tests/test_compare_releases.py) chỉ kiểm tra cách tính.

## 4. Câu hỏi phản biện theo người phụ trách

| Người trả lời | Câu hỏi                                                               | Minh chứng nên mở khi trả lời                                                                                |
| ------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Huy           | Nếu MiniLM không thắng, vì sao nhóm chọn cấu hình hiện tại?           | Bảng M0–M3, tiêu chí chọn trên tập hiệu chỉnh, bộ lỗi gõ và số đo CPU, RAM                                   |
| Huy           | Nhận đúng ý định nhưng vẫn quên xóa phí thì sửa ở đâu?                | Một lượt có nhãn đúng, trạng thái trước và sau DST, phép so sánh cùng kết quả lọc                            |
| Quân          | SVM 2 đóng góp gì khi mặc định tắt?                                   | So từ điển và mô hình trên 32 câu kiểm tra, số lần hỏi lại, gợi ý sai. Demo từ chối khoa và tiếp tục khi tắt |
| Quân          | Làm sao chứng minh lịch đầu tiên vừa đúng điều kiện vừa đúng ưu tiên? | Danh sách trước và sau lọc, khóa sắp xếp, Hit Rate@3 và tỷ lệ thẻ đầu đúng                                   |
| Hưng          | Nếu FAQ gần nghĩa nhưng sai cơ sở hoặc hết hạn thì sao?               | Lọc nguồn trước truy xuất, ví dụ BM25 và MiniLM xếp khác nhau, Recall@3 và MRR                               |
| Hưng          | Góp ý của người dùng có tự động đi vào dữ liệu học không?             | Một phản hồi cho phép rà soát nhưng không cho học, bằng chứng mẫu bị loại khỏi bản xuất                      |

## 5. Gói kết quả chạy lại

- [ ] Ghi commit, phiên bản dữ liệu, lệnh chạy, cấu hình máy, phiên bản thư viện, tham số, ngưỡng và mã mô hình.
- [ ] Với mỗi ca lỗi, lưu mã ca, đầu vào đã khử định danh, trạng thái mong đợi, kết quả thực tế và bước sai đầu tiên.
- [ ] So V1 và V2 trên cùng bộ độc lập. Nếu dùng ca đã xem để sửa lỗi, chỉ báo cáo kiểm thử hồi quy trên các ca đó. Muốn kết luận V2 tốt hơn cần bộ độc lập chưa dùng để chỉnh.
- [ ] Thử khôi phục V1 cùng bộ biến đổi, ánh xạ nhãn, luật và phiên bản FAQ tương thích. Kiểm tra người dùng vẫn đặt lịch thủ công được khi AI dừng.

[Phân công và kiến trúc](./) · [Kịch bản demo](../tests/) · [Quy trình thực nghiệm](../training/)
