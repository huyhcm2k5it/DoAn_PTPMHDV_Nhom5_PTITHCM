# Đối chiếu frontend Hưng với Figma · 03/12/2026

Nguồn: trang **Web UI** của [HQH_Care](https://www.figma.com/design/SWT7Z7CgenxY5rRw45SjnL/HQH_Care?node-id=1-3364), xem trực tiếp bằng Tabs. Danh sách PDF ngày 25/11 chỉ dùng phân công; Figma hiện có thêm biến thể. Không sửa file Figma, không dùng điều khiển desktop.

## Phạm vi đối chiếu

| Nhóm Figma                                                                  | Trang/component hiện tại                                                   | Kết quả                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 chính, 01.01–01.13                                                       | Login, Register, VerifyOtp, ForgotPassword, ResetPassword; session runtime | Đã xem đủ khung tài khoản. Đồng bộ ngôn ngữ/bảo mật giữa các bước, OTP một ô nhập thật, lỗi liên kết với ô OTP và nút quay lại đăng nhập nổi bật trên màn thành công. Phiên thật thay bộ nút tự chọn quyền của prototype. |
| 04 chính, 04.01–04.09                                                       | BookingPaymentPage, useBookingPayment                                      | Đã xem từng khung chính, đủ nhánh online/quầy, chờ đồng bộ, xử lý, thất bại, xác nhận, hết hạn. Giữ giá và trạng thái server, không xác nhận lịch từ kết quả thanh toán đơn lẻ.                                           |
| 04 OTHER                                                                    | Cùng trang thanh toán, dữ liệu hồ sơ đã chọn                               | Đã xem đủ 10 biến thể OTHER. Không chép tên người/ngày/giá mẫu; không đổi sang chủ tài khoản khi đặt hộ.                                                                                                                  |
| 04.02F, 04.03F                                                              | Các trạng thái ready/processing/failed                                     | Đã xem cả hai khung. Giữ luồng Stripe Sandbox đã tích hợp; không thêm nút chọn kết quả giao dịch giả vào sản phẩm.                                                                                                        |
| 04 và 04.01–04.09 · Thông báo đã đọc                                        | NotificationProvider và shell dùng chung                                   | Đã xem đủ 10 biến thể thanh toán đã đọc. Badge lấy tổng chưa đọc từ server, không tạo cờ riêng cho từng bước. Các màn của Quân/Huy dùng cùng provider.                                                                    |
| 09 chính, 09.01–09.11; tra cứu nguồn charge riêng                           | CashierPage, ChargePanel, RefundPanel, ReceiptPanel                        | Đã xem đủ khung thu/hoàn và biên nhận. Tách APPOINTMENT/LAB_ORDER/MED_HOLD; chỉ in khi receipt khớp khoản thu, payment và số tiền.                                                                                        |
| 12.03, 12.11, 12.12                                                         | StaffPermissionsPage                                                       | Bổ sung giải thích quyền/phạm vi bằng details native. Sửa LAST_ADMIN_REQUIRED thành lỗi từ chối thao tác, không gọi là lỗi tải dữ liệu. Không đổi quyền thực trong kiểm tra Tabs.                                         |
| 12.04                                                                       | AuditPage                                                                  | Giữ bảng chi tiết tiếng Việt đã sửa; xác nhận xem chi tiết trong Tabs. Ghi rõ phạm vi Identity.                                                                                                                           |
| 12.05 và phần thu/hoàn của 12                                               | BillingReportPage, AdminSummary                                            | Giữ bản báo cáo đã duyệt và asOf riêng của từng nguồn. Không chép KPI mẫu thiếu nguồn dữ liệu.                                                                                                                            |
| 13 · Thông báo, các trạng thái có tin/chưa đọc/rỗng/đã đọc hết/đang tải/lỗi | NotificationsPage                                                          | Đã xem các khung desktop và đại diện 768/360. Thêm skeleton; chỉnh lề và menu cuộn ở màn thông báo mobile. Các biến thể breakpoint dùng chung component, không tạo trang riêng.                                           |

## Sửa trong đợt này

- Dùng chung `AuthLanguage` và `AuthSecurity`, giữ ảnh local hiện có. Ảnh được thu gọn có chủ đích ở cửa sổ desktop thấp; không ép theo chiều cao 900px của thiết kế.
- OTP dùng input native có thể nhập/dán và autofill sáu số, thay lớp input ẩn và sáu ô giả; hiện lỗi sai/hết hạn ngay dưới ô nhập. Mật khẩu và OTP tiếp tục ở bộ nhớ component.
- Nút đăng nhập sau đăng ký/reset thành công có hình thức nút chính; không thêm route cho mỗi frame.
- Đăng nhập và shell dùng chung `homeForSession`: ADMIN về tổng quan, các actor/quyền khác theo phiên server. Tab chọn giao diện đăng nhập không cấp quyền.
- Giải thích capability/scope và thông báo chặn ADMIN cuối cùng rõ nghĩa; vẫn giữ expectedVersion, lease, idempotency và cơ chế bỏ phản hồi cũ.
- Skeleton thông báo và bố cục mobile được chỉnh riêng trong phạm vi thông báo; không thiết kế lại các màn đã ổn.

## Kiểm tra và giới hạn

- Toàn bộ frontend: **307 test / 29 file đạt**; TypeScript, production build, Prettier toàn frontend và `git diff --check` đều đạt. Build còn cảnh báo kích thước bundle và chỉ thị `use client` từ dependencies, không có lỗi build.
- Tabs dùng fixture tạm, chặn toàn bộ API thật: OTP thành công/hết hạn, lỗi ADMIN cuối cùng, audit, báo cáo, thông báo và biên nhận. Biên nhận hợp lệ bật in; biên nhận sai số tiền khóa in. Fixture được xóa sau kiểm tra.
- Đây là đối chiếu khung/trạng thái và kiểm tra chức năng, không phải phép đo pixel tự động cho mọi frame/breakpoint. Theo yêu cầu chốt sớm của người dùng, giữ nguyên những phần đã ổn.
- KPI công suất/chờ LAB và audit xuyên service vẫn cần nguồn API đã thống nhất. Không tạo số giả hoặc mở rộng backend trong đợt này.
- Không thực hiện OTP, đổi mật khẩu, thu/hoàn tiền trên dữ liệu online. Nghiệm thu các thao tác ghi online bằng tài khoản kiểm thử là bước riêng.
