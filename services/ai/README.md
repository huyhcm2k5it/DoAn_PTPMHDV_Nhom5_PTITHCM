# HQH Care AI · Trợ lý tìm lịch khám

Đồ án môn Phát triển các hệ thống thông minh. Nhóm xây dựng trợ lý tiếng Việt cho bệnh nhân đã đăng nhập trên Web HQH Care. Thư mục này mô tả thiết kế và kế hoạch thực nghiệm. Các ngưỡng đánh giá là mục tiêu dự kiến.

**Tài liệu cuối kỳ** · [Kiến trúc và phân công](docs/) · [Chia dữ liệu](data/) · [Thực nghiệm](training/) · [Kiểm thử](tests/) · [Checklist bảo vệ](docs/NGHIEM_THU.md)

## Phân công

| Thành viên         | Phần AI và kết quả bàn giao                                                                                                      | Tích hợp                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Hoàng Phú Huy      | SVM 1 nhận diện 8 ý định, trích điều kiện, cập nhật trạng thái (DST), lọc lịch. So sánh M1–M3 với bộ luật M0.                    | FastAPI, OpenAPI, Catalog, quản lý mô hình, Docker Compose              |
| Nguyễn Gia Quân    | SVM 2 gợi ý chuyên khoa, điều phối hội thoại (FSM), tìm và xếp hạng lịch. So sánh với từ điển và tổng hợp kết quả 100 hội thoại. | Phiên trên Neon, Appointment, gắn widget và chuyển sang bước 2 đặt lịch |
| Võ Nguyễn Bảo Hưng | Bộ mã hóa MiniLM dùng chung, truy xuất FAQ, giải thích gợi ý. So sánh BM25 với MiniLM và tổ chức thử nghiệm người dùng.          | Identity, Envoy, giao diện chat, phản hồi và quyền sử dụng mẫu          |

Cả ba cùng viết dữ liệu. Mỗi người soạn **320 câu ý định**, 16 FAQ có nguồn và 32 câu hỏi đánh giá FAQ. Xem [bảng phân bổ](data/) cho dữ liệu chuyên khoa, hội thoại và quy trình rà soát chéo.

## Luồng tìm lịch

1. [Web](../../apps/web/src/features/chat/) gửi tin qua Envoy. [AI Service](app/) xác minh tài khoản với Identity và kiểm tra chủ phiên.
2. Trợ lý nhận diện ý định, cập nhật điều kiện và hỏi lại khi còn thiếu thông tin. Nếu người dùng hỏi chen về thủ tục, trợ lý trả lời từ FAQ đã duyệt rồi tiếp tục tác vụ đang dở.
3. Catalog cung cấp danh mục và giá. Appointment cung cấp giờ trống. Trợ lý lọc điều kiện bắt buộc trước khi xếp hạng, rồi trả tối đa ba thẻ **Chưa giữ chỗ** kèm lý do.
4. Khi người dùng chọn thẻ, dịch vụ kiểm tra lại phiên, giá và chỗ trống. Web mở bước 2 để người dùng tiếp tục đặt lịch. Nếu trợ lý gián đoạn, người dùng vẫn có thể tìm lịch thủ công.

Ví dụ, “sau 17 giờ, dưới 300 nghìn” loại cả lịch lúc 17:00 và lịch giá 300.000 đồng. “Bỏ giới hạn phí” chỉ xóa ràng buộc về phí. Các thẻ cũ hết hiệu lực.

## Giới hạn

SVM 2 mặc định tắt. Khi được bật, mô hình chỉ gợi ý khoa từ tên dịch vụ và chờ người dùng xác nhận. Trợ lý không suy khoa từ triệu chứng, chẩn đoán, kê đơn, giữ chỗ hay tự tạo, đổi hoặc hủy lịch.

Xem thêm [các mô-đun FastAPI](app/), [lược đồ PostgreSQL trên Neon](alembic/versions/) và [giao tiếp giữa Web và AI Service](../../contracts/http/ai-examples/).
