# Dữ liệu và phân công kiểm tra chéo

Các số lượng dưới đây là kế hoạch thu thập của nhóm. Mỗi người đóng góp cho cả ba bài toán và chịu trách nhiệm tổng hợp một bộ dữ liệu.

| Dữ liệu                                    | Huy | Quân | Hưng | Tổng |
| ------------------------------------------ | --: | ---: | ---: | ---: |
| Câu ý định, 40 câu mỗi nhãn mỗi người      | 320 |  320 |  320 |  960 |
| Câu chuyên khoa, tách riêng khỏi bộ ý định |  52 |   56 |   52 |  160 |
| Mục FAQ có nguồn và thời hạn hiệu lực      |  16 |   16 |   16 |   48 |
| Truy vấn đánh giá FAQ, 2 câu mỗi mục       |  32 |   32 |   32 |   96 |
| Hội thoại có đáp án từng lượt              |  34 |   33 |   33 |  100 |

## Gán nhãn ý định

Chọn một tác vụ chính cho mỗi lượt. Nếu không rõ ý định, đánh dấu để hai người rà lại. Tách lời chào, câu ngoài phạm vi, câu cần ngữ cảnh nhưng không đủ thông tin và câu có hai tác vụ chưa rõ thứ tự khỏi tập phân loại 8 nhãn. Đánh giá chúng bằng các ca hỏi lại và điều phối.

| Nhãn             | Ranh giới                                            | Ví dụ                       |
| ---------------- | ---------------------------------------------------- | --------------------------- |
| `ASK_SERVICE`    | Hỏi có dịch vụ, khoa hoặc bác sĩ nào                 | Có khám nhi không?          |
| `ASK_PRICE`      | Hỏi số tiền, mức thu hoặc phụ phí                    | Khám nhi phí bao nhiêu?     |
| `ASK_LOCATION`   | Hỏi địa chỉ, tầng, phòng, đường đi                   | Khám nhi ở tầng mấy?        |
| `ASK_PROCEDURE`  | Hỏi cách làm, thủ tục hoặc giấy tờ                   | Cần gì để tạo hồ sơ cho bé? |
| `FIND_SLOT`      | Muốn tra giờ trống, có thể kèm điều kiện phí         | Giờ nào khám nhi dưới 300k? |
| `UPDATE_REQUEST` | Thêm, sửa hoặc bỏ một điều kiện của lượt tìm đang có | Tăng trần lên 350k đi       |
| `SELECT_OPTION`  | Chọn một thẻ trong các gợi ý còn hiệu lực            | Chọn suất thứ hai           |
| `STOP_OR_RESET`  | Dừng tìm hoặc xóa toàn bộ ngữ cảnh tìm               | Tìm lại từ đầu              |

Ví dụ, “ưu tiên rẻ nhất” đổi thứ tự, còn “lấy luôn lịch rẻ nhất trong ba cái trên” chọn một thẻ. “Dừng tìm” không hủy cuộc hẹn đã đặt. Xử lý yêu cầu giải thích thẻ bằng ngữ cảnh của FSM.

Mỗi tệp ý định là CSV UTF-8 với tiêu đề `id,text,intent,group_id,source`. Dùng mã mẫu duy nhất. Câu gốc và mọi biến thể gõ sai, bỏ dấu hay diễn đạt lại dùng chung `group_id` kể cả khi đến từ hai tệp. Cột `source` mô tả nguồn thật. Xem [bản nháp của Huy](drafts/) trước khi rà soát chéo.

## Gộp dữ liệu

Chạy từ `services/ai/` bằng Python trong môi trường ảo. Chế độ thử dùng [320 câu nháp](drafts/huy.csv) và [640 câu mô phỏng](demo/supplement.csv) do AI soạn. Cả hai đều chưa được duyệt. Không quy 640 câu này cho Quân hoặc Hưng và không dùng kết quả thử để báo cáo chất lượng cuối kỳ.

```powershell
python -m training.prepare --demo
```

Khi nhóm có đủ các tệp đã rà soát, dùng `python -m training.prepare --inputs huy.csv quan.csv hung.csv` với đường dẫn thực. Giữ đúng nguồn, không đổi nhãn nguồn mẫu để vượt kiểm tra. Nếu thiếu dữ liệu, chương trình dừng thay vì tự thêm mẫu. Đầu ra cục bộ là `artifacts/demo/intents.csv` hoặc `artifacts/team/intents.csv`.

Chuẩn hóa Unicode NFC, chữ thường và khoảng trắng. Nếu trùng mã, trùng câu, sai nhãn hoặc hai biến thể chỉ khác dấu bị xếp vào hai họ khác nhau, chương trình báo lỗi để nhóm rà soát và sửa tại nguồn. Việc phát hiện các câu đồng nghĩa hoặc chỉ khác một vài từ vẫn cần người kiểm tra.

## Khóa cách chia tập ý định

Sau khi gộp, chạy `python -m training.split --demo` cho lần thử hoặc `python -m training.split` cho dữ liệu nhóm. Mặc định dùng seed 42. Mỗi nhãn có 84 câu học, 18 câu hiệu chỉnh và 18 câu kiểm tra. Nếu không thể chia đủ số lượng mà giữ nguyên họ, chương trình dừng để rà soát.

Thư mục tương ứng chứa `train.csv`, `validation.csv`, `test.csv` và `split.json` với mã mẫu, số lượng từng nhãn, seed và SHA-256. Giữ bản chia đã khóa cho M0–M3. Có thể chuyển `test.csv` sang nơi lưu riêng trước khi huấn luyện. Nếu dữ liệu thay đổi, tạo phiên bản mới và chia lại trước khi so sánh.

## Cách chia từng bộ

- **Huy · `intents.csv`** — 8 ý định × 120 câu. Mục tiêu 672 câu huấn luyện, 144 câu hiệu chỉnh và 144 câu kiểm tra. Tám nhãn là `ASK_SERVICE`, `ASK_PRICE`, `ASK_LOCATION`, `ASK_PROCEDURE`, `FIND_SLOT`, `UPDATE_REQUEST`, `SELECT_OPTION` và `STOP_OR_RESET`. Kiểm tra riêng câu ngoài phạm vi.
- **Quân · `specialties.csv`** — 4 khoa × 10 họ câu × 4 cách diễn đạt. Huy, Quân và Hưng lần lượt viết 13, 14 và 13 họ. Mỗi khoa chia 7 họ để học, 1 để hiệu chỉnh và 2 để kiểm tra, tổng cộng **112 / 16 / 32** câu. Quân chốt nhãn theo Catalog, Huy xác minh mã khoa, Hưng rà câu trùng. Chỉ dùng tên dịch vụ hoặc cách gọi chuyên khoa.
- **Hưng · `faq.json`** — 48 mục đã duyệt, có cơ sở áp dụng, nguồn và thời hạn hiệu lực. Lưu riêng 96 truy vấn cùng mã FAQ đúng. Không đưa các truy vấn đánh giá vào chỉ mục hoặc dùng chúng để chọn ngưỡng.
- **Quân · [100 hội thoại](../tests/)** — Huy soạn ca nhận diện và lọc lịch, Quân soạn ca đổi ý và chọn lịch, Hưng soạn ca FAQ, hỏi chen và phản hồi. Quân giữ bộ đáp án. Mỗi ca có điều kiện ban đầu, chuỗi tin, trạng thái và kết quả mong đợi từng lượt.

Ngoài 144 câu kiểm tra ý định, dự kiến mời 8 người ngoài nhóm viết **64 câu mới**, mỗi người một câu cho từng nhãn và không xem mẫu. Hai thành viên đối chiếu nhãn, thay câu trùng họ trước khi khóa. Báo cáo kết quả bộ này riêng.

## Kiểm tra trước khi chia

1. Gắn mã mẫu, nguồn, nhãn, mã họ câu và phiên bản dữ liệu. Khử định danh và loại trùng.
2. Quân rà phần của Huy, Hưng rà phần của Quân, Huy rà phần của Hưng. Người thứ ba phân xử khi hai người bất đồng.
3. Đặt mọi biến thể của một câu gốc vào cùng tập, kể cả bản thiếu dấu hoặc sai chính tả. Lưu danh sách mã theo tập và số lượng thực tế từng nhãn để chạy lại [thực nghiệm](../training/).

Chỉ dùng phản hồi khi có quyền huấn luyện riêng, đã khử định danh và duyệt nhãn. Không đưa dữ liệu bệnh nhân thật, hội thoại thô hay bí mật kết nối lên GitHub.
