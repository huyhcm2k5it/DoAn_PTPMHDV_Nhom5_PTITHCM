# Identity frontend — Hưng

Chi tiết nhật ký quản trị dùng nhãn và giá trị tiếng Việt thay cho JSON thô.
Danh sách quyền và dữ liệu lồng nhau hiển thị theo nhóm, giữ cả số 0, giá trị
Không và mã tra cứu; nội dung được React hiển thị dưới dạng văn bản an toàn.

Tài khoản/OTP/khôi phục mật khẩu và quản trị Identity dùng chung runtime, JWT,
refresh và transport qua Gateway. Không có session store riêng trong feature.

## Tài khoản và mật khẩu

- `/register/verify` và `/forgot-password/reset` dùng chung gửi lại OTP (IA-003),
  lần lượt `purpose=REGISTER` và `RESET`. Chặn bấm lặp; đếm chờ bằng
  `retryAfterSeconds`/`Retry-After` của server. Mất phản hồi giữ nguyên UUID
  `Idempotency-Key` và payload khi thử lại. IA-003 lưu cả kết quả từ chối:
  sau cooldown/rate limit hoặc `EMAIL_UNAVAILABLE`, lần gửi tiếp dùng khóa mới.
- Khôi phục: IA-007 nhận số điện thoại, IA-002 xác thực `purpose=RESET`, rồi mới
  nhập mật khẩu mới và nhập lại. Chỉ báo thành công sau IA-008 `changed=true`;
  IA-008 xác nhận mã lần cuối. Mã hết hạn/đã dùng hoặc gửi lại thành công đưa về
  bước OTP. Thông báo gửi mã RESET giữ cách diễn đạt không tiết lộ tài khoản.
- Menu tài khoản dẫn đến `/account/password` cho mọi phiên đăng nhập. IA-009
  `PUT /api/v1/auth/password` gửi mật khẩu hiện tại và mật khẩu mới; đối chiếu
  ô nhập lại ở frontend. Thành công xóa token/phiên ở cả hai browser storage,
  thông báo shell qua runtime và chuyển về đăng nhập kèm thông báo.
- Mọi yêu cầu ghi ở các form trên gửi UUID `Idempotency-Key`. Không suy ra
  bảo đảm replay của IA-003 cho các endpoint khác. OTP, mật khẩu và khóa thử lại
  của form chỉ ở bộ nhớ; rời trang/đổi transport hủy request, đổi tài khoản tạo
  form mới. Phản hồi cũ, kể cả 401, không đăng xuất tài khoản mới.

Hồi quy: `tests/password-recovery.test.tsx`, `tests/registration.test.tsx` và
`tests/hung-auth-flows.test.tsx`. Thao tác ghi kiểm thử bằng mock; OTP/email,
đổi mật khẩu và thu hồi phiên online cần nghiệm thu riêng bằng tài khoản thử.

## Quản trị

- U-05, `/staff/permissions`: danh sách STAFF, lọc theo UUID khoa, phân trang;
  cấp/thu hồi từng capability + scope qua IA-011/012. Gửi expectedVersion,
  authorization lease và khóa idempotency; mất phản hồi thử lại cùng payload/key.
  409 (gồm ADMIN cuối cùng) yêu cầu tải lại trước khi sửa tiếp. Máy chủ quyết định
  quyền; sửa chính mình sẽ refresh JWT và đọc lại session để cập nhật menu/quyền.
- U-06, `/staff/audit`: IA-013, lọc người thực hiện/hành động/khoảng ngày và phân trang.
  `to` là biên loại trừ, thời gian theo Việt Nam. Phạm vi chỉ Identity, không gán
  dữ liệu Catalog/Diagnostic trong hình minh họa thành nhật ký toàn hệ thống.
- Cả hai route yêu cầu actor STAFF và capability ADMIN; đổi tài khoản/rời trang
  hủy request đọc và bỏ dữ liệu tài khoản trước.
- Danh sách nhân viên và audit tự quay về trang hợp lệ khi tổng kết quả giảm,
  giữ bộ lọc, không bỏ người dùng ở trang trống vượt quá số trang hiện có.

Thiết kế tham chiếu: [12.03](https://www.figma.com/design/SWT7Z7CgenxY5rRw45SjnL/HQH_Care?node-id=183-4434),
[12.04](https://www.figma.com/design/SWT7Z7CgenxY5rRw45SjnL/HQH_Care?node-id=183-4565).
Đã mở trực tiếp hai frame trong tab Figma và đối chiếu với bản xem thử local:
header/menu ngang, khung nội dung và kiểu chữ dùng token/UI hiện có. Các bảng,
bộ lọc và biểu mẫu nối API thật thay phần dữ liệu mô phỏng của thiết kế.
Khung ngang dùng chung với tổng quan `/staff/summary`.

Kiểm thử quản trị ở `tests/hung-admin.test.tsx`; chạy `npm test`, `npm run build`
tại `apps/web`. Test mô phỏng không thay nghiệm thu Identity/Gateway online.
