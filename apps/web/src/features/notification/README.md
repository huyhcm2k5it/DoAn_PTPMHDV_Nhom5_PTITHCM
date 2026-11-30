# Thông báo · Hưng · màn 13

Phạm vi **U-08**, phối hợp shell **Q-01**, theo [phân công thống nhất](../../../PHAN_CONG_VA_QUY_DINH_FRONTEND.md).
Hợp đồng backend NO-001/002: [Notification OpenAPI](../../../../../contracts/http/notification.openapi.json).

`/notifications` dùng chung cho tài khoản bệnh nhân, bác sĩ và nhân viên. Chuông trên header mở hộp thư và lấy tổng số chưa đọc từ server. `App.tsx` chỉ tích hợp provider, route và chuông; CSS nằm trong phạm vi `.hqh-notifications` / `.hn-bell`.

## Hợp đồng backend

- `GET /api/v1/notifications?page=1&limit=20&unreadOnly=false`: `{data:{items,total}}`. Backend lọc theo người dùng đã xác thực, không truyền `patientId` để chọn hộp thư.
- `PATCH /api/v1/notifications/{notificationId}/read`: header `Idempotency-Key`, không cần lease. Chỉ cập nhật giao diện sau khi server trả đúng `notificationId` và `readAt`; dùng lại khóa khi thử lại trong phiên tài khoản hiện tại.
- Dùng transport xác thực chung; hủy yêu cầu khi rời trang/đổi tài khoản, giới hạn chờ 15 giây. Không đưa dữ liệu giả vào luồng sản phẩm.

Màn hình có Tất cả/Chưa đọc, phân trang 20 tin, chọn một tin để đánh dấu đã đọc, tải lại, trạng thái đang tải/rỗng/đã đọc hết/lỗi và mã tra cứu nếu server cung cấp. Lỗi tải lại giữ danh sách đã xác nhận. Không có API đánh dấu tất cả nên nút chỉ tác động tin đang chọn như thiết kế Figma.

## Liên kết nghiệp vụ

Chỉ dựng route nội bộ từ loại thông báo, UUID đã kiểm tra và quyền hiện tại; bỏ qua URL/HTML trong payload. Lịch khám mở theo `appointmentId`; viện phí bệnh nhân xác minh khoản thu rồi dùng nguồn thực tế; thu ngân mở khoản thu/hoàn tiền khi có capability `CASHIER`; đơn thuốc mở theo `prescriptionId`.

Sự kiện xét nghiệm hiện chỉ có `orderId`, chưa đủ xác định hồ sơ/lịch khám. Nút mở trang kết quả và yêu cầu chọn hồ sơ, không suy đoán bệnh nhân. Payload cũ có UUID hồ sơ/lịch khám được dùng khi hợp lệ. Loại không có đích được hỗ trợ vẫn hiển thị và đánh dấu đọc được.

`tests/hung-notification.test.tsx` kiểm tra đồng bộ server, lỗi/thử lại, khóa idempotency, chống bấm lặp, lọc/phân trang, đổi tài khoản, xác thực DTO và giới hạn liên kết. Trang `.runtime/hung-notification-review.html` chỉ phục vụ xem thử cục bộ bằng transport mô phỏng, không thuộc production bundle.
