# Kiểm thử AI Service

- Huy kiểm tra tám ý định, trích điều kiện, cập nhật trạng thái, lọc lịch và phân trang Catalog.
- Quân kiểm tra gửi lại tin, đổi điều kiện, thẻ cũ, xếp hạng, xác nhận khoa và trường hợp tắt SVM 2.
- Hưng kiểm tra bộ mã hóa, quyền truy cập, FAQ hết hiệu lực và quyền sử dụng phản hồi.

Ca mẫu với cùng ngày, dịch vụ và đủ chỗ trống

- A lúc 17:00 giá 280.000 đồng, B lúc 17:15 giá 300.000 đồng, C lúc 17:30 giá 280.000 đồng, D lúc 18:00 giá 250.000 đồng.
- “Sau 17 giờ, dưới 300 nghìn, ưu tiên sớm” phải trả C rồi D. Hỏi chen về thủ tục vẫn giữ điều kiện.
- “Bỏ giới hạn phí” phải trả B, C, D. Chọn lịch thứ hai trong danh sách mới sẽ chọn C. Thẻ cũ không còn hiệu lực.

Đây là kết quả mong đợi. Kiểm thử giao diện và chuyển sang đặt lịch thuộc `apps/web/tests/`.
