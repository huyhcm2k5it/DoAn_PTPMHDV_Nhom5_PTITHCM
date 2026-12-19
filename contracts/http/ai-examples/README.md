# Giao tiếp giữa Web và HQH Care AI

Huy phụ trách [OpenAPI 1.2.0](../ai.openapi.json), `services/ai/app/schemas.py` và các mẫu dùng chung. Hợp đồng mô tả năm tuyến đích theo [phân công cuối kỳ](../../../services/ai/docs/). Swagger của FastAPI chỉ hiển thị các tuyến đã triển khai.

## Ba tuyến bệnh nhân

Hưng cấu hình Envoy bỏ tiền tố `/api/v1` trước khi chuyển tiếp đến FastAPI. Xác thực qua Identity (IA-010) và kiểm tra chủ phiên trước khi đọc hoặc ghi.

| API Web gọi qua Envoy                      | Phụ trách | Phản hồi dự kiến                                                      |
| ------------------------------------------ | --------- | --------------------------------------------------------------------- |
| `POST /api/v1/chat/sessions`               | Quân      | `201`, trả `session_id` và thông tin cần cho lượt đầu                 |
| `POST /api/v1/chat/sessions/{id}/messages` | Quân      | `200`, trả hành động, câu trả lời, phiên bản ngữ cảnh và tối đa 3 thẻ |
| `POST /api/v1/chat/feedback`               | Hưng      | `201` khi phản hồi thuộc đúng tin nhắn của người dùng                 |

Huy phụ trách hai tuyến nội bộ. `GET /ai/health` trả `200` khi sẵn sàng hoặc `503` khi chưa thể phục vụ. `GET /admin/models` yêu cầu quyền quản trị, trả phiên bản và chỉ số đã đo. Chỉ số chưa đo để `null`.

## Thay đổi từ bản thiết kế chat-v1.1

- Phiên mới bắt đầu ở `context_version = 0`. Mỗi lượt Web gửi `text`, `locale`, `request_id` và phiên bản nhận gần nhất. Khi bấm thẻ, gửi thêm `suggestion_id` từ thẻ đang hiển thị. Tin văn bản thuần bỏ trường này.
- Sau khi xác minh chủ phiên, kiểm tra tin gửi lại trước khi so phiên bản. Cùng mã và nội dung trả kết quả đã lưu. Cùng mã nhưng nội dung khác trả `409`. Loại kết quả cũ nếu ngữ cảnh đã đổi.
- Với `HANDOFF`, kiểm tra lại phiên, thẻ, giá và chỗ. Chỉ trả đúng một thẻ. Lấy `department_id`, `service_id`, `doctor_id`, `slot_id` và ngày của `start_at` theo múi giờ Việt Nam để [mở bước 2 của Web](../../../apps/web/src/features/chat/). Chat không gọi API giữ chỗ.
- `consent_to_review` cho phép rà soát. Chỉ nhận nội dung sửa nếu quyền này được cấp. `consent_to_train` mặc định là `false` và chỉ có thể bật khi cho phép rà soát. Dù được phép học, mẫu vẫn cần khử định danh và duyệt trước khi xuất.

Chỉ dùng dữ liệu giả lập trong mẫu. Chuẩn bị ca thành công, gửi lại, xung đột, thẻ cũ, thay đổi giá, hết chỗ, không có lịch phù hợp và lỗi nguồn. Xem [kịch bản đối chiếu](../../../services/ai/tests/).
