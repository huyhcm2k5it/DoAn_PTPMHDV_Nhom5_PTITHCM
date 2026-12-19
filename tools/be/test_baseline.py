"""Regression checks for the backend baseline."""
from check_baseline import source_checksum
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class BaselineTests(unittest.TestCase):
    def test_every_interface_and_decision(self):
        manifest = json.loads((ROOT / "contracts/be-baseline-manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(len(manifest["http"]), 89)
        self.assertEqual(len({row["id"] for row in manifest["http"]}), 89)
        self.assertEqual(sum(row["profile"] == "normal" for row in manifest["http"]), 86)
        self.assertEqual(len(manifest["events"]), 20)
        self.assertEqual(len(manifest["commands"]), 5)
        self.assertEqual(set(manifest["decisions"]), {f"C{i:02}" for i in range(1, 11)})
        self.assertEqual(manifest["ownerApproval"], "PENDING_REVIEW")

    def test_patient_read_policy_matches_openapi(self):
        spec = json.loads((ROOT / "contracts/http/patient.openapi.json").read_text(encoding="utf-8"))
        operation = spec["paths"]["/api/v1/patients/{patientId}"]["get"]
        manifest = json.loads((ROOT / "contracts/be-baseline-manifest.json").read_text(encoding="utf-8"))
        read = next(row for row in manifest["http"] if row["id"] == "PT-004")
        self.assertEqual(read["actor"], operation["x-actor-policy"])

    def test_source_hashes_match(self):
        manifest = json.loads((ROOT / "contracts/be-baseline-manifest.json").read_text(encoding="utf-8"))
        for source in manifest["sources"]:
            with self.subTest(source=source["path"]):
                actual = source_checksum(ROOT / source["path"])
                self.assertEqual(actual, source["sha256"])


if __name__ == "__main__":
    unittest.main()
