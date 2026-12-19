# Kết nối dịch vụ nghiệp vụ

- Huy phụ trách `catalog.py` để lấy khoa, bác sĩ, dịch vụ và giá qua CA-001 đến CA-003. Cần đọc đủ các trang và giữ giá trị thiếu khi chưa có giá.
- Quân phụ trách `appointment.py` để lấy giờ trống qua AP-004 theo `doctorId`, `serviceId` và `date`. Giới hạn số truy vấn đồng thời. Phân biệt lỗi kết nối với kết quả hết chỗ và nêu rõ nếu mới tra được một phần.

Đọc giá từ `price.amountVnd` khi có [giá dịch vụ](../../../../contracts/http/catalog.openapi.json). Với [AP-004](../../../../contracts/http/appointment.openapi.json), dùng `slotId`, `startAt` và `available` (số chỗ còn lại). Tài liệu phân công có nhắc `remainingCapacity`. Dịch vụ hiện trả cả hai tên nhưng hợp đồng chỉ bắt buộc `available`.

Dịch vụ AI chỉ đọc dữ liệu qua API của từng dịch vụ.
