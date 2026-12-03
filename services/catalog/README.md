# Catalog

Go 1.27.0 · Echo 5.4.0 · pgx 5.11.0 · PostgreSQL 18 · Hexagonal Architecture.
Sáu HTTP operation CA-001–006, CatalogChanged v1 snapshot/checkpoint stream, RabbitMQ outbox publisher và bounded Redis cache-aside cho GET đều có implementation. Clinical và Diagnostic cũng có luồng nghiệp vụ riêng; xem từng service README và contract integration để biết giới hạn nối Appointment/Billing/Gateway còn lại.

## Dữ liệu online

Tạo `env/huy.env` từ mẫu. `CATALOG_DATABASE_URL` phải trỏ đúng `catalog_db` trên Neon với `sslmode=require`. Chạy migration trước API; chỉ seed sau khi Huy đã thống nhất dữ liệu demo trên database chung. Nạp `DATABASE_URL` từ file thật vào tiến trình Catalog, rồi khởi chạy migrate, API và worker. Kiểm HTTP qua Gateway của Quân.

```powershell
./tools/huy/go.ps1 -Service catalog run ./cmd/migrate
./tools/huy/go.ps1 -Service catalog run ./cmd/api
```

Đặt public key JWT cùng cặp với Identity cho protected API. Không in DSN chứa mật khẩu vào log.

## Redis của Catalog

Catalog có Redis cache-aside cho GET. Quân quản lý một `UMC_REDIS_URL` online; Compose truyền URL này vào runtime Catalog dưới tên `REDIS_URL` và Appointment dưới tên `APPOINTMENT_REDIS_URL`. Catalog dùng `rediss://` với TLS và namespace khóa `umc:catalog:v1:*`; Appointment dùng namespace riêng.

Trước demo, xác nhận cùng tài khoản Redis có quyền trên cả hai namespace và kiểm cache hit/fallback. Khi Redis lỗi, GET fallback sang PostgreSQL theo giới hạn đã định nghĩa trong phần API bên dưới.

Trên Linux/macOS chạy Go trực tiếp trong `services/catalog`. Khi triển khai container, đặt `LISTEN_ADDR=:8007`; Gateway là điểm truy cập HTTP chung.

Public không cần Identity. Protected không có JWT config thì fail closed: thiếu bearer → 401, có bearer nhưng verifier chưa cấu hình → 503. Không có auth bypass. Xem `contracts/http/catalog-integration.md` để cấu hình key/lease và đối chiếu với Hưng trước tích hợp.

## API và quy tắc

Contract chạy bằng máy: `contracts/http/catalog.openapi.json` (OpenAPI 3.1.1). Nguồn baseline: API86 CSV v5.2 và ERD v5. Không thay file tài liệu gốc.

| Mã     | Method/path                     | Quyền                                             |
| ------ | ------------------------------- | ------------------------------------------------- |
| CA-001 | GET `/api/v1/departments`       | Public                                            |
| CA-002 | GET `/api/v1/doctors`           | Public; departmentId/page/limit                   |
| CA-003 | GET `/api/v1/medical-services`  | Public; departmentId/at                           |
| CA-004 | POST `/api/v1/prices`           | STAFF ADMIN + lease CA-004 + UUID Idempotency-Key |
| CA-005 | GET `/api/v1/catalog/medicines` | DOCTOR; STAFF PHARMACY/ADMIN                      |
| CA-006 | GET `/api/v1/catalog/lab-tests` | DOCTOR; STAFF LAB_TECH/LAB_REVIEW/ADMIN           |

Response `{data,meta:{correlationId}}`; lỗi `{error:{code,message},meta:{correlationId}}`. CA-005/006 `data` là array; ba GET public trả `data.items`, riêng doctors có `data.total`. Không thêm q cho doctors khi chưa đổi baseline.

- Price VND nguyên không âm, immutable, thời điểm mới >= now + 5 phút; độ chính xác tối đa microsecond (phần lẻ giây tối đa 6 chữ số có nghĩa), vượt độ chính xác trả 400 trước khi ghi DB. Khoảng `[effectiveFrom,effectiveTo)`; null/missing end = vô hạn. Không tự cắt khoảng giá cũ khi tạo thông thường. `replacesPriceVersionId` là lệnh thay giá tường minh: ghi withdrawal một lần và kế thừa ngày kết thúc cũ; không sửa snapshot gốc. Trùng → 409 `OVERLAPPING_PRICE_PERIOD`; item không tồn tại/inactive → 400.
- Mỗi cặp type/item khóa trước khi tính revision và ghi. DB exclusion constraint bảo vệ giá không chồng. Cùng actor/key/body chuẩn hóa UTC trả lại bản 201 cũ; actor/key UUID được chuẩn hóa hoa/thường khi khóa; đổi body với key cũ → 409 `IDEMPOTENCY_CONFLICT`.
- Chưa có giá hiệu lực → `price:null`, không phải giá 0. Giá Catalog chỉ để hiển thị, Billing chốt quote/snapshot sau.
- Cache-aside dùng khóa `umc:catalog:v1:{generation}:{filterHash}`, TTL 60 giây ±10% jitter và tối đa dừng trước mốc đổi giá. Cache không lưu quyền truy cập; mỗi request thuốc/xét nghiệm xác minh quyền trước khi đọc cache. Redis timeout 100 ms; circuit breaker mở 15 giây sau ba lỗi; fallback PostgreSQL giới hạn 10 request đồng thời.
- Khi tạo giá thành công, generation cache đổi sau commit. Nếu Redis vắng mặt/lỗi, GET dùng giới hạn fallback; vượt giới hạn trả 503. Chạy native không cấu hình Redis sẽ dùng PostgreSQL trực tiếp.
- `/health/live` chỉ kiểm process; `/health/ready` kiểm kết nối/schema Catalog. Không yêu cầu broker cho GET. Clinical/Diagnostic readiness mới kiểm own DB connectivity.

Migration chỉ thay schema; không có cờ `-seed` hay seed demo trong binary. Dữ liệu nghiệp vụ lấy từ database online do nhóm quản lý. Fixture test nằm riêng trong adapter PostgreSQL, chỉ biên dịch với tag integration.

## Cấu trúc code

`domain` chứa kiểu/quy tắc; `application/ports` chứa inbound/output port trung lập; `application/usecase` điều phối; `adapters/inbound/http` là Echo/JWT; `adapters/outbound/postgres` là pgx/transaction; `cmd` ghép dependency. Không import driver/framework vào lõi, không đọc DB service khác.

Migration hiện có năm version (`000001_catalog` đến `000005_broker_delivery`) với ledger, transaction và advisory lock; đây là runner nhỏ theo dự án, không phải framework migration đầy đủ. Khi thêm version tiếp theo phải kiểm upgrade từ version 2, không sửa file đã áp dụng.

## Kiểm thử

Từ repo (mỗi lệnh Go cho một service):

```powershell
.\tools\huy\go.ps1 -Service catalog test -count=1 ./...
.\tools\huy\go.ps1 -Service catalog vet ./...
.\tools\huy\go.ps1 -Service catalog build ./...
python tools/huy/test_postgres.py
python -m pip install -r tools/huy/contract-requirements.txt
python tools/huy/check_catalog_contract.py .runtime/catalog-http-responses.json
python tools/huy/check_architecture.py
```

`test_postgres.py` dùng PostgreSQL 18 native Windows mặc định; override `PG_BIN`, `GO_BIN`, `HUY_TEST_PG_PORT` khi cần. Nó chỉ init cluster test trong `.runtime/postgres-tests`, bind loopback 55439, tạo/xóa DB tên `umc_huy_test_<random>`, rồi dừng cluster nếu tác vụ đã khởi động. Không dùng service PG đang có. Trust auth chỉ dành cluster test không chứa dữ liệu thật; không triển khai cấu hình này.

Linux/CI có PostgreSQL riêng: set `TEST_DATABASE_URL` vào DB bắt đầu `umc_huy_test`, chạy `go test -tags=integration -count=1 -v ./internal/adapters/outbound/postgres`. Test không tự skip nếu thiếu DB. Unit test thường không được tính thay integration. Bộ DB test chứng minh seed lặp, nullable giá, concurrent key/overlap, rollback khi outbox lỗi, quyền bị thu hồi và cả 6 route qua RSA JWT thật trong fixture test. File response test thật dùng cho JSON Schema validation.

Web feature và kiểm thử dùng runner chung tại `apps/web`. Xem `apps/web/src/features/catalog/README.md` và CI trong `.github/workflows/huy-go.yml` để đối chiếu lệnh chạy.

## Repair a verified doctor mapping

Run Catalog migrations before deploying this version: migration `000003_doctor_mapping` adds doctor revisions and the repair audit. It does not change existing account mappings automatically. The runtime no longer ships a demo seed. Existing online mappings must be verified against the actual Identity owner; missing accounts must not be activated by guesswork.

After verifying the target account with Identity and its ACTIVE DOCTOR projection in Catalog, an owner can repair a reviewed mapping with the Catalog database URL already loaded in `DATABASE_URL`:

```powershell
go run ./cmd/rebind-doctor -doctor-id CATALOG_DOCTOR_UUID -expected-user-id CURRENT_IDENTITY_UUID -identity-user-id VERIFIED_DOCTOR_UUID -operator huy -reason "Verified Identity mapping correction" -apply
```

The command checks the expected old mapping, rejects inactive/non-doctor target accounts, and commits the new revision, audit and CatalogChanged outbox together. Repeating the same successful repair returns the same event/sequence. Snapshot export retains the new doctor revision. A worker must publish the outbox; Appointment must separately repair its own legacy schedule/ticket mappings from verified owner data. This tool never writes another service's DB or manufactures a Clinical claim.

## Local Docker

Use `python tools/be/run.py` from the repository root to run the entire group with the three existing owner env files. Catalog, Clinical and Diagnostic share the online Redis with separate namespaces. The API migrates before readiness when `MIGRATE_ON_START=1`; `/api healthcheck` is the container health check. Manual `/migrate` is a one-shot operation using the API image, not a separate service. Quarantine now uses outbox to deliver failures to RabbitMQ DLQ; migration 000005 preserves historical quarantine metadata before dropping that table.

## Read price history for web administration

GET `/api/v1/prices` (CA-007) accepts optional itemType/itemId and page/limit, returning data.items/total for all immutable revisions. Requires STAFF ADMIN in both the JWT and current Identity projection; no lease is required for this read. It queries the existing price_versions table without schema changes or writes. Runtime migrations have no demo seed command.

## Explicit price replacement

POST prices with `replacesPriceVersionId` and no `effectiveTo` withdraws the selected version exactly at the successor start (at least five minutes ahead, strictly inside the source interval). The new version inherits the original end. A stale/already withdrawn source is 409 `PRICE_VERSION_CONFLICT`. The source amount, revision, from/to and creator remain immutable; history exposes withdrawnAt/replacedBy/withdrawnBy/withdrawalRecordedAt. A per-item lock, exclusion constraint, idempotency record and two ordered outbox events commit atomically. Existing locked quotes and Billing snapshots are never updated. See `docs/ban-giao-hqh-care/price-replacement.md`.
