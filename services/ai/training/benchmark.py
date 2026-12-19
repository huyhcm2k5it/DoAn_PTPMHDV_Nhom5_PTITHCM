"""Rehearse the saved validation run, isolating peak process memory per model."""

import argparse
import json
import multiprocessing
import platform
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from statistics import median
from time import perf_counter_ns

import joblib
import psutil
from threadpoolctl import threadpool_limits

from .eval_intent import ABSTAIN
from .prepare import digest, output_dir
from .report import render_report
from .rules import predict_rule
from .split import development_data
from .train_intent import build_model


def peak_rss_mib() -> float:
    if sys.platform == "win32":
        return psutil.Process().memory_info().peak_wset / (1024**2)
    import resource

    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return rss / (1024**2 if sys.platform == "darwin" else 1024)


def elapsed_ms(start):
    return (perf_counter_ns() - start) / 1e6


def run_once(name, path, texts, labels, queries, expected, params=None):
    timings = {}
    if name == "M0":

        def predict(batch):
            return [predict_rule(q) or ABSTAIN for q in batch]
    else:
        model = build_model(name).set_params(**(params or {}))
        start = perf_counter_ns()
        features = model["features"].fit_transform(texts, labels)
        timings["features_ms"] = elapsed_ms(start)
        start = perf_counter_ns()
        model["classifier"].fit(features, labels)
        timings["fit_ms"] = elapsed_ms(start)
        start = perf_counter_ns()
        fitted = model.predict(queries).tolist()
        timings["validation_ms"] = elapsed_ms(start)
        if fitted != expected:
            raise ValueError(f"{name} reproduction differs from validation")
        del features, model
        start = perf_counter_ns()
        predict = joblib.load(path).predict
        timings["load_ms"] = elapsed_ms(start)

    start = perf_counter_ns()
    actual = list(predict(queries))
    if name == "M0":
        timings["validation_ms"] = elapsed_ms(start)
    if actual != expected:
        raise ValueError(f"Unexpected validation predictions for {name}")

    times = []
    for i in range(220):
        query = queries[i % len(queries)]
        start = perf_counter_ns()
        predict([query])
        if i >= 20:
            times.append(elapsed_ms(start))
    timings["p95_ms"] = sorted(times)[189]
    return timings


def profile(name, folder, report):
    train, validation, _ = development_data(folder, demo=report["mode"] == "demo")
    dest = folder / "tuned" if report["tuning"] else folder
    path = dest / f"{name}.joblib"
    params = report["tuning"].get(name, {}).get("params", {}).copy()
    if "features__ngram_range" in params:
        params["features__ngram_range"] = tuple(params["features__ngram_range"])
    if name != "M0" and digest(path) != report["artifacts"][path.name]:
        raise ValueError(f"Changed model file for {name}")
    texts = [row["text"] for row in train]
    labels = [row["intent"] for row in train]
    queries = [row["text"] for row in validation]
    expected = [row[name] for row in report["predictions"]]
    with threadpool_limits(limits=1):
        samples = [
            run_once(name, path, texts, labels, queries, expected, params)
            for _ in range(3)
        ]
    return {
        "samples": samples,
        "median": {k: median(s[k] for s in samples) for k in samples[0]},
        "peak_mib": peak_rss_mib(),
    }


def benchmark(
    folder: Path, *, demo: bool, encoder_version: str | None = None, tuned: bool = False
):
    dest = folder / "tuned" if tuned else folder
    report = json.loads((dest / "validation.json").read_text(encoding="utf-8"))
    if report["mode"] != ("demo" if demo else "team") or report[
        "split_sha256"
    ] != digest(folder / "split.json"):
        raise ValueError("Stale validation report. Train again on this split")
    if report["encoder_version"] != encoder_version:
        raise ValueError("Use the same encoder revision as training")
    results = {
        "platform": platform.platform(),
        "cpu": platform.processor() or platform.machine(),
        "physical_cores": psutil.cpu_count(logical=False),
        "ram_gib": round(psutil.virtual_memory().total / (1024**3), 2),
        "validation_sha256": digest(dest / "validation.json"),
        "models": {},
    }
    for name in report["validation"]:
        if name not in ("M0", "M1", "M2", "M3"):
            raise ValueError("Unknown model in validation report")
        # A fresh process per model keeps the high-water marks independent.
        with ProcessPoolExecutor(
            max_workers=1, mp_context=multiprocessing.get_context("spawn")
        ) as pool:
            stats = pool.submit(profile, name, folder, report).result()
        results["models"][name] = stats
        print(
            f"{name} p95={stats['median']['p95_ms']:.3f} ms peak={stats['peak_mib']:.1f} MiB",
            flush=True,
        )

    (dest / "benchmark.json").write_text(
        json.dumps(results, indent=2) + "\n", encoding="utf-8"
    )
    (dest / "comparison.html").write_text(
        render_report(report, results), encoding="utf-8"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", action="store_true")
    parser.add_argument("--tuned", action="store_true")
    parser.add_argument("--encoder-version")
    args = parser.parse_args()
    try:
        benchmark(
            output_dir(args.demo),
            demo=args.demo,
            encoder_version=args.encoder_version,
            tuned=args.tuned,
        )
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
