# appointment

- **Purpose:** Appointment feature or service.
- **Owner:** Quan
- **Add or change:** Keep source code, configuration, migrations, and tests within this folder's scope.

## Tiếp nhận

Tiếp nhận xử lý `409 QUEUE_EMPTY` khi gọi số như trạng thái không có lượt chờ,
hiển thị thông báo tiếng Việt và tải lại hàng chờ. Lần gọi mới dùng khóa mới;
mất phản hồi giữ nguyên khóa để thử lại an toàn. Các lỗi khác vẫn hiển thị lỗi.

## Tổng quan quản trị

`/staff/summary` dùng `AdminSummary`, yêu cầu STAFF có ADMIN trước khi tải số liệu.
Khung dùng chung header/menu quản trị với quyền, audit và báo cáo. Ngày được giữ
trong query `date` để refresh/deep link và mở `/staff/reports` cùng ngày.

AP-019 đọc riêng từng ngày trong tuần theo giờ Việt Nam. Lỗi một ngày hiển thị
dấu — và cho tải lại, không xóa các ngày đã tải được hoặc biến lỗi thành 0.
Các thẻ hoạt động lấy ngày đang chọn; từng cột giữ mốc đọc trong tooltip và
nhãn truy cập. Viện phí từ BI-010 và danh mục Catalog tải độc lập, có trạng thái
đang tải/lỗi/rỗng. Xóa ngày hoặc ngày không hợp lệ không gọi API; đổi ngày/rời
trang/đổi tài khoản hủy request cũ.

Adapter AP-019/BI-010 kiểm tra số nguyên không âm và mốc asOf hợp lệ trước khi
hiển thị. Công suất phòng khám, thời gian chờ và số ca chờ LAB chưa có API tổng
hợp; không suy ra từ queue count hoặc tỷ lệ hoàn tất lịch khám. Chốt phạm vi
đợt này: frontend theo API hiện có, giữ nguyên backend/contract.

Hồi quy tại `tests/hung-overview.test.tsx`, `tests/quan-contract-regression.test.tsx`
và `tests/hung-admin.test.tsx`. Kiểm thử dùng mock; nghiệm thu online là bước riêng.
