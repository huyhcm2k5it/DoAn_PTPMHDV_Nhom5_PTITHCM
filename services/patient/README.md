# Patient service

Owner: Quân. Runtime: Node.js 24, Express 5, Mongoose 9, JavaScript CommonJS.

## APIs and authorization

- Health: `GET /health/live`, `GET /health/ready`.
- Profiles: list, search, create, read and update under `/api/v1/patients`.
- The production entrypoint verifies Identity RS256 access tokens. Configure `JWT_PUBLIC_KEY_FILE`, `JWT_ISSUER` and `JWT_AUDIENCE` consistently with Identity.
- Reads and mutations require an ACTIVE Identity projection with the current token version. Create/update additionally require the corresponding short-lived authorization lease and an `Idempotency-Key`.
- MongoDB must select `patient_db`. Storage bootstrap creates the owner collections, technical inbox/outbox and unique user projection index.

## Worker

Run the API with `npm start` and the separate worker with `npm run worker`. Set `MONGODB_URI` and `AMQP_URL`; the latter supports `amqps://` for TLS.

The worker consumes `IdentityAccessChanged` from `evt.patient.v1`, updates the local access projection and publishes `PatientAccessChanged` from the durable outbox. Starting only the API does not synchronize account permissions.

Identity's canonical registration state is `UNVERIFIED`; queued legacy `PENDING_VERIFICATION` is accepted as inactive. Duplicate messages are idempotent, older versions cannot replace newer permissions, and conflicting content is quarantined. Delivery ACK follows committed projection or committed retry/quarantine storage. An unavailable database leaves the delivery unacked.

The worker drains durable retries and publishes quarantine to `dlq.patient.v1`, preserving the original message ID and bytes. Broker startup failure releases Mongo; server cancellation closes the worker connection so the process supervisor can restart it. Compose enables `restart: unless-stopped` for the main worker.

## Verification

From this service: `npm ci`, `npm run format:check`, `npm run check`, `npm test`.

From `tests/mongo`: `npm ci --ignore-scripts`, `npm test`. `patient-identity-projection.test.js` covers onboarding, authorization denial, version conflicts, concurrent delivery and lifecycle failures using a temporary MongoDB replica set.

`patient-broker.integration.js` additionally requires a real broker URL in `TEST_AMQP_URL` selecting an isolated `quan-ci-*` vhost. It verifies live delivery, consumer restart and quarantine. CI gives Patient and Pharmacy separate vhosts; never point these tests at the shared application vhost.

The isolated nine-service stack is started from the repository root with `python tools/be/start_test_stack.py`; it derives local test credentials and keys without reading owner env files. Its gateway listens on `127.0.0.1:18080`. Health readiness alone does not prove all business journeys.

## PT-004 care authorization handoff

`createApp({ authorizeCareRead })` accepts Huy's trusted Clinical/Diagnostic adapter with signature `async ({ authContext, patientId }) => boolean`. It must verify the authenticated user's current relationship to that exact patient and recheck revocation on every read. Missing/stale evidence must throw; explicit denial returns false. Do not use a role, token scope or client-provided header as care evidence, query another owner's database, or add a synchronous HTTP service chain. Only a literal boolean true permits access.

The default scoped policy checks current Identity status/tokenVersion and intersects token/projection capabilities before invoking the adapter. DOCTOR and LAB_TECH/LAB_REVIEW then receive only id/fullName/birthDate/sex (null when absent). Owner and RECEPTION keep their existing full-profile response; a revoked RECEPTION capability cannot expose full fields through a remaining LAB capability.

The production entrypoint has no care adapter until Huy supplies it. DOCTOR/LAB reads therefore return 503 safely. This change is **Patient-side ready / Clinical-Diagnostic authorization integration pending**; no runtime mock, new event, database table, migration or FE change is included. Callback failures/invalid responses return generic 503 without forwarding internal error content; explicit denial/revocation returns 403. Patient ownership failures remain 404.
