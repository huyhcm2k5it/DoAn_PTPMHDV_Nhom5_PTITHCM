# Kết nối dịch vụ nghiệp vụ

- Huy phụ trách `catalog.py` để lấy khoa, bác sĩ, dịch vụ và giá qua CA-001 đến CA-003. Cần đọc đủ các trang và giữ giá trị thiếu khi chưa có giá.
- Quân phụ trách `appointment.py` để lấy giờ trống qua AP-004 theo `doctorId`, `serviceId` và `date`. Giới hạn số truy vấn đồng thời. Phân biệt lỗi kết nối với kết quả hết chỗ và nêu rõ nếu mới tra được một phần.

Đọc giá từ `price.amountVnd` khi có [giá dịch vụ](../../../../contracts/http/catalog.openapi.json). Với [AP-004](../../../../contracts/http/appointment.openapi.json), dùng `slotId`, `startAt` và `available` (số chỗ còn lại). Tài liệu phân công có nhắc `remainingCapacity`. Dịch vụ hiện trả cả hai tên nhưng hợp đồng chỉ bắt buộc `available`.

Dịch vụ AI chỉ đọc dữ liệu qua API của từng dịch vụ.

## Catalog CA-001 đến CA-003

Dùng `CatalogClient(http, correlation_id)` với một `httpx.AsyncClient` do ứng dụng quản lý. Đặt `base_url` tại gốc Catalog, ví dụ `http://127.0.0.1:8007` khi chạy riêng. Cấu hình thời gian chờ trên HTTP client. Ba tuyến đọc công khai không cần chuyển token của bệnh nhân. Mã theo dõi của Catalog dài tối đa 100 ký tự.

- `await client.departments()` lấy các khoa hoạt động.
- `await client.doctors(department_id)` đọc đủ `data.total` theo `page` và `limit`. Nếu thiếu trang, trùng bác sĩ hoặc tổng thay đổi, bỏ kết quả dở dang.
- `await client.services(department_id, at=now)` lấy dịch vụ tại thời điểm định giá, kiểm tra đúng mã dịch vụ và khoảng hiệu lực từ đầu mốc đến trước cuối mốc. `price=None` là chưa có giá. Giá 0 đồng vẫn hợp lệ.

Khi gặp `CatalogUnavailable`, FSM báo dữ liệu chưa khả dụng. Đối chiếu [kiểm thử mô phỏng](../../tests/test_catalog.py) với phản hồi thật khi ghép dịch vụ.
