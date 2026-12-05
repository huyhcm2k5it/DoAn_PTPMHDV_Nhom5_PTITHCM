"""Structural validation plus representative positive/negative schema checks."""
import json, sys
from pathlib import Path
from openapi_spec_validator import validate
from jsonschema import Draft202012Validator, FormatChecker

root = Path(__file__).resolve().parents[2]
doc = json.loads((root / "contracts/http/catalog.openapi.json").read_text(encoding="utf-8"))
validate(doc)
assert sorted(v["operationId"] for p in doc["paths"].values() for v in p.values()) == [f"CA_{i:03}" for i in range(1, 9)]
schema = {"$ref": "#/components/schemas/PriceInput", "components": doc["components"]}
check = Draft202012Validator(schema, format_checker=FormatChecker())
sample = {"itemType": "EXAM", "itemId": "00000000-0000-4000-8000-000000000201", "amountVnd": 0, "effectiveFrom": "2026-11-10T00:00:00Z"}
check.validate(sample)
replacement = dict(sample, replacesPriceVersionId="00000000-0000-4000-8000-000000000301")
check.validate(replacement)
for bad in [dict(replacement, effectiveTo="2026-11-11T00:00:00Z"), dict(replacement, effectiveTo=None), dict(replacement, replacesPriceVersionId=None), dict(replacement, replacesPriceVersionId="bad")]:
    assert list(check.iter_errors(bad)), bad
price_version = doc["components"]["schemas"]["PriceVersion"]
assert {"withdrawnAt", "replacedBy", "withdrawnBy", "withdrawalRecordedAt"} <= price_version["properties"].keys()
assert "replacesPriceVersionId" not in price_version["properties"]
Draft202012Validator({"$ref": "#/components/schemas/Error", "components": doc["components"]}).validate({
    "error": {"code": "PRICE_VERSION_CONFLICT", "message": "Source price version has changed"},
    "meta": {"correlationId": "replacement-conflict"},
})
for bad in [dict(sample, amountVnd=-1), dict(sample, amountVnd=1.5), dict(sample, role="ADMIN"), dict(sample, itemId="bad"), {k:v for k,v in sample.items() if k!="amountVnd"}]:
    assert list(check.iter_errors(bad)), bad
print("Catalog OpenAPI 3.1.1: valid; 8 operations; create/replacement requests, withdrawal metadata and conflict error checked")
if len(sys.argv)>1:
    fixtures=json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    expected={"DepartmentsResponse","DoctorsResponse","ServicesResponse","MedicinesResponse","LabTestsResponse","PriceResponse","PriceHistoryResponse","Error"}
    assert set(fixtures)==expected
    for name,body in fixtures.items():
        response_schema={"$ref":f"#/components/schemas/{name}","components":doc["components"]}
        Draft202012Validator(response_schema,format_checker=FormatChecker()).validate(body)
    print("PASS: all seven real PostgreSQL-backed HTTP response schemas + error envelope")
