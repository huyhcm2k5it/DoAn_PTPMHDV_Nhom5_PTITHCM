# Tìm và xếp hạng lịch khám

Quân phụ trách `search.py` để tìm lịch, Huy phụ trách `filters.py` để loại lịch vi phạm điều kiện bắt buộc. Theo mục 4.4.3 của báo cáo, không đưa lịch thiếu giá lên thẻ. Phân biệt “sau” với “từ” và “dưới” với “không quá”.

Với ưu tiên `earliest`, so giờ rồi đến giá. Với `cheapest`, so giá rồi đến giờ. Khi cả hai cùng bằng nhau, dùng mã lịch để giữ thứ tự ổn định. Nếu người dùng muốn cả hai, nêu chênh lệch để họ chọn. Công thức trọng số trong bản kiến trúc là phương án thử khi người dùng chấp nhận đánh đổi. Phạm vi demo theo báo cáo dùng hai ưu tiên trên.

Quân phụ trách `rank.py` và `handoff.py`. Xếp tối đa ba lịch theo ưu tiên sớm nhất hoặc rẻ nhất. Kiểm tra phiên, mã thẻ, giá và chỗ trống trước khi trả `HANDOFF`. Nếu giá thay đổi, yêu cầu chọn lại. Chat không gọi `createHold`.

## Dữ liệu bàn giao trước khi xếp hạng

Quân xác định ngày, khoa và các dịch vụ đã được người dùng chấp nhận. Chuyển từng phần tử AP-004 qua `AvailableSlot.model_validate(item)`. Dùng cùng thời điểm `now` đã truyền cho CA-003.

```python
from app.reco.filters import AvailableSlot, filter_slots

result = filter_slots(
    slots,
    [AvailableSlot.model_validate(item) for item in items],
    doctors=doctors,
    services=services,
    now=now,
    source_complete=all_pages_received,
)
```

- `matches` giữ nguyên thứ tự đầu vào, chưa giới hạn ba thẻ. Loại lịch đã bắt đầu, hết chỗ, sai ngày theo giờ Việt Nam, sai mã, ngoài ngưỡng giờ hoặc phí. Gộp bản ghi trùng khớp. Nếu cùng mã lịch có dữ liệu mâu thuẫn, bỏ mã đó.
- Nếu AP-004 bị lỗi một phần, truyền `source_complete=False`. Khi thiếu mã liên kết hoặc thiếu giá, bộ lọc cũng đánh dấu `incomplete=True`. Nếu còn lịch phù hợp thì nêu rõ giới hạn kết quả.
- Khi danh sách rỗng, `empty_action` trả `DATA_UNAVAILABLE` nếu thiếu dữ liệu và `NO_MATCH` nếu đã tra đủ. Lỗi toàn nguồn cần xử lý trước khi gọi bộ lọc.

Mỗi `Candidate` có mã lịch, giờ bắt đầu, khoa, bác sĩ, dịch vụ và giá. Quân ghép thêm cơ sở, mã gợi ý và lý do trước khi trả thẻ.
