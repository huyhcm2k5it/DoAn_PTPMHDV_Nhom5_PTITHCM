"""Regenerate the Catalog OpenAPI contract; no business logic runs here."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ref = lambda name: {"$ref": f"#/components/schemas/{name}"}
uuid = {"type": "string", "format": "uuid"}
stamp = {"type": "string", "format": "date-time"}
price_stamp = {**stamp, "pattern": r"T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$", "description": "At most 6 fractional-second digits (PostgreSQL microsecond precision)"}
string = {"type": "string"}
status = {"type": "string", "enum": ["ACTIVE", "INACTIVE"]}

def obj(properties, required=None):
    return {"type": "object", "properties": properties, "required": required or list(properties), "additionalProperties": False}

def array(schema):
    return {"type": "array", "items": schema}

price_input = {"itemType": {"type": "string", "enum": ["EXAM", "LAB", "MEDICINE"]}, "itemId": uuid,
               "amountVnd": {"type": "integer", "format": "int64", "minimum": 0, "maximum": 9223372036854775807},
               "effectiveFrom": price_stamp, "effectiveTo": {**price_stamp, "type": ["string", "null"]}}
price_required = ["itemType", "itemId", "amountVnd", "effectiveFrom"]
price_ref = {"oneOf": [ref("Price"), {"type": "null"}]}
schemas = {
    "Department": obj({"id": uuid, "code": string, "name": string, "status": status}),
    "Doctor": obj({"id": uuid, "departmentId": uuid, "displayName": string, "status": status}),
    "PriceInput": obj({**price_input}, price_required),
    "Price": obj({"priceVersionId": uuid, "revision": {"type": "integer", "minimum": 1}, **price_input}, ["priceVersionId", "revision", *price_required]),
    "PriceResult": obj({"priceVersionId": uuid, "revision": {"type": "integer", "minimum": 1}, "effectiveFrom": stamp}),
    "MedicalService": obj({"id": uuid, "departmentId": uuid, "code": string, "name": string, "status": status, "price": price_ref}),
    "Medicine": obj({"id": uuid, "code": string, "name": string, "unit": string, "strength": string, "form": string, "status": status, "price": price_ref}, ["id", "code", "name", "unit", "status", "price"]),
    "LabTest": obj({"id": uuid, "code": string, "name": string, "specimenType": string, "unit": string, "referenceRange": string, "revision": {"type": "integer", "minimum": 1}, "status": status, "price": price_ref}, ["id", "code", "name", "specimenType", "revision", "status", "price"]),
    "Meta": obj({"correlationId": {"type": "string", "minLength": 1, "maxLength": 100}}),
    "Error": obj({"error": obj({"code": {"type": "string", "enum": ["VALIDATION_ERROR", "UNAUTHENTICATED", "AUTHZ_LEASE_EXPIRED", "FORBIDDEN", "OVERLAPPING_PRICE_PERIOD", "IDEMPOTENCY_CONFLICT", "PRICE_VERSION_CONFLICT", "SERVICE_UNAVAILABLE", "NOT_FOUND", "METHOD_NOT_ALLOWED"]}, "message": string}), "meta": ref("Meta")}),
}
schemas["PriceInput"]["properties"]["replacesPriceVersionId"] = {**uuid, "description": "Explicit source version to replace. Omit effectiveTo; successor inherits source end."}
schemas["PriceInput"]["allOf"] = [{"if": {"required": ["replacesPriceVersionId"]}, "then": {"not": {"required": ["effectiveTo"]}}}]

def envelope(schema):
    return obj({"data": schema, "meta": ref("Meta")})

schemas.update({
    "DepartmentsResponse": envelope(obj({"items": array(ref("Department"))})),
    "DoctorsResponse": envelope(obj({"items": array(ref("Doctor")), "total": {"type": "integer", "minimum": 0}})),
    "ServicesResponse": envelope(obj({"items": array(ref("MedicalService"))})),
    "MedicinesResponse": envelope(array(ref("Medicine"))),
    "LabTestsResponse": envelope(array(ref("LabTest"))),
    "PriceResponse": envelope(ref("PriceResult")),
})

def parameter(name, schema, location="query", required=False, description=""):
    return {"name": name, "in": location, "required": required, "schema": schema, "description": description}

correlation = parameter("X-Correlation-ID", {"type": "string", "pattern": "^[A-Za-z0-9._:-]{1,100}$"}, "header", description="Optional. Missing/unsafe value is replaced by a server UUID.")
department = parameter("departmentId", uuid)
headers = {"X-Correlation-ID": {"description": "Correlation ID for this response", "schema": string}}

def operation(code, summary, response, description, params=None, protected=False, create=False):
    errors = {400: "VALIDATION_ERROR: Invalid input", 503: "SERVICE_UNAVAILABLE: Database or required Identity verification unavailable"}
    if protected:
        errors.update({401: "UNAUTHENTICATED: Missing, invalid or expired bearer", 403: "FORBIDDEN: Insufficient current permission or authorization lease"})
    if create:
        errors[401] = "UNAUTHENTICATED, AUTHZ_LEASE_EXPIRED: Missing, invalid or expired bearer or lease"
        errors[409] = "OVERLAPPING_PRICE_PERIOD or IDEMPOTENCY_CONFLICT; PRICE_VERSION_CONFLICT when the explicitly selected source has changed or does not cover the change time."
    responses = {str(k): {"description": v, "headers": headers, "content": {"application/json": {"schema": ref("Error")}}} for k, v in errors.items()}
    responses["201" if create else "200"] = {"description": "Created (also on an idempotent replay)" if create else "Success", "headers": headers, "content": {"application/json": {"schema": ref(response)}}}
    result = {"operationId": code, "summary": summary, "description": description, "tags": ["Catalog"], "parameters": [correlation, *([parameter("X-Authorization-Lease", string, "header", True)] if create else []), *(params or [])], "security": [{"bearerAuth": [], **({"authorizationLease": []} if create else {})}] if protected else [], "responses": responses}
    if create:
        result["x-authorization-lease"] = {"action": code.replace("_", "-"), "maxAgeSeconds": 30, "expiryLeewaySeconds": 0, "expiredStatus": 401, "expiredCode": "AUTHZ_LEASE_EXPIRED"}
        result["requestBody"] = {"required": True, "content": {"application/json": {"schema": ref("PriceInput"), "example": {"itemType": "EXAM", "itemId": "00000000-0000-4000-8000-000000000201", "amountVnd": 150000, "effectiveFrom": "2026-11-10T02:00:00Z", "effectiveTo": "2026-11-11T02:00:00Z"}}}}
    return result

search = [parameter("q", {"type": "string", "maxLength": 200}, description="Case-insensitive name or code search"), parameter("status", status, description="Defaults to ACTIVE")]
paths = {
    "/api/v1/departments": {"get": operation("CA_001", "List active departments", "DepartmentsResponse", "Public; stable ordering by name/id.")},
    "/api/v1/doctors": {"get": operation("CA_002", "List active doctors", "DoctorsResponse", "Public. Uses Catalog doctorId; never returns Identity user IDs. No name search parameter in the baseline.", [department, parameter("page", {"type": "integer", "minimum": 1, "maximum": 1000000, "default": 1}), parameter("limit", {"type": "integer", "minimum": 1, "maximum": 100, "default": 20})])},
    "/api/v1/medical-services": {"get": operation("CA_003", "List medical services with price effective at a time", "ServicesResponse", "Public. Default at is server now. Price is null when unavailable. Displayed price is not a Billing quote.", [department, parameter("at", stamp)])},
    "/api/v1/prices": {"post": operation("CA_004", "Create an immutable future price version", "PriceResponse", "STAFF with ADMIN in verified JWT and current access projection; requires an RS256 authorization lease for action CA-004, at most 30 seconds. effectiveFrom >= server now + 5 minutes; periods are half-open [from,to), missing/null to is unbounded; no automatic closing of old prices. Price, idempotency response, sequence and outbox insert commit atomically. Same actor/key + canonical body replays original 201, including after effectiveFrom; changed body is 409. Int64 VND; browser form restricts writes to safe integers. Maximum body 64 KiB. Unknown JSON fields are rejected.", [parameter("Idempotency-Key", uuid, "header", True)], True, True)},
    "/api/v1/catalog/medicines": {"get": operation("CA_005", "List medicine catalog", "MedicinesResponse", "DOCTOR or STAFF with PHARMACY/ADMIN, verified against current local access projection. No inventory/stock fields. data is an array.", search, True)},
    "/api/v1/catalog/lab-tests": {"get": operation("CA_006", "List laboratory test catalog", "LabTestsResponse", "DOCTOR or STAFF with LAB_TECH/LAB_REVIEW/ADMIN, verified against current local access projection. data is an array.", search, True)},
}
schemas["PriceVersion"] = obj({"priceVersionId":uuid,"revision":{"type":"integer","minimum":1},**price_input,"itemCode":string,"itemName":string,"createdBy":uuid},["priceVersionId","revision",*price_required,"itemCode","itemName","createdBy"])
schemas["PriceVersion"]["properties"].update({
    "withdrawnAt": {**stamp, "type": ["string", "null"]},
    "replacedBy": string,
    "withdrawnBy": string,
    "withdrawalRecordedAt": {**stamp, "type": ["string", "null"]},
})
paths["/api/v1/prices"]["post"]["summary"] = "Create a future price or explicitly replace a selected price"
paths["/api/v1/prices"]["post"]["description"] += " Optional replacesPriceVersionId explicitly withdraws that immutable snapshot at effectiveFrom, then creates its successor atomically. effectiveFrom must be strictly inside its remaining interval; effectiveTo must be omitted and is inherited. Original amount/from/to/creator are never changed. One-time withdrawal metadata records successor, actor and recorded time. Withdrawal TOMBSTONE and successor UPSERT are committed in the same transaction; no automatic replacement for ordinary creates. A concurrent/stale source returns 409 PRICE_VERSION_CONFLICT."
schemas["PriceHistoryResponse"] = envelope(obj({"items":array(ref("PriceVersion")),"total":{"type":"integer","minimum":0}}))
paths["/api/v1/prices"]["get"] = operation("CA_007","Read immutable price history","PriceHistoryResponse","STAFF ADMIN only; current access projection checked on every read. Includes past, current and future versions. Read-only; no lease required. Stable ordering by effectiveFrom descending, itemType/itemId, revision descending and ID.",[
 parameter("itemType",{"type":"string","enum":["EXAM","LAB","MEDICINE"]}),parameter("itemId",uuid),parameter("page",{"type":"integer","minimum":1,"maximum":1000000,"default":1}),parameter("limit",{"type":"integer","minimum":1,"maximum":100,"default":20})],True)
schemas["CurrentDoctorResponse"] = envelope({"oneOf": [ref("Doctor"), {"type": "null"}]})
paths["/api/v1/catalog/me"] = {"get": operation("CA_008", "Read the signed-in doctor's Catalog profile", "CurrentDoctorResponse", "DOCTOR only; verified JWT subject and current Identity access projection checked. Returns the active doctor mapped by identity_user_id, or data null when unmapped. No caller-supplied user ID. Never returns Identity user IDs. No shared Redis cache; Cache-Control: no-store.", protected=True)}

document = {"openapi": "3.1.1", "info": {"title": "HQH Care - Catalog", "version": "0.1.0", "description": "Week-one implementation contract from API86 v5.2 / ERD v5. Health endpoints are technical and documented separately. JWT/lease claims and event envelope require integration agreement with Identity/Gateway owners."}, "servers": [{"url": "http://127.0.0.1:8007", "description": "Huy local service, before Gateway integration"}], "tags": [{"name": "Catalog"}], "paths": paths, "components": {"schemas": schemas, "securitySchemes": {"bearerAuth": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT RS256"}, "authorizationLease": {"type": "apiKey", "in": "header", "name": "X-Authorization-Lease", "description": "Short-lived signed JWT from Identity; never a caller-declared role"}}}}
target = ROOT / "contracts/http/catalog.openapi.json"
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(target)
