"""Release an immutable, locally trained intent bundle. No remote artifact loading."""

import json
import re
import shutil
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import Engine, text

from app.nlu.intent import IntentModel, load_intent
from app.schemas import Intent, ModelInfo
from training.lock_intent import choose
from training.prepare import digest, read_rows
from training.split import development_data


def version_id(value: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}", value):
        raise ValueError("Invalid release identifier")
    return value


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


@dataclass(frozen=True)
class Dependencies:
    rules: str
    faq: str
    encoder: str | None = None


def check_bundle(folder: Path, dependencies: Dependencies):
    tuned = folder / "tuned"
    lock = read_json(tuned / "selection.lock.json")
    report = read_json(tuned / "validation.json")
    split = read_json(folder / "split.json")
    if report["mode"] != "team" or split["mode"] != "team":
        raise ValueError("Only team data may be released")
    if (
        lock["validation_sha256"] != digest(tuned / "validation.json")
        or lock["split_sha256"] != digest(folder / "split.json")
        or report["split_sha256"] != lock["split_sha256"]
        or report["dataset_sha256"] != split["dataset_sha256"]
    ):
        raise ValueError("The locked dataset or evaluation has changed")
    selected = choose(report["tuning"], lock["models"])
    if selected != lock["selected"] or set(report["labels"]) != set(Intent):
        raise ValueError("Selection or intent labels differ from the locked evaluation")
    params = report["tuning"][selected]
    model = load_intent(folder, encoder_version=dependencies.encoder)
    if list(model.pipeline.classes_) != sorted(report["labels"]):
        raise ValueError("Unexpected model class order")
    return model, report, params


class Registry:
    """Database records point at immutable version folders under a trusted root."""

    def __init__(self, engine: Engine, root: Path):
        self.engine = engine
        self.root = root

    def list_models(self) -> list[ModelInfo]:
        with self.engine.connect() as conn:
            rows = conn.execute(
                text("""
                SELECT v.version, v.dataset_version, v.active, m.value AS macro_f1
                FROM model_versions v LEFT JOIN model_metrics m
                  ON v.version=m.model_version AND m.name='macro_f1' AND m.evaluation='test'
                ORDER BY v.created_at DESC, v.version DESC
            """)
            )
            return [
                ModelInfo(**dict(row._mapping, active=bool(row.active))) for row in rows
            ]

    def publish(self, source: Path, version: str, dataset: str, deps: Dependencies):
        """Register a team run without activating it or copying any raw utterances."""
        dest = self.root / version_id(version)
        version_id(dataset)
        version_id(deps.rules)
        version_id(deps.faq)
        if dest.exists():
            raise FileExistsError("Release directory already exists")
        _, _, split = development_data(source, demo=False)
        chosen = read_json(source / "tuned/selection.lock.json")["selected"]
        if chosen not in ("M1", "M2", "M3"):
            raise ValueError("Unknown model")
        self.root.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=self.root) as tmp:
            bundle = Path(tmp) / "bundle"
            (bundle / "tuned").mkdir(parents=True)
            for name in [
                "split.json",
                "tuned/selection.lock.json",
                "tuned/validation.json",
                f"tuned/{chosen}.joblib",
            ]:
                shutil.copyfile(source / name, bundle / name)
            model, report, params = check_bundle(bundle, deps)
            artifact = report["artifacts"][f"{model.name}.joblib"]
            with self.engine.begin() as conn:
                store_dataset(conn, source, dataset, split, report["split_sha256"])
                conn.execute(
                    text("""
                    INSERT INTO model_versions
                    (version,dataset_version,classifier,artifact_sha256,selection_sha256,rules_version,faq_version)
                    VALUES (:v,:dataset,:model,:artifact,:selection,:rules,:faq)
                """),
                    {
                        "v": version,
                        "dataset": dataset,
                        "model": model.name,
                        "artifact": artifact,
                        "selection": digest(bundle / "tuned/selection.lock.json"),
                        "rules": deps.rules,
                        "faq": deps.faq,
                    },
                )
                settings = {
                    "threshold": model.threshold,
                    "params": params["params"],
                    "labels": model.pipeline.classes_.tolist(),
                    "scikit_learn": report["scikit_learn"],
                    "encoder": report["encoder_version"]
                    if model.name == "M3"
                    else None,
                }
                conn.execute(
                    text("""INSERT INTO model_parameters (model_version,name,value_json)
                                     VALUES (:v,:key,:value)"""),
                    [
                        {
                            "v": version,
                            "key": k,
                            "value": json.dumps(v, allow_nan=False),
                        }
                        for k, v in settings.items()
                    ],
                )
                conn.execute(
                    text("""INSERT INTO model_metrics (model_version,evaluation,name,value)
                                     VALUES (:v,'validation',:key,:value)"""),
                    [
                        {
                            "v": version,
                            "key": k,
                            "value": params["with_clarification"][k],
                        }
                        for k in (
                            "accuracy",
                            "macro_f1",
                            "macro_precision",
                            "macro_recall",
                        )
                    ],
                )
                bundle.rename(dest)

    def load(self, deps: Dependencies, version: str | None = None) -> IntentModel:
        where = "version=:version" if version is not None else "active"
        with self.engine.connect() as conn:
            row = conn.execute(
                text("SELECT * FROM model_versions WHERE " + where),
                {"version": version} if version is not None else {},
            ).one_or_none()
        if row is None:
            raise LookupError("No matching release")
        folder = self.root / version_id(row.version)
        if (row.rules_version, row.faq_version) != (deps.rules, deps.faq):
            raise ValueError(
                "Restore the matching rules and FAQ before loading this model"
            )
        if row.selection_sha256 != digest(folder / "tuned/selection.lock.json"):
            raise ValueError("Untrusted selection record")
        if row.classifier not in ("M1", "M2", "M3") or row.artifact_sha256 != digest(
            folder / "tuned" / f"{row.classifier}.joblib"
        ):
            raise ValueError("Artifact does not match the registry")
        model, _, _ = check_bundle(folder, deps)
        if model.name != row.classifier:
            raise ValueError("Classifier does not match the registry")
        return model

    def activate(self, version: str, deps: Dependencies):
        """Validate before switching. Rollback is activation of a previous version."""
        self.load(deps, version)
        with self.engine.begin() as conn:
            conn.execute(text("UPDATE model_versions SET active=false WHERE active"))
            result = conn.execute(
                text("UPDATE model_versions SET active=true WHERE version=:v"),
                {"v": version},
            )
            if result.rowcount != 1:
                raise LookupError("No matching release")


def store_dataset(conn, folder, dataset, split, split_hash):
    info = {"v": dataset, "sha": split["dataset_sha256"], "split": split_hash}
    existing = conn.execute(
        text(
            "SELECT dataset_sha256,split_sha256 FROM dataset_versions WHERE version=:v"
        ),
        {"v": dataset},
    ).first()
    if existing:
        if tuple(existing) != (info["sha"], split_hash):
            raise ValueError("Dataset version already identifies another split")
        return

    partitions = {
        item: part for part, data in split["parts"].items() for item in data["ids"]
    }
    samples = read_rows(folder / "intents.csv")
    if len(samples) != len(partitions) or any(
        row["source"].casefold().startswith("ai_") for row in samples
    ):
        raise ValueError("Do not publish drafts or inconsistent dataset metadata")
    conn.execute(
        text(
            "INSERT INTO dataset_versions (version,dataset_sha256,split_sha256) VALUES (:v,:sha,:split)"
        ),
        info,
    )
    conn.execute(
        text("""INSERT INTO dataset_samples (dataset_version,sample_id,group_id,intent,source,partition)
                         VALUES (:v,:sample,:family,:intent,:source,:part)"""),
        [
            {
                "v": dataset,
                "sample": r["id"],
                "family": r["group_id"],
                "intent": r["intent"],
                "source": r["source"],
                "part": partitions[r["id"]],
            }
            for r in samples
        ],
    )
