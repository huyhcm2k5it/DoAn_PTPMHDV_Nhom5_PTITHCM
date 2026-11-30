# Clinical

Owner: Huy. Go/Echo/pgx, with domain and application ports independent from drivers. The service now covers CL-001–011 across worklist, visit notes, LAB requests, prescriptions, signing and patient medical-record reads.

| Operation | Behavior |
| --- | --- |
| CL-001 `GET /api/v1/clinical/worklist` | Own doctor's visits with Asia/Ho_Chi_Minh date/state filters and pagination. `waitingTickets`/`waitingTotal` separately expose that doctor's WAITING/CALLED ticket snapshots for active patients. Date/state filters apply to visits only. Called tickets appear first; row order is not a queue number. `operationId` reads that doctor's start request even before a visit exists. Appointment remains the authority for accepting a claim. |
| CL-002 `POST /api/v1/visits/start` | Atomically writes PENDING start request, idempotency response and ClaimQueueTicket outbox. Returns `202`, `Location` and `statusUrl`; no visit exists yet. |
| CL-003 `GET /api/v1/visits/{visitId}` | Assigned doctor reads drafts. A patient can read only their owned SIGNED visit and its latest saved note. |
| CL-004 `PUT /api/v1/visits/{visitId}/draft` | Replaces all four fields using expectedVersion and Idempotency-Key, creates an immutable note revision and increments visit version. |
| CL-011 `GET /api/v1/patients/{patientId}/medical-records` | Paginated, no-store records for the patient owner or a doctor with a current active treatment relationship: signed visits, the latest note saved by signing time, FINAL prescriptions and published LAB references only. |

An ACCEPTED QueueTicketClaimed event creates one FIRST visit per appointment; RETURN resumes the same eligible visit once. REJECTED creates no visit. Both message ID and business result are deduplicated; conflicting terminal results are quarantined. A stale draft returns 409 and SIGNED visits cannot be edited.

Assigned-doctor detail, mutations and their successful replays require an active visit grant. Missing evidence returns 503 and explicit revocation returns 403. The worklist lists active grants only. Signing preserves the grant so finalizing the prepared prescription remains possible. Use the owner reconciliation command for verified legacy visits before connecting the doctor UI.

## Run with online services

From the repository root, load `CLINICAL_DATABASE_URL` from Huy's private env as the process `DATABASE_URL`. It must select `clinical_db` on Neon with `sslmode=require`. Configure the RSA public key supplied by Hưng. This service never reads another service's database. The placeholders below are examples, not usable credentials.

```powershell
$env:DATABASE_URL='postgresql://REPLACE_USER:REPLACE_PASSWORD@REPLACE_NEON_HOST/clinical_db?sslmode=require'
$env:JWT_ISSUER='YOUR_IDENTITY_ISSUER'
$env:JWT_AUDIENCE='YOUR_API_AUDIENCE'
$env:JWT_PUBLIC_KEY_FILE='C:/absolute/path/to/identity-public.pem'
./tools/huy/go.ps1 clinical run ./cmd/migrate
./tools/huy/go.ps1 clinical run ./cmd/api
```

`LISTEN_ADDR` defaults to `127.0.0.1:8008`. All JWT settings must be configured together; absent JWT configuration leaves business endpoints fail-closed with 503. The token must be RS256, have the configured issuer/audience/expiry, UUID subject, actorType and tokenVersion. IdentityAccessChanged updates the local account projection; revocation or a changed tokenVersion blocks access. CL-002 and CL-004 use Bearer auth according to CSV v5.2, without adding an authorization-lease requirement.

Health live checks the process. Health ready checks Clinical's schema migration; it does not certify queue projections, Gateway, Identity or end-to-end integration. HTTP errors use `error.code`, `error.message` and `meta.correlationId`. Logs include route templates/message IDs/correlationId, never medical-note bodies or tokens.

## Ticket handoff and fake fixtures

The claim command requires patientId although CL-002 accepts only ticketId, doctorId and version. The worker reads versioned `QueueTicketChanged` snapshots from Appointment and still waits for an authoritative `QueueTicketClaimed` result before creating a visit. The operator-only importer remains available for a trusted Appointment export.

```powershell
./tools/huy/go.ps1 clinical run ./cmd/import-tickets -file PATH_TO_TRUSTED_APPOINTMENT_EXPORT.json
```

Only import a trusted Appointment export. `doctorId` identifies the Catalog doctor while `doctorUserId` is the JWT subject. The API verifies their mapping from this snapshot, never from patientId supplied by a browser. Missing projection returns 503; the actual Appointment consumer must still validate ticket version/assignment when claiming.

Migration commands update the schema only. The runtime no longer includes a demo seed command or fictional access/ticket insertion. Business data is maintained in the group online database; import only trusted owner exports for projections. Test fixtures are used only by tests and are not a fallback for online data.

## Worker and RabbitMQ

After migration, start the worker with the same online database URL and Quân's shared `UMC_AMQP_URL`. Use the actual CloudAMQP vhost:

```powershell
$env:RABBITMQ_URL='amqps://REPLACE_USER:REPLACE_PASSWORD@REPLACE_BROKER_HOST:5671/REPLACE_VHOST'
./tools/huy/go.ps1 clinical run ./cmd/worker
```

Quân provisions the shared topology/ACLs. Incoming queue `evt.clinical.v1` binds `appointment.queue-ticket-claimed.v1`, `identity.identity-access-changed.v1` and `patient.patient-access-changed.v1` to their producer exchanges. Clinical publishes ClaimQueueTicket to `umc.commands.clinical.v1` with routing key `appointment.claim-queue-ticket.v1`; Appointment's `cmd.appointment.v1` must be bound. The technical quarantine exchange `umc.deadletters.clinical.v1` routes `clinical.quarantine.v1` to restricted queue `dlq.clinical.v1`.

`CLINICAL_DECLARE_TOPOLOGY=1` optionally creates Clinical-owned exchanges/queues/bindings for development; foreign producer exchanges must already exist. Production workers normally use pre-provisioned topology. See [the integration contract](../../contracts/http/clinical-integration.md).

The worker uses manual ack, prefetch 10, durable DB retries at 5/15/60 seconds plus jitter, lease-based restart recovery, and quarantine plus a transactional dead-letter outbox. It acks the original delivery only after the effect, retry or quarantine is durable. No hot requeue loop is used. Publisher confirms and mandatory returns keep unconfirmed/unroutable outbox records PENDING. Crash after publish confirmation but before DB commit may redeliver the same message ID; receivers deduplicate it.

## Check the implementation

```powershell
./tools/huy/go.ps1 clinical test ./...
./tools/huy/go.ps1 clinical vet ./...
./tools/huy/go.ps1 clinical build ./...
python tools/huy/test_postgres.py --service clinical
python -m pip install -r tools/huy/contract-requirements.txt
python tools/huy/check_clinical_contract.py .runtime/clinical-http-responses.json
```

The native PostgreSQL runner creates a unique `umc_huy_test_clinical_*` database in a task-owned loopback cluster, runs real transaction/HTTP/concurrency tests, exports non-sensitive response fixtures and removes that exact test database. Override PG_BIN/GO_BIN/HUY_TEST_PG_PORT if needed. Unit tests use no broker. To exercise real AMQP mandatory confirms/returns, set TEST_RABBITMQ_URL to an isolated test broker and run `go test -tags=brokerintegration ./internal/adapters/inbound/amqp` from this service. CI also runs both database and broker integration tags.

For the doctor UI and regression tests, see [Clinical feature](../../apps/web/src/features/clinical/README.md). Run the integrated web app from `apps/web` through the shared Gateway. Queue and authorization projections come from Appointment and Identity.

## Week 3 treatment boundary

CL-005–010 add durable LAB requests, prescription drafts and visit/prescription signing. Every write requires a UUID Idempotency-Key. CL-009 and CL-010 additionally require X-Authorization-Lease: RS256, same issuer/audience/sub/tokenVersion as the caller, action matching the API ID, lifetime at most 30 seconds. A lease refresh retries the same body and key.

CreateLabOrder is stored in the same PostgreSQL transaction as the pending request and visit version. LabOrderResolved is consumed only from Diagnostic's event exchange/routing key. No response from Diagnostic means pending, which blocks signing. Clinical does not call Diagnostic or Billing synchronously. The LAB request hash uses Go JSON canonical map key ordering and excludes requestHash itself.

To replace a REJECTED or FAILED LAB request, read `labRequests[].sourceVersion` from CL-003 visit detail, then send CL-005 with `replacesRequestId`, that value as `expectedSourceVersion`, and a new Idempotency-Key. PENDING requests expose version 0 and cannot be replaced. A version mismatch returns 409; reload detail before retrying. Detail also reports PUBLISHED and CANCELLED terminal LAB states.

Prescription names come from Clinical's trusted Catalog projection. Draft updates replace lines using expectedVersion; quantity must be a positive integer. Visit signing locks the visit and checks all registered LAB requests. FINAL requires a signed visit, at least one line, and no other FINAL prescription. Signed notes and FINAL prescriptions are immutable. Patient detail filters out draft/deleted prescriptions and internal LAB requests.

CL-011 requires an active Identity/PatientAccess projection and a current CL-011 lease. PATIENT reads only their owned profile. DOCTOR reads signed patient history only while Clinical has an unsigned visit assigned to that doctor with an active visit_doctor_grants row. The visit and grant are locked for the read transaction; signing or revoking the current relationship prevents subsequent history reads. A signed historical visit alone grants no full-history access. Missing grant evidence for an open assigned visit returns 503; no current relationship or revoked authority returns 404. This policy is distinct from Diagnostic per-visit published-result access after signing.

`cmd/import-catalog -file trusted-catalog.json` is an operator-only bootstrap while the shared Catalog entity stream is being wired. Input is an array of `{ "kind": "MEDICINE" | "LAB_TEST", "entity": { "id", "code", "name", "unit", "referenceRange", "revision", "status" } }`. Import checks monotonic revisions and rejects conflicting content at the same revision. No public HTTP bootstrap endpoint exists. Medicine/test full CatalogChanged snapshots keep this projection current. Price/checkpoint messages are not used for financial decisions in Clinical; Diagnostic owns lab pricing.

The worker binds `catalog.catalog-changed.v1` on `umc.events.catalog.v1` and `diagnostic.lab-order-resolved.v1`, `diagnostic.lab-result-published.v1`, `diagnostic.lab-cancelled.v1` on `umc.events.diagnostic.v1`. It also accepts the old `lab.order-resolved.v1` route while pending deliveries drain. It retains terminal events received before order resolution and emits one `clinical.visit-return-ready.v1` only when all registered LAB requests have reached a terminal state. It also publishes `clinical.visit-signed.v1` / `clinical.prescription-finalized.v1` on `umc.events.clinical.v1`. Foreign exchanges must be provisioned by the shared topology owner.

Verification: `go test ./...`, `go vet ./...`, and `go test -tags=integration ./internal/adapters/outbound/postgres` with TEST_DATABASE_URL restricted to an isolated umc_huy_test* database. Optional CLINICAL_WEEK3_CONTRACT_RESPONSE_FILE captures actual RSA-authenticated HTTP responses. Tests cover unsigned FINAL rejection, immutable FINAL, atomic single signing event, LAB/signing serialization, required leases, multiple LAB requests and patient privacy. Full Appointment/Billing/Pharmacy/Gateway integration remains dependent on those owners' running adapters.

## Local Docker and delivery/cache model

Run `python tools/be/run.py` from the repository root. It starts the entire group project with the existing three owner env files and online databases, RabbitMQ and Redis. Web: http://127.0.0.1:15173; Gateway uses the port in Quân’s env. No replacement credentials, keys or demo database are generated.

The API applies pending migrations at startup only when `MIGRATE_ON_START=1`, then exposes readiness. `/api healthcheck` reuses the binary for Docker health checks. Manual `/migrate` uses the API image with an overridden entrypoint and `--rm`; no separate migrate service is kept. The RabbitMQ worker remains a separate process and waits for API readiness.

Retries are durable RabbitMQ deliveries handed off through outbox, with bounded prefetch and NotBefore/token/attempt validation. Failure handoff goes to RabbitMQ DLQ through outbox. The new runtime does not query retry_jobs or dead_letters. Stop old binaries before applying the broker delivery migration. Legacy orphaned retry inbox entries are preserved as LEGACY_RETRY_ORPHANED DLQ handoffs; when the old job/body is missing, historicalBodyUnavailable is explicit. They are not automatically replayed.

`REDIS_URL` (or native fallback `UMC_REDIS_URL`) configures the shared Redis endpoint. Clinical cache uses `umc:clinical:v1:*`, TTL 15 seconds and a database-derived record version. Current database permissions and authorization leases are checked before every cache read. Redis failure or malformed cached data falls back to PostgreSQL. Draft data, tokens and settlement decisions are never cached.

## Private patient summary authorization

`GET /internal/patients/{patientId}/care-access` verifies the original Identity access token and current local permission data on every request; it returns only `data.allowed`, never patient demographics or medical data. Patient calls it to authorize PT-004 minimal profile reads. Clinical requires an active patient and either an active attending-visit read grant or an own WAITING/CALLED ticket; Diagnostic requires current LAB capability and an order for the exact patient. No lease is minted and no permission result is cached. The route is not exposed by the gateway; see [internal contract](../../contracts/internal/patient-care-access.openapi.json).
