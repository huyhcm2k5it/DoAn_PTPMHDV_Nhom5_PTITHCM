from pathlib import Path

import pytest
from sqlalchemy import text

from app.ml.registry import Dependencies, Registry, version_id
from app.ml.release import from_environment
from app.nlu.intent import predict_intent
from training.lock_intent import lock


def test_publish_switch_and_restore(migrated, team_run):
    source, evidence, _ = team_run
    deps = Dependencies("rules1", "faq1")
    releases = source / "releases"
    registry = Registry(migrated, releases)
    assert registry.list_models() == []
    for name, classifier in [("V1", "M1"), ("V2", "M2")]:
        # Separate sealed snapshots of the same synthetic test run.
        import shutil

        run = source.parent / name
        shutil.copytree(source, run, ignore=shutil.ignore_patterns("releases"))
        for key, row in evidence["models"].items():
            row["safety_passed"] = key == classifier
        assert lock(run, evidence) == classifier
        registry.publish(run, name, "d1", deps)
        assert not (releases / name / "intents.csv").exists()
        assert list((releases / name / "tuned").glob("*.joblib")) == [
            releases / name / "tuned" / f"{classifier}.joblib"
        ]
        with pytest.raises(FileExistsError):
            registry.publish(run, name, "d1", deps)
        registry.activate(name, deps)
        assert registry.load(deps).name == classifier
        if name == "V1":
            first = predict_intent("ask_price", registry.load(deps))

    assert [row.version for row in registry.list_models() if row.active] == ["V2"]
    with pytest.raises(ValueError, match="FAQ"):
        registry.activate("V1", Dependencies("r2", "f2"))
    assert registry.load(deps).name == "M2"
    registry.activate("V1", deps)
    assert registry.load(deps).name == "M1"
    assert predict_intent("ask_price", registry.load(deps)) == first
    assert all(row.macro_f1 is None for row in registry.list_models())
    with migrated.begin() as conn:
        assert conn.scalar(text("SELECT count(*) FROM dataset_samples")) == 960
        assert conn.scalar(text("SELECT count(*) FROM model_parameters")) == 10
        assert conn.scalar(text("SELECT count(*) FROM model_metrics")) == 8
        conn.execute(
            text("INSERT INTO model_metrics VALUES ('V1','test','macro_f1',0.81)")
        )
    assert next(row for row in registry.list_models() if row.active).macro_f1 == 0.81
    (releases / "V2/tuned/M2.joblib").write_bytes(b"tampered")
    with pytest.raises(ValueError, match="Artifact"):
        registry.activate("V2", deps)
    assert registry.load(deps).name == "M1"


@pytest.mark.parametrize("item", ["", "..", "../V1", "C:/bad", "hello/world", "a" * 65])
def test_release_name_is_a_single_safe_component(item):
    with pytest.raises(ValueError):
        version_id(item)


def test_only_ai_database_over_tls(monkeypatch, tmp_path):
    monkeypatch.setenv("AI_RELEASE_DIR", str(tmp_path))
    for url in [
        "postgresql://localhost/catalog_db?sslmode=require",
        "postgresql://localhost/ai_db",
    ]:
        monkeypatch.setenv("DATABASE_URL", url)
        with pytest.raises(ValueError):
            from_environment()
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/ai_db?sslmode=require")
    assert from_environment().root == Path(tmp_path)
