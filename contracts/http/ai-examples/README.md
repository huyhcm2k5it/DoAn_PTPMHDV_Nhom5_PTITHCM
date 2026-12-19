# Giao tiếp giữa Web và HQH Care AI

Huy phụ trách hợp đồng dự kiến tại `contracts/http/ai.openapi.json`, `services/ai/app/schemas.py` và các mẫu dùng chung. Đây là kế hoạch tích hợp theo [phân công cuối kỳ](../../../services/ai/docs/). Thư mục hiện chưa có hợp đồng thực thi.

## Ba tuyến bệnh nhân

Hưng cấu hình Envoy bỏ tiền tố `/api/v1` trước khi chuyển tiếp đến FastAPI. Xác thực qua Identity (IA-010) và kiểm tra chủ phiên trước khi đọc hoặc ghi.

| API Web gọi qua Envoy                      | Phụ trách | Phản hồi dự kiến                                                      |
| ------------------------------------------ | --------- | --------------------------------------------------------------------- |
| `POST /api/v1/chat/sessions`               | Quân      | `201`, trả `session_id` và thông tin cần cho lượt đầu                 |
| `POST /api/v1/chat/sessions/{id}/messages` | Quân      | `200`, trả hành động, câu trả lời, phiên bản ngữ cảnh và tối đa 3 thẻ |
| `POST /api/v1/chat/feedback`               | Hưng      | `201` khi phản hồi thuộc đúng tin nhắn của người dùng                 |

Huy phụ trách hai tuyến nội bộ. `GET /ai/health` trả `200` khi sẵn sàng hoặc `503` khi chưa thể phục vụ. `GET /admin/models` yêu cầu quyền quản trị, trả phiên bản và chỉ số đã đo. Chỉ số chưa đo để `null`.

## Các điểm cần chốt khi viết OpenAPI

- Đối chiếu bản `chat-v1.1` của hồ sơ thiết kế với phân công mới. Thống nhất `text`, `locale`, `request_id`, cách cấp và cập nhật `context_version` cùng `suggestion_id` của từng thẻ. Bổ sung các trường còn thiếu vào lược đồ trước khi Web gửi.
- Sau khi xác minh chủ phiên, kiểm tra tin gửi lại trước khi so phiên bản. Cùng mã và nội dung trả kết quả đã lưu. Cùng mã nhưng nội dung khác trả `409`. Loại kết quả cũ nếu ngữ cảnh đã đổi.
- Với `HANDOFF`, kiểm tra lại phiên, thẻ, giá và chỗ. Ánh xạ dữ liệu sang [tham số bước 2 của Web](../../../apps/web/src/features/chat/). Chat không gọi API giữ chỗ.
- Tách quyền cho xem xét góp ý khỏi quyền dùng mẫu để học. Nếu chưa có sự đồng ý riêng cho huấn luyện, loại mẫu khỏi bộ học.

Chỉ dùng dữ liệu giả lập trong mẫu. Chuẩn bị ca thành công, gửi lại, xung đột, thẻ cũ, thay đổi giá, hết chỗ, không có lịch phù hợp và lỗi nguồn. Xem [kịch bản đối chiếu](../../../services/ai/tests/).
