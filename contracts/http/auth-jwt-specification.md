# ĐẶC TẢ HỢP ĐỒNG XÁC THỰC VÀ PHÂN QUYỀN (JWT & CAPABILITIES) — HQH Care

- **Owner phụ trách phát hành:** Hưng (Identity Service)
- **Các bên tiêu thụ:** Envoy Gateway, 8 microservices, Web Shell (Quân), Android App (Hưng)
- **Chuẩn mã hóa:** RS256 (RSA Signature with SHA-256)

---

## 1. Cặp khóa RSA (Asymmetric Keys)
- **Identity Service:** Nắm giữ `jwt_private.pem` (2048-bit RSA) để ký token khi người dùng đăng nhập (`IA-004`) hoặc refresh (`IA-005`). **Tuyệt đối không commit private key lên Git.**
- **Envoy Gateway & các Microservices:** Nhận file `jwt_public.pem` qua cấu hình môi trường `JWT_PUBLIC_KEY_FILE` để kiểm tra chữ ký độc lập, không gọi HTTP về Identity.

---

## 2. Định dạng Access Token (Bearer Token)
- **Thời hạn sống (`exp`):** 15 phút (900 giây) kể từ thời điểm phát hành (`iat`).
- **Header:**
  ```json
  {
    "alg": "RS256",
    "typ": "JWT"
  }
  ```

- **Payload (Claims):**
  ```json
  {
    "iss": "umc-care-identity",
    "aud": "umc-care-services",
    "sub": "00000000-0000-4000-8000-000000000901",
    "actorType": "STAFF",
    "capabilities": ["RECEPTION", "CASHIER"],
    "tokenVersion": 1,
    "iat": 1729339200,
    "exp": 1729340100
  }
  ```
- **Ý nghĩa các trường:**
  * `iss`: Cố định `"umc-care-identity"`.
  * `aud`: Cố định `"umc-care-services"` (hoặc tên service cụ thể khi verify).
  * `sub`: UUID duy nhất của tài khoản người dùng tại Identity.
  * `actorType`: Một trong 3 giá trị: `"PATIENT"` | `"DOCTOR"` | `"STAFF"`.
  * `capabilities`: Mảng danh sách chuỗi các quyền được cấp cho tài khoản `STAFF`. Với `PATIENT` và `DOCTOR`, mảng này để trống `[]`.
  * `tokenVersion`: Số nguyên dương (khởi tạo là 1). Khi user đổi mật khẩu, đăng xuất hoặc bị quản trị viên thu hồi quyền, `tokenVersion` trong DB Identity sẽ tăng lên.

---

## 3. Header đặc thù: Authorization Lease (`X-Authorization-Lease`)
- Áp dụng cho các thao tác nhạy cảm (như `CA-004` cập nhật giá, ký duyệt hồ sơ bệnh án, duyệt kết quả LAB, xuất kho thuốc, hủy lịch hoàn tiền).
- Client gọi `IA-010` (`GET /api/v1/auth/session`) để xin Lease token trước khi thực hiện hành động.
- **Thời hạn sống:** Tối đa **30 giây**.
- **Payload mẫu:**
  ```json
  {
    "iss": "umc-care-identity",
    "aud": "umc-care-services",
    "sub": "00000000-0000-4000-8000-000000000901",
    "action": "CA-004",
    "tokenVersion": 1,
    "iat": 1729339200,
    "exp": 1729339230
  }
  ```
- Nếu Lease hết hạn, service trả mã lỗi `401 AUTHZ_LEASE_EXPIRED`. Client phải xin Lease mới để retry (giữ nguyên `Idempotency-Key`).

---

## 4. Ma trận Capabilities của STAFF

| Capability | Mục đích nghiệp vụ | Danh sách API chính liên quan |
| :--- | :--- | :--- |
| `RECEPTION` | Tiếp nhận bệnh nhân tại quầy, tạo hồ sơ hộ, đặt lịch hộ, check-in lấy số thứ tự | `PT-002`, `PT-003`, `AP-013` |
| `LAB_TECH` | Tiếp nhận order xét nghiệm, lấy mẫu, từ chối mẫu, nhập kết quả nháp | `DI-002` đến `DI-008` |
| `LAB_REVIEW`| Duyệt và công bố kết quả xét nghiệm (**Quy tắc 2 người: người đã nhập nháp không được tự duyệt**) | `DI-009` đến `DI-011` |
| `PHARMACY` | Quản lý kho dược, giữ thuốc theo đơn (`MED_HOLD`), xuất và xác nhận cấp phát thuốc | `PH-001` đến `PH-008` |
| `CASHIER` | Xem danh sách khoản thu viện phí, thu tiền mặt/POS tại quầy, xuất biên lai, xử lý hoàn tiền | `BI-003`, `BI-005` đến `BI-009` |
| `ADMIN` | Quản trị phòng/ca/danh mục, phân quyền nhân viên, tra cứu audit log | `IA-011`, `IA-012`, `IA-013` |

---

## 5. Sự kiện đồng bộ: `IdentityAccessChanged` (RabbitMQ)
Khi tài khoản thay đổi quyền hoặc tăng `tokenVersion`, Identity bắn sự kiện:
- **Exchange:** `umc.events.identity.v1`
- **Routing Key:** `identity.identity-access-changed.v1`
- **Payload:**
  ```json
  {
    "userId": "00000000-0000-4000-8000-000000000901",
    "status": "ACTIVE",
    "actorType": "STAFF",
    "capabilities": ["RECEPTION", "CASHIER"],
    "tokenVersion": 2,
    "phoneVerified": true,
    "version": 2
  }
  ```

---

## 6. SERVICE token cho BI-007

POST `/api/v1/refunds` nhận một trong hai cặp header: access token của
STAFF[CASHIER] cùng lease BI-007, hoặc SERVICE token cùng lease BI-007.
Các API Billing khác từ chối SERVICE token. Định dạng body và response giữ nguyên.

SERVICE token được Identity ký RS256 với issuer `umc-care-identity`, audience
`umc-care-services`, `tokenType=SERVICE`, `actorType=SERVICE`,
`serviceName=appointment|diagnostic|pharmacy`, `scope=["BI-007"]`, `iat`, `exp`
nguyên và `tokenVersion` nguyên dương. `sub` là UUIDv5 theo NAMESPACE_URL với
tên `umc-care:service:<serviceName>`; thời hạn tối đa 300 giây.
Lease tách riêng có `tokenType=LEASE`, `action=BI-007`, cùng `sub` và
`tokenVersion`; thời hạn tối đa 30 giây và không có leeway. Không dùng SERVICE
token làm access token hoặc lease.

Quản trị viên owner chạy trong thư mục Identity:

```powershell
python manage.py issue_refund_service_token appointment
```

Lệnh trả JSON chứa `serviceToken`, `authorizationLease`, `expiresInSeconds`
và `leaseExpiresInSeconds`. Chỉ cấp tại máy quản trị giữ khóa Identity;
không có endpoint cấp công khai, không chia sẻ private key và không ghi token
vào Git/log. Lệnh không tạo tài khoản SERVICE trong bảng User.
Chạy lại lệnh khi cần cặp token mới, giữ nguyên Idempotency-Key và payload
của ý định retry. CLI chỉ cấp tokenVersion 1; việc đổi giá trị này không phải
cơ chế thu hồi service token. Token nội bộ tự hết hạn trong tối đa 300 giây.

Billing đối chiếu serviceName với owner của sourceType và kiểm bằng chứng hủy
cùng sourceId/sourceRevision/cancellationId trước khi tạo refund. SERVICE chỉ
được yêu cầu hoàn cho nguồn do mình sở hữu; không được thực hiện BI-008.

## 7. Projection quyền và bootstrap Billing

Billing nhận IdentityAccessChanged qua `evt.billing.v1`, lưu projection và
inbox trong cùng transaction. Event cũ không ghi đè phiên bản mới; message
trùng khác nội dung hoặc cùng phiên bản khác payload bị quarantine.
Với người dùng, tài khoản phải ACTIVE, actor và tokenVersion phải khớp;
capability hiệu lực là giao của JWT và projection. Thiếu projection hoặc lỗi
DB trả `503 ACCESS_PROJECTION_UNAVAILABLE`; không dùng JWT làm fallback.

Sau khi áp dụng migration Billing `0009_identity_access_projection` và khởi
động Billing worker, quản trị viên Identity chạy:

```powershell
python manage.py republish_identity_access
```

Lệnh tăng accessVersion và ghi event hiện tại của mỗi tài khoản vào outbox;
Identity worker đảm nhiệm phát. Chạy lại an toàn theo cơ chế version tăng.
Chờ đồng bộ projection trước khi nghiệm thu API người dùng; không đọc chéo DB.
Lease IA-012 bắt buộc iat/exp nguyên, tokenVersion nguyên dương và
`0 < exp - iat <= 30`; lease hết hạn trả `401 AUTHZ_LEASE_EXPIRED`.
