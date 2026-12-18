# Mẫu yêu cầu và phản hồi của HQH Care AI

Huy phụ trách các mẫu dùng chung giữa [Web](../../../apps/web/src/features/chat/) và [AI Service](../../../services/ai/). Hợp đồng OpenAPI dự kiến đặt ở `contracts/http/ai.openapi.json`.

## Các tuyến bệnh nhân qua Envoy

- `POST /api/v1/chat/sessions` tạo phiên và trả `201` cùng `session_id`.
- `POST /api/v1/chat/sessions/{id}/messages` nhận `request_id`, `text`, `context_version` và `suggestion_id` khi chọn thẻ. Trả `200` kèm hành động và danh sách thẻ.
- `POST /api/v1/chat/feedback` ghi phản hồi cho tin thuộc phiên của người dùng và trả `201`.

Envoy bỏ tiền tố `/api/v1` trước khi chuyển tiếp. Mẫu cần bao gồm gửi lại cùng mã và nội dung, dùng lại mã với nội dung khác (`409`), thẻ cũ và trường hợp nguồn lịch không phản hồi. Chỉ dùng dữ liệu giả lập.
