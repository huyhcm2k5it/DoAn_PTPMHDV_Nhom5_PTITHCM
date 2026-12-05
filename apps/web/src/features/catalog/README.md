# Catalog trên web — Huy

Không có trang tra cứu `/catalog` riêng. Màn Đặt lịch của Quân dùng Catalog API để chọn chuyên khoa, bác sĩ, dịch vụ và giá hiệu lực; màn Điều trị của Huy dùng API thuốc và xét nghiệm. Xóa trang tra cứu không xóa API, dữ liệu hay quyền của các luồng này.

`createCatalogApi` nhận shared transport có JWT. Riêng tạo giá lấy authorization lease CA-004 mới cho mỗi lần gửi, giữ nguyên nội dung và Idempotency-Key khi thử lại giao dịch chưa rõ kết quả. Giá danh mục không thay thế trạng thái thanh toán của Billing; tồn kho thuốc thuộc Pharmacy.

Kiểm thử API và màn giá nằm trong `apps/web/tests/huy-catalog-api.test.ts` và `huy-catalog-regression.test.tsx`. CSS `catalog.css` chỉ phục vụ màn giá.

## Phiên bản giá 12.01 / 12.06

`PriceVersionsPage` tại `/staff/prices` dành cho STAFF ADMIN, tái dùng PriceForm. `PriceHistory` đọc GET `/api/v1/prices` (CA-007), lọc itemType/itemId, phân trang cả quá khứ/hiện tại/tương lai. Mỗi request kiểm ADMIN từ token và projection hiện tại; không đọc lịch sử từ cache public hoặc localStorage. POST giữ cùng intent/key khi retry nhưng lấy lease mới; sau tạo chỉ reload bảng lịch sử, giữ phản hồi lưu thành công trong form. Dữ liệu là từ Catalog DB online hiện có; không seed runtime hoặc thay lịch sử giá cũ.

Khi vào màn giá chỉ tải lịch sử. Ba danh mục dùng để tạo giá chỉ được tải khi mở biểu mẫu; đóng biểu mẫu hủy request đang chờ, mở lại đọc dữ liệu mới. Các API vẫn kiểm quyền như trước.
