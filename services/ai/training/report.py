"""Standalone, offline validation report. No messages or user identifiers."""

from html import escape

TITLES = {
    "M0": "Luật từ khóa",
    "M1": "TF-IDF từ · Naive Bayes",
    "M2": "TF-IDF từ và ký tự · LinearSVC",
    "M3": "MiniLM · LinearSVC",
}

STYLE = """
body{margin:40px auto;padding:0 24px;max-width:1080px;background:#f6f8fb;color:#193049;
font:16px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header,section{padding:24px 32px;background:white;border:1px solid #dbe4ec;
border-radius:16px;margin-bottom:20px;break-inside:avoid}
header{color:white;background:#102e46}header p{color:#d3ebee;margin-bottom:0}
small{letter-spacing:2px;color:#96e5d7;font-weight:700}
h1,h2{line-height:1.25;margin:8px 0 12px}h2{font-size:21px}p{color:#476078}
table{width:100%;border-collapse:collapse;font-size:14px}
td,th{padding:8px 6px;text-align:right;border-bottom:1px solid #e6edf2}
th{text-align:left}thead th:not(:first-child){text-align:right;color:#476078}
.track{position:relative;background:#eaf1f6;display:inline-block;width:170px;
border-radius:5px;overflow:hidden;height:12px;margin-right:10px}
.track i{display:block;background:#067e76;height:100%}
.track:after{content:"";position:absolute;left:85%;top:0;height:100%;border-left:2px solid #173c53}
.matrix td{padding:6px;border:2px solid white;width:6%;text-align:center}
.matrix thead th:not(:first-child){text-align:center}
@media print{body{margin:0;padding:0}*{print-color-adjust:exact}}
"""


def render_report(report, benchmark):
    mode = (
        "MÔ PHỎNG · DỮ LIỆU DO AI SOẠN" if report["mode"] == "demo" else "DỮ LIỆU NHÓM"
    )
    html = [
        f"""<!doctype html><html lang="vi"><meta charset="utf-8">
<title>HQH Care · Đánh giá ý định</title><style>{STYLE}</style><body>
<header><small>HQH CARE &nbsp; / &nbsp; {mode}</small><h1>Nhận diện 8 ý định</h1>
<p>{report["train_size"]} câu học · {report["validation_size"]} câu hiệu chỉnh · Seed {report["seed"]}
· Bộ dữ liệu {escape(report["dataset_sha256"][:12])}</p></header>
<section><h2>So sánh trên tập hiệu chỉnh</h2>
<p>Vạch dọc đánh dấu mục tiêu Macro-F1 0,85. Các lượt hỏi lại tính là sai.
Chưa chấm tập kiểm tra độc lập.</p>
<table><thead><tr><th>Mô hình</th><th>Đúng</th><th>Accuracy</th><th>Macro-P</th>
<th>Macro-R</th><th>Macro-F1</th></tr></thead><tbody>"""
    ]
    for name, s in report["validation"].items():
        html.append(f"""<tr><th>{name} · {TITLES[name]}</th><td>{s["correct"]}</td>
<td>{s["accuracy"]:.2%}</td><td>{s["macro_precision"]:.4f}</td><td>{s["macro_recall"]:.4f}</td>
<td><span class="track"><i style="width:{s["macro_f1"]:.2%}"></i></span>{s["macro_f1"]:.4f}</td></tr>""")
    html.append("</tbody></table>")
    if "M3" not in report["validation"]:
        html.append("<p>M3 chưa chạy. Cần encoder MiniLM dùng chung.</p>")
    html.append("</section>")
    if report.get("tuning"):
        html.append(clarification_table(report["tuning"]))
    html.append(f"""<section><h2>Chi phí trên CPU</h2>
<p>{escape(benchmark["cpu"])} · {escape(benchmark["platform"])} · RAM {benchmark["ram_gib"]} GiB</p>
<table><thead><tr><th>Mô hình</th><th>Nạp</th><th>Đặc trưng</th><th>Học</th>
<th>Hiệu chỉnh</th><th>p95 một câu</th><th>Đỉnh MiB</th></tr></thead><tbody>""")
    for name, result in benchmark["models"].items():
        m = result["median"]
        cells = "".join(
            f"<td>{m[k]:.3f}</td>" if k in m else "<td>—</td>"
            for k in ("load_ms", "features_ms", "fit_ms", "validation_ms", "p95_ms")
        )
        html.append(f"<tr><th>{name}</th>{cells}<td>{result['peak_mib']:.1f}</td></tr>")
    html.append("""</tbody></table><p>Thời gian tính bằng ms, trung vị 3 lần.
Mỗi lần làm nóng 20 câu rồi đo riêng 200 lượt phân loại. RAM đỉnh gồm cả huấn luyện và nạp.
Độ trễ API và RAM toàn dịch vụ cần đo khi tích hợp.</p></section>""")
    for name, s in report["validation"].items():
        matrix = s["confusion"]
        html.append(f"""<section><h2>{name} · {TITLES[name]}</h2>
<p>Hàng là nhãn thật. Cột 1–8 là nhãn dự đoán cùng thứ tự.
Cột ? ghi {s["unmatched"]} lượt hỏi lại. Xanh là đúng, cam là nhầm.</p>
<table class="matrix"><thead><tr><th>Ý định</th>""")
        html.extend(f"<th>{n}</th>" for n in [*range(1, 9), "?", "F1"])
        html.append("</tr></thead><tbody>")
        for i, (label, row) in enumerate(
            zip(matrix["actual"], matrix["counts"], strict=True)
        ):
            html.append(f"<tr><th>{i + 1} · {escape(label)}</th>")
            for j, count in enumerate(row):
                color = "15,162,142" if i == j else "234,114,46"
                opacity = 0.08 + 0.5 * count / max(1, sum(row)) if count else 0
                html.append(
                    f'<td style="background:rgba({color},{opacity:.2f})">{count or "·"}</td>'
                )
            html.append(f"<td>{s['per_label'][label]['f1']:.3f}</td></tr>")
        html.append("</tbody></table></section>")
    return "".join(html) + "</body></html>\n"


def clarification_table(tuning):
    sections = [
        """<section><h2>Hỏi lại khi hai nhãn có điểm gần nhau</h2>
<p>Bảng trên dùng dự đoán trực tiếp. Bảng dưới áp dụng ngưỡng riêng từng mô hình.
Các câu mơ hồ do AI soạn chỉ dùng để hiệu chỉnh.</p>
<table><thead><tr><th>Mô hình</th><th>Ngưỡng</th><th>Hỏi lại câu mơ hồ</th>
<th>Tránh lỗi</th><th>Hỏi thừa</th><th>Đúng</th><th>Macro-F1</th></tr></thead><tbody>"""
    ]
    for name, t in tuning.items():
        if name == "SVC_WORD":
            continue
        score = t["with_clarification"]
        sections.append(f"""<tr><th>{name}</th><td>{t["threshold"]:.5f}</td>
<td>{t["ambiguous_asked"]}/{t["ambiguous_total"]}</td><td>{t["errors_prevented"]}</td>
<td>{t["unnecessary"]}</td><td>{score["correct"]}</td><td>{score["macro_f1"]:.4f}</td></tr>""")
    sections.append("""</tbody></table><h2>Tác dụng của đặc trưng ký tự</h2>
<p>Giữ nguyên LinearSVC và tập hiệu chỉnh, so sánh Macro-F1 trước khi áp dụng ngưỡng.</p>
<table><thead><tr><th>C</th><th>Chỉ từ</th><th>Từ và ký tự</th></tr></thead><tbody>""")
    for word, both in zip(
        tuning["SVC_WORD"]["trials"], tuning["M2"]["trials"], strict=True
    ):
        if word["params"] != both["params"]:
            raise ValueError("Compare LinearSVC with the same C")
        sections.append(f"""<tr><th>{word["params"]["classifier__C"]}</th>
<td>{word["macro_f1"]:.4f}</td><td>{both["macro_f1"]:.4f}</td></tr>""")
    return "".join(sections) + "</tbody></table></section>"
