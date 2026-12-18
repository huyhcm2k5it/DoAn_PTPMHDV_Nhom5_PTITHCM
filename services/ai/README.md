# HQH Care AI · Trợ lý tìm lịch khám

Đồ án môn Hệ thống thông minh, tích hợp vào Web bệnh nhân của HQH Care. Đây là khung thư mục cho thiết kế đã thống nhất. Hiện mỗi thư mục chỉ chứa README.

## Luồng tìm lịch

1. [Giao diện chat](../../apps/web/src/features/chat/) gửi tin qua Envoy. FastAPI xác minh tài khoản với Identity và kiểm tra chủ phiên.
2. Trợ lý nhận diện ý định, cập nhật điều kiện tìm lịch và hỏi lại nếu còn thiếu thông tin. Khi bệnh nhân hỏi chen về thủ tục, trợ lý trả lời từ FAQ đã duyệt rồi tiếp tục với các điều kiện cũ.
3. Catalog cung cấp danh mục và giá. Appointment cung cấp giờ trống. Trợ lý lọc trước khi xếp hạng, rồi trả tối đa ba thẻ **Chưa giữ chỗ** kèm lý do.
4. Khi bệnh nhân chọn thẻ, dịch vụ kiểm tra lại phiên, giá và chỗ trống. Web tiếp nhận lựa chọn ở bước 2 của quy trình đặt lịch. Nếu trợ lý gián đoạn, bệnh nhân vẫn có thể tìm lịch thủ công.

Ví dụ, với yêu cầu “sau 17 giờ, dưới 300 nghìn”, lịch lúc 17:00 và lịch giá 300.000 đồng đều bị loại. Khi bệnh nhân nói “bỏ giới hạn phí”, chỉ điều kiện về phí bị xóa. Thẻ cũ hết hiệu lực.

## Các phần của dịch vụ

- [app](app/) xử lý từng lượt hội thoại bằng Python và FastAPI trên CPU.
- [alembic](alembic/) quản lý thay đổi lược đồ PostgreSQL riêng trên Neon.
- [data](data/) mô tả dữ liệu đã khử định danh và các bộ ca đánh giá.
- [training](training/) dành cho huấn luyện và đánh giá ngoại tuyến.
- [tests](tests/) dành cho kiểm thử dịch vụ và hội thoại nhiều lượt.
- [Mẫu API](../../contracts/http/ai-examples/) dùng chung giữa Web và dịch vụ.

## Giới hạn

SVM 2 mặc định tắt. Khi được bật, mô hình chỉ gợi ý khoa từ tên dịch vụ để bệnh nhân xác nhận. Trợ lý không suy khoa từ triệu chứng, chẩn đoán, kê đơn, giữ chỗ hay tự tạo, đổi hoặc hủy lịch.
