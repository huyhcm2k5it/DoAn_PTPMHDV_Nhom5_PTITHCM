# Billing frontend — Hưng

- **Purpose:** Billing feature or service.
- **Owner:** Hung
- **Add or change:** Keep source code, configuration, migrations, and tests within this folder's scope.

Phạm vi theo [phân công thống nhất](../../../PHAN_CONG_VA_QUY_DINH_FRONTEND.md):
U-02 thanh toán, U-03 thu ngân, U-04 hoàn tiền và phần Billing của U-07 báo cáo.
Màn 04 được ghép qua `BookingReview` của Appointment; nghiệp vụ Billing ở feature này,
Appointment vẫn là nguồn xác nhận lịch. Hợp đồng: [Billing OpenAPI](../../../../../contracts/http/billing.openapi.json).

## Màn 04 · Xác nhận & thanh toán

`BookingPaymentPage` là màn thanh toán của Hưng. Route/import `BookingReview`
hiện tại được giữ bằng re-export tại Appointment; không đổi router/menu hoặc màn 03.
Nhận `patientId`, `holdId` qua query và thông tin giữ chỗ từ router state của bước 03.
Tên người khám, bác sĩ, dịch vụ và giá không được thay bằng dữ liệu mẫu khi thiếu.

- AP-010 tạo lịch với khóa idempotency ổn định; AP-011 xác nhận trạng thái lịch.
- BI-003 tìm đúng charge theo hồ sơ + sourceType APPOINTMENT + sourceId lịch,
  duyệt các trang khi cần; BI-002 đọc số tiền và trạng thái mới nhất.
- BI-004 thanh toán mô phỏng dùng lease và khóa idempotency do Billing adapter cung cấp.
  Hai phương thức hiển thị là mô phỏng và tại quầy; màn 04 không gọi BI-005 thay thu ngân.
- PENDING/IN_DOUBT/PAID không tự biến thành lịch CONFIRMED. Chờ AP-011;
  nếu quá 60 giây thì dừng poll tự động, cho kiểm tra trạng thái và mở chi tiết lịch.
- Lưu mã lịch và khóa thử lại trong sessionStorage để khôi phục sau F5;
  khôi phục chỉ đọc trạng thái, không tự gửi payment mới. Mất phản hồi giữ nguyên
  khóa/transactionId. Chỉ mở ý định mới sau kết quả FAILED đã xác nhận.
- Hạn hold chỉ dùng trước khi tạo lịch. Sau đó dùng expiresAt do Appointment trả về.
  Rời trang hoặc đổi context sẽ hủy polling.

Kiểm thử nghiệp vụ ở `tests/hung-booking-payment.test.tsx`; các test ghép màn 04
vẫn ở `tests/booking-pages.test.tsx`. Chạy `npm run typecheck`, `npm test`,
`npm run build` từ `apps/web`. Test mô phỏng không thay nghiệm thu backend online.

## Màn 09 · Thu ngân & hoàn phí

`CashierPage` dùng route `/staff/cashier`, chỉ cho STAFF có CASHIER.
`App.tsx` thay khung tĩnh bằng component Billing; không đổi menu hay route của owner khác.

- BI-013/003 tải khoản thu có phân trang/lọc trạng thái; tìm theo mã khoản thu
  hoặc mã hồ sơ. Backend chưa hỗ trợ tìm theo tên bệnh nhân hoặc số biên nhận,
  nên giao diện ghi đúng loại mã đang hỗ trợ. BI-014/009 đọc yêu cầu hoàn tiền.
- Chọn từng khoản APPOINTMENT, LAB_ORDER, MED_HOLD; không gộp các nguồn hoặc
  cộng phí khám đã thu vào khoản xét nghiệm/thuốc. Chi tiết và tổng tiền từ Billing.
  Dữ liệu hiện không chứa tên bệnh nhân/người thu, nên dùng mã thật, không điền tên mẫu.
- BI-005 có lease + idempotency. Kiểm lại khoản thu trước khi ghi; PENDING/
  IN_DOUBT phải theo dõi BI-002, chỉ PAID mới báo đã thu. Phí khám đã thu còn đọc
  AP-011 để phân biệt trạng thái Appointment. BI-006 chỉ mở biên nhận khớp khoản thu.
- Tiền khách đưa/tiền thừa là hỗ trợ tại quầy; backend không lưu hai trường này.
  Biên nhận chỉ hiển thị các trường do server phát hành, không gán người thu/ngày thu mẫu.
- Nút `In biên nhận` gọi chức năng in của trình duyệt sau BI-006, chỉ bật khi
  mã biên nhận, khoản thu, mã giao dịch và số tiền khớp dữ liệu server. Đang tải,
  lỗi, sai dữ liệu hoặc thiếu giao dịch đối chiếu đều không được in. CSS in chỉ
  giữ nội dung biên nhận; bỏ menu, danh sách khoản thu và nút thao tác.
- Hoàn tiền xử lý yêu cầu đã có từ luồng hủy của owner; không tự tạo cancellation
  evidence. BI-008 gửi transactionId, scenario SUCCESS và expectedVersion đọc mới.
  FAILED thử lại chính refund cũ; SUCCEEDED chỉ đọc. 409 yêu cầu kiểm tra lại dữ liệu.
- Mất phản hồi giữ payload/key trong sessionStorage theo người dùng + khoản tiền;
  khôi phục chỉ GET, không tự gửi giao dịch. Khi thử lại dùng cùng payload/key.
  Dừng poll sau 60 giây; rời màn/đổi khoản sẽ abort các request cũ.

Hồi quy màn 09 và hợp đồng API ở `tests/hung-cashier.test.tsx`.
Thông báo nhóm 13 được mô tả tại [Notification](../notification/README.md).

## Màn 12.05 · Báo cáo theo asOf

U-07: `/staff/reports` dùng `BillingReportPage`, yêu cầu STAFF[ADMIN]. Chọn ngày
theo giờ Việt Nam, cùng kỳ với tổng quan; BI-010 gửi `from` và ngày kế tiếp làm
`to` loại trừ. Hiển thị tiền thu/hoàn nguyên VND và `asOf` Billing. AP-019 đọc
lịch đặt/khám hoàn tất cho cùng ngày, giữ `asOf` và trạng thái đồng bộ riêng.
Lỗi một nguồn không che kết quả nguồn còn lại; không dùng 0 để thay lỗi.
KPI công suất/chờ LAB còn thiếu nguồn, được ghi rõ trên màn hình.
Ngày lưu trong query `date`; đường từ tổng quan mở đúng ngày đã chọn và refresh
giữ nguyên kỳ. Ngày rỗng/không hợp lệ không gọi API. Adapter BI-010 kiểm số
nguyên không âm và asOf cho cả tổng quan lẫn báo cáo.

Giao diện báo cáo dùng hai khối viện phí/hoạt động khám, nút về hôm nay và mốc
cập nhật từng nguồn. Hai thanh thu/hoàn so sánh số tiền trên cùng thang đo;
không suy ra tỷ lệ hoàn tất khám hoặc biểu đồ xu hướng từ các tổng theo ngày.
CSS nằm riêng tại `billing-report.css`; hiệu ứng tắt khi giảm chuyển động.

Tham chiếu [Figma 12.05](https://www.figma.com/design/SWT7Z7CgenxY5rRw45SjnL/HQH_Care?node-id=183-4696);
hồi quy tại `tests/hung-admin.test.tsx`. Đã đối chiếu bố cục trong tab Figma với
bản xem thử local dùng fixture; chưa nghiệm thu E2E online.
