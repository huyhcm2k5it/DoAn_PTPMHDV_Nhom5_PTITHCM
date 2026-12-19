# Kiểm thử AI Service

Chạy `python -m pytest tests -q` từ `services/ai/` trong môi trường đã cài `requirements-dev.txt`. Các bài `test_prepare.py`, `test_split.py`, `test_rules.py` và `test_training.py` kiểm tra [quy trình ngoại tuyến](../training/) bằng dữ liệu mô phỏng. Chúng kiểm tra việc chia tách, nạp lại mô hình và khả năng chạy khi không có tệp kiểm tra. Điểm trên dữ liệu mô phỏng không phải tiêu chí qua CI.

## Trách nhiệm

- **Huy** kiểm tra 8 ý định, trích điều kiện, cập nhật DST, lọc lịch, giá thiếu và phân trang Catalog.
- **Quân** kiểm tra gửi lại tin, xung đột phiên, đổi điều kiện, thẻ cũ, xếp hạng, xác nhận khoa và luồng khi tắt SVM 2. Quân tổng hợp đáp án và lỗi từng lượt.
- **Hưng** kiểm tra encoder, xác thực, FAQ sai cơ sở hoặc hết hạn, quyền dùng phản hồi và giao diện chat. Hưng cùng Quân kiểm tra chuyển sang Web trong [bộ kiểm thử giao diện](../../../apps/web/tests/).

## Bộ 100 hội thoại độc lập

| Loại tình huống                     |   Số ca |
| ----------------------------------- | ------: |
| Thông thường                        |      25 |
| Thiếu dấu hoặc sai chính tả         |      15 |
| Mơ hồ, cần hỏi lại                  |      15 |
| Hỏi chen hoặc đổi ý                 |      20 |
| Ngoài phạm vi                       |      10 |
| Lỗi nguồn, hết chỗ hoặc thẻ hết hạn |      15 |
| **Tổng**                            | **100** |

Cùng bộ này được [chia cho ba người soạn](../data/) theo tỷ lệ 34/33/33. Hai người đối chiếu đầu vào, trạng thái và đáp án trước khi chạy. Khóa luật và ngưỡng trên bộ phát triển riêng. Đo Slot F1 cho từng điều kiện gồm trường, phép so sánh và giá trị. Đo Joint Goal Accuracy (JGA) theo toàn bộ trạng thái mỗi lượt, kể cả khi hỏi chen.

<a id="pr-4"></a>

## Demo đổi điều kiện và hỏi chen

Từ `services/ai/`, chạy trong môi trường ảo. Lệnh thứ hai ghi trạng thái trước và sau mỗi lượt cùng các lịch còn hợp lệ vào `artifacts/demo/turns.jsonl`.

```powershell
python -m pytest tests/test_slots.py tests/test_dst.py tests/test_catalog.py tests/test_filters.py tests/test_search_flow.py -q
python -m pytest tests/test_filters.py::test_replay_boundary_demo_with_real_wire_shapes -q --log-file=artifacts/demo/turns.jsonl --log-file-level=INFO '--log-file-format=%(message)s'
```

Ca 9 lượt dùng ý định gán sẵn để kiểm tra riêng phần trích điều kiện, DST và lọc lịch trước xếp hạng. Mỗi mức giá mô phỏng gắn với một mã dịch vụ riêng. [Ca kiểm thử hợp đồng](test_search_flow.py) dùng một dịch vụ, đối chiếu với [hội thoại chung](../../../contracts/http/ai-examples/conversation.json) và lược đồ Catalog, Appointment. Hai ca này chưa kiểm tra chất lượng nhận diện ý định, FAQ, ghi phiên hay chuyển trang thật.

Dùng dữ liệu **mô phỏng** để kiểm tra riêng phép lọc và thứ tự. Bốn lịch cùng ngày đều còn chỗ.

| Lịch | Giờ   |  Phí giả lập |
| ---- | ----- | -----------: |
| A    | 17:00 | 280.000 đồng |
| B    | 17:15 | 300.000 đồng |
| C    | 17:30 | 280.000 đồng |
| D    | 18:00 | 250.000 đồng |

| Lượt                                      | Kết quả mong đợi                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- |
| “Sau 17 giờ, dưới 300 nghìn, ưu tiên sớm” | C, D. Loại A và B vì chạm đúng hai mốc.                                                        |
| “Cần mang giấy tờ gì?”                    | Trả FAQ còn hiệu lực kèm nguồn. Giữ nguyên ngày, dịch vụ, giờ, phí và ưu tiên.                 |
| “Bỏ giới hạn phí đi”                      | B, C, D. Xóa đúng giá và toán tử, giữ mốc giờ. Thẻ cũ hết hiệu lực.                            |
| “Vì sao chọn giờ này?”                    | Nếu đã xác định thẻ B, giải thích đây là giờ sớm nhất phù hợp. Nếu chưa rõ thẻ, hỏi lại.       |
| “Chọn lịch thứ hai”                       | Kiểm tra lại C lúc 17:30 từ danh sách mới rồi chuyển sang bước 2. Chat không gọi `createHold`. |
| Báo sai, chỉ cho phép xem xét             | Gắn góp ý với đúng tin. Loại mẫu khỏi dữ liệu học.                                             |

Thử thêm “Ưu tiên rẻ nhất” khi còn trần phí (D, C) và sau khi bỏ trần phí (D, C, B). Với “Bỏ cái đó đi”, hỏi rõ điều kiện cần bỏ trước khi thay đổi trạng thái.

**Khi tích hợp thật**, [Catalog](../../catalog/internal/adapters/outbound/postgres/store.go) lấy giá hiệu lực theo mã dịch vụ và thời điểm định giá. [Appointment](../../../mongo/catalog-projection.js) xác định lại giá khi giữ chỗ. Với cùng dịch vụ tại cùng thời điểm định giá, kiểm tra thứ tự giờ và ngưỡng phí trên giá thực. Chỉ so sánh mức phí khác nhau khi có nhiều dịch vụ phù hợp và người dùng cho phép lựa chọn giữa các dịch vụ đó.

## Các ca dễ bỏ sót

- Gửi lại cùng mã và nội dung chỉ tạo một lượt. Đổi nội dung với mã cũ trả `409`. Phản hồi đến muộn không được ghi đè ngữ cảnh mới.
- Tắt SVM 2 vẫn tìm được lịch. Khi bật, người dùng từ chối gợi ý và chọn khoa khác thì chỉ lưu khoa đã xác nhận.
- Kiểm tra bác sĩ ở trang 2, thẻ sai chủ, thẻ hết hạn, thay đổi giá và mất chỗ trước khi chọn. Không tự thay thẻ khác.
- Phân biệt `NO_MATCH` với `DATA_UNAVAILABLE`. Nếu chỉ tra được một phần, nêu rõ phạm vi kết quả. Khi Neon lỗi, giữ đường về bộ lọc thủ công.

Đây là kết quả mong đợi. Xem [ngưỡng và minh chứng nghiệm thu](../docs/NGHIEM_THU.md) trước khi ghi nhận kết quả thực tế.
