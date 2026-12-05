# Shell và router web

**Quân** chủ trì `App.tsx`, menu/header/layout, CSS shell và việc ghép route/component của ba người. **Hưng** chủ trì `runtime.ts`: session, token/refresh, lease và transport. Phân công thống nhất tại [tài liệu frontend](../../PHAN_CONG_VA_QUY_DINH_FRONTEND.md), nhiệm vụ Q-01/Q-05/Q-08 và U-09.

`App` nhận runtime được truyền qua props hoặc lấy từ cơ chế runtime hiện có; các feature dùng transport/session chung. Runtime hiện đã có login, refresh, logout và lưu phiên theo lựa chọn người dùng; không tạo thêm session store trong feature. Backend vẫn kiểm quyền thực tế, FE kiểm quyền để điều hướng và phản hồi cho người dùng.

## Tích hợp còn lại

- Q-05: develop đã có `AppointmentRecords` ghép kết quả LAB/toa vào lịch khám. Giữ mapping lịch/visit và hồ sơ khi điều hướng. Hai route bệnh nhân của Huy đọc dữ liệu theo hồ sơ đã chọn, có đường quay lại lịch hẹn.
- U-03 + Q-01: đã ghép `CashierPage` tại `/staff/cashier` với Billing API.
- Q-08 + H-07 + U-05/U-06/U-07: đã có `/staff/prices`, `/staff/schedules`, và ba route của Hưng `/staff/permissions`, `/staff/audit`, `/staff/reports`. Ba route mới kiểm STAFF[ADMIN] trước khi tải dữ liệu. Menu quản trị và tab tổng quan đã liên kết tới các màn này.
- U-08 + Q-01: đã ghép chuông, provider và route `/notifications` dùng chung.
- Menu tài khoản có `/account/password` cho mọi phiên đăng nhập; khách được
  chuyển về `/login`. IA-009 thành công gọi `endWebSession` để xóa phiên và
  thông báo shell, rồi về đăng nhập kèm thông báo. Request form bị abort khi
  rời trang/đổi tài khoản; `withAuthRedirect` bỏ qua 401 của request đã hủy.
- Các route Patient/Appointment/Pharmacy, Catalog/Clinical/Diagnostic và page Identity đã có. Nhóm 03 đã có code chọn slot/hold và 04 đã có tạo appointment; không coi là chỉ tra cứu slot, cũng không coi tạo appointment là đã thu tiền.

Tổng quan `/staff/summary` và ba route quản trị mới của Hưng dùng chung
header/menu ngang. Cả bốn route kiểm STAFF[ADMIN] trước khi tải dữ liệu.
`AdminNav` dùng chung danh sách tab và active route. Ngày tổng quan/báo cáo
được giữ trong query `date` để refresh/deep link và chuyển màn cùng kỳ.

Owner feature gửi component, kiểu props, API adapter, capability, callback/route và tiêu chí kiểm tra cho Quân. Chưa có adapter/server phải thể hiện lỗi kết nối hoặc phần chờ hoàn thiện, không tự dùng fixture và phiên giả.

Header bác sĩ đọc CA-008 `GET /api/v1/catalog/me` qua transport chung. Catalog lấy hồ sơ ACTIVE bằng `sub` JWT và kiểm projection quyền hiện tại; không trả identity_user_id. Tên chỉ giữ trong bộ nhớ, hủy request khi đổi tài khoản; nếu thiếu mapping hoặc lỗi API thì hiện “Bác sĩ”, không gán tên giả.
