# HQH Care: chạy luồng tự động bằng Postman Desktop

Import **hai file JSON** trong thư mục này vào workspace HQH Care:

- `hqh-care.flows.postman_collection.json`: 32 request có assertion và nối dữ liệu.
- `hqh-care.local.postman_environment.json`: cấu hình mẫu, không chứa credential thật.

Chọn environment **HQH Care Local - Automated flows**. Điền `patientPhone`,
`patientPassword` ngay trong app bằng tài khoản **PATIENT thử đã ACTIVE**.
`baseUrl` mặc định `http://localhost:8080`, gọi qua Gateway. Không ghi mật khẩu
thật vào file trong repo hoặc chia sẻ bản export environment có credential.

Trong collection **HQH Care - Automated Identity Billing Notification**,
chọn **Run collection**, chọn toàn bộ request, Iterations **1**, rồi **Run**.
Không cần mở và Send từng request. Token/refresh/lease/ID phát sinh chỉ nằm trong
biến local của lần chạy, không lưu ra environment; không in token ra Console.

## Những gì chạy mặc định

Đăng nhập PATIENT → session → rotate refresh → từ chối refresh cũ; kiểm thiếu
token, PATIENT thiếu quyền CASHIER/ADMIN, thiếu lease, phân trang sai; đọc danh
sách thông báo của chính tài khoản. Cần Identity/Billing/Notification API,
worker và projection quyền đã bootstrap. 503 hoặc lỗi Gateway làm test fail,
không được coi là thành công hoặc bỏ qua.

Nếu Runner hiển thị `Environment: none`, bấm **New Run** và chọn lại
**HQH Care Local - Automated flows** trong chính màn hình Runner. Import
environment chưa có nghĩa là nó đã được chọn cho lần chạy. Điền hai biến
patientPhone/patientPassword trong app trước khi Run.

Collection ghi trạng thái abort khi thiếu cấu hình hoặc request không có HTTP
response; các request phụ thuộc sẽ không được gửi dù Runner tiếp tục chuyển
qua mục sau một request bị skip. Không diễn giải 401 của Session sau một login
chưa được gửi là lỗi phân quyền backend. Xem [cơ chế skip của Postman](https://learning.postman.com/latest-v-12/docs/tests-and-scripts/write-scripts/postman-sandbox-reference/pm-execution).

Các luồng mở rộng hiện rõ là **SKIPPED** khi chưa bật; kết quả mặc định không
phải bằng chứng đã chạy thanh toán/hoàn tiền. Không tự chọn charge hoặc refund
trong danh sách để tránh tác động dữ liệu khác.

## Bật các luồng bổ sung bằng environment

| Muốn kiểm | Biến cần điền |
| --- | --- |
| Thu ngân xem khoản thu và hàng chờ hoàn | `runCashier=true`, `cashierPhone`, `cashierPassword` của STAFF có CASHIER |
| Thanh toán mô phỏng qua saga thật | `runPayment=true`, `chargeId` của một charge **OPEN** thuộc PATIENT đang đăng nhập |
| Đánh dấu thông báo đã đọc và replay | `runMarkRead=true`; tài khoản phải có thông báo, hoặc bật luồng payment |
| Hoàn thất bại rồi retry thành công | `runRefund=true`, `runCashier=true`, credential CASHIER và `refundId` đã REQUESTED/FAILED |

Thanh toán tự xin lease BI-004 → tạo payment → retry cùng ý định → đổi payload
cùng key phải bị chặn → poll charge → kiểm payment/saga SUCCEEDED, charge PAID,
receipt đúng payment/amount → chờ Notification nhận event. Mỗi lần chạy tạo ý
định mới; sau khi thành công, lần chạy tiếp cần một charge OPEN mới.

Refund tự đọc expectedVersion → xin lease BI-008 → FAIL → replay FAIL → xin
lease mới → SUCCESS → replay SUCCESS → đối chiếu trạng thái cuối và số attempt
theo transactionId. Đây là thao tác ghi trạng thái trên refund đã chỉ định;
chỉ bật với dữ liệu thử. Refund thành công không chạy lại luồng FAIL được.

Muốn có refundId hợp lệ, hủy nguồn tại service owner theo nghiệp vụ rồi đợi
Billing nhận bằng chứng hủy và tạo refund. Collection này không tự tạo charge,
không hủy lịch/LAB/thuốc, không ghi thẳng DB hoặc giả lập event owner. Nếu
payment cần owner reservation mà worker Appointment/Diagnostic/Pharmacy chưa
chạy, polling sẽ fail thay vì báo 202 là đã thu tiền.

`maxPollAttempts=60`, `pollIntervalMs=1000` mặc định; tối đa 120 lần, khoảng
250–5000 ms. IN_DOUBT chưa phải thành công. Polling hết lượt hoặc FAILED phải
điều tra worker/outbox/inbox; không tạo key khác để thử thu thêm tự động.

## Giới hạn bằng chứng

- Chạy bằng Runner để script setNextRequest thực hiện polling; Send riêng lẻ
  không chạy cả chuỗi.
- Kiểm notification nhìn tối đa 100 bản tin gần nhất của tài khoản thử; giữ
  tài khoản thử ít dữ liệu. Assertion một thông báo dành cho charge mới chỉ
  xác nhận những bản tin thấy được trong lần đọc, không chứng minh exactly-once
  vĩnh viễn trong hệ thống phân tán.
- Không thực hiện OTP email, đổi/reset mật khẩu, thay quyền nhân viên, token
  SERVICE BI-007 hoặc cố tình kill worker/broker. Các ca đó cần kịch bản riêng.
- Chỉ mở environment trong app và thay cấu hình; không phải sửa request/script.
- File tạo từ `python tools/be/generate_postman.py`; chạy lại sẽ ghi đè hai
  artifact JSON mẫu, không ghi đè environment đã import trong app.

## Kiểm tra file trước khi import

```powershell
python tools/be/generate_postman.py
node tools/be/verify_postman_flows.cjs
```

Harness kiểm cú pháp script, cấu hình skip, chaining, polling và các nhánh lỗi
bằng response fixture; không gửi HTTP và không thay thế nghiệm thu backend thật.
