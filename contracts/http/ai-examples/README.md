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

## Chạy mẫu cục bộ

| Tệp                                    | Cách dùng                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [conversation.json](conversation.json) | Tạo phiên, tìm lịch, gửi lại nguyên lượt `find` để nhận cùng phản hồi, chọn thẻ và gửi phản hồi chỉ cho xem xét |
| [edge-cases.json](edge-cases.json)     | Các ca độc lập cho mã yêu cầu dùng lại, phiên bản cũ, thẻ cũ, không có lịch và lỗi nguồn                        |
| [system.json](system.json)             | Mẫu phản hồi nội bộ khi chưa sẵn sàng, sẵn sàng và xem chỉ số chưa đo                                           |

Từ `services/ai/`, sau khi [cài môi trường](../../../services/ai/README.md#chay-fastapi), khởi động riêng máy chủ mẫu trên loopback.

```powershell
.\.venv\Scripts\python.exe -m uvicorn mock_api:app --host 127.0.0.1 --port 8011
```

Trong cửa sổ PowerShell thứ hai tại cùng thư mục, gửi mẫu qua đường dẫn giống Web.

```powershell
$cases = Get-Content -Raw -Encoding UTF8 ../../contracts/http/ai-examples/conversation.json | ConvertFrom-Json
foreach ($case in $cases) {
  $body = $case.body | ConvertTo-Json -Depth 10
  Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8011/api/v1$($case.path)" -Body ([Text.Encoding]::UTF8.GetBytes($body)) -ContentType 'application/json'
}
```

Máy chủ mẫu chỉ phát lại đúng `path` và `body` của các ca POST, kể cả UUID. Ca chưa có trả `422 MOCK_CASE_NOT_FOUND`. Không gửi token hay dữ liệu thật. Máy chủ này không xác thực, lưu phiên, gọi mô hình hoặc kiểm tra tình trạng đặt lịch. Kết quả phát lại không chứng minh hệ thống đã xử lý được gửi trùng, thẻ cũ hoặc thay đổi giá. Những hành vi đó cần [kiểm thử tích hợp](../../../services/ai/tests/) khi có các dịch vụ thật.
