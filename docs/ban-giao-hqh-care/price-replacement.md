# Đổi giá từ ngày

## Quyết định nghiệp vụ

CA-004 vẫn tạo phiên bản tương lai và không tự xử lý chồng lấn. Chỉ khi người
quản trị chọn phiên bản cụ thể và gửi `replacesPriceVersionId`, server ghi quyết
định kết thúc hiệu lực phiên bản đó. Không sửa số tiền, revision, khoảng hiệu
lực gốc hay người tạo. Withdrawal có mốc hiệu lực, người ghi, thời điểm ghi và
ID phiên bản thay thế; chỉ ghi được một lần. Lịch sử hiển thị cả kết thúc thực
tế và kết thúc ban đầu.

Thời điểm chuyển phải cách giờ server ít nhất 5 phút và nằm hẳn trong khoảng
phiên bản cũ. Giá mới kế thừa ngày kết thúc cũ, không cho gửi `effectiveTo` khi
thay giá. Đây là chuyển giá, không phải chức năng sửa/xóa giá quá khứ hay hủy
một lịch đổi giá. Hai khoảng tiếp giáp theo `[from,to)` nên đúng mốc chuyển chỉ
có một giá áp dụng.

## Nhất quán và lịch sử

- ADMIN trong JWT, projection hiện tại và lease CA-004 được kiểm tra lại trong
  giao dịch. Khóa item, withdrawal, insert giá mới, sequence, hai outbox và kết
  quả idempotency commit cùng nhau. Lỗi outbox rollback cả withdrawal.
- Hai người thay cùng source: chỉ một thành công; người còn lại nhận 409
  PRICE_VERSION_CONFLICT và tải lại lịch sử. Replay thành công giữ nguyên ID.
- Migration 000007 bổ sung metadata và ràng buộc exclusion trên khoảng thực tế,
  không chỉnh khoảng gốc. Trigger bảo vệ nội dung giá và withdrawal đã ghi.
- Catalog phát PRICE_VERSION TOMBSTONE có cutoff `effectiveAt`, fullSnapshot
  gốc và entityVersion bằng revision kế tiếp; tiếp theo là UPSERT giá mới.
  Giữ schemaVersion 1, không thêm loại sự kiện hay quyền mới.
- Appointment/Pharmacy dùng chung consumer Mongo: giữ giá cũ trước cutoff,
  chuyển đúng cutoff, không hồi sinh bởi UPSERT cũ và kẹp hạn quote vào cutoff.
  Lệch stream/checkpoint tiếp tục fail closed.
- Diagnostic lưu withdrawal riêng và giữ LAB_PRICES gốc; bootstrap phục hồi
  cả hai. Clinical không dùng PRICE_VERSION để tính lại toa, nhưng phải nhận
  snapshot có `effectiveAt` mà không lỗi checksum.
- Billing không đọc lại Catalog để sửa charge: vẫn giữ linesSnapshot, số tiền
  và snapshotHash do owner gửi. Không đổi logic tiền đã chốt ở bất kỳ service nào.

## Kiểm thử và triển khai

Chỉ dùng PostgreSQL và Mongo replica set cô lập khi ghi kiểm thử. Catalog
integration tạo evidence thực khi có `PRICE_CHANGE_EVIDENCE_FILE`; cùng file đó
được dùng cho kiểm thử Mongo và Diagnostic/Clinical. Khi không truyền biến này,
test dùng `tests/fixtures/catalog-price-replacement.json`, là evidence được tạo
từ giao dịch PostgreSQL cô lập của Catalog; không bỏ qua test liên service.
Các test mới kiểm tra
rollback, cạnh tranh, replay, khoảng hữu hạn, lịch sử, thời điểm chuyển và
recovery snapshot. Giữ các regression booking/pharmacy/Billing/Clinical để
kiểm chứng giá đã chốt không thay đổi.

Triển khai consumer Appointment/Pharmacy (API và worker), Diagnostic và
Clinical trước; dừng writer Catalog cũ, chạy migration 000007 rồi cập nhật API
và worker Catalog. Frontend dùng route/lease CA-004 hiện có. Không dùng tài
khoản thật để tạo giá thử, không sửa projection trực tiếp để xóa lỗi.

## Kết quả nghiệm thu 03/12/2026

- Frontend: 300 test, TypeScript/build và định dạng các file frontend/contract đã qua.
- Catalog, Clinical, Diagnostic: các bộ Go có PostgreSQL integration đã qua;
  kiểm tra recovery với fixture mặc định cũng đã qua, không cần bỏ test.
- Mongo replica set cô lập: 40 test booking, Catalog projection, pharmacy và
  thay giá liên service đã qua, gồm cạnh tranh và giá đã chốt.
- Billing: 71 test trên PostgreSQL cô lập đã qua.
- Tabs: xác nhận đổi giá và lịch sử bằng mock; trang lịch sử dùng API thật
  tải thành công. API đọc ở cả cổng 5173 và 15173 trả 200, tổng 42 phiên bản.
- Sau nâng cấp container/migration, 42 snapshot giá thật giữ nguyên checksum.
  Không tạo giá thử hoặc thực hiện thanh toán trên dữ liệu đang dùng.
