# -*- coding: utf-8 -*-
"""Build the UAT hand-off files of the suspension/discontinuation register.

Source of truth: the declarations in `_nguon/g01.py` .. `g12.py`.
Output, one folder per functional group:
    <folder>/uat.json          hand-off contract read by uat-test-only / uat-test-runner
    <folder>/uat_<folder>.md   the same scenarios for people
plus `_coverage-ledger.md` (AC -> scenarios) and `_coverage-rows.md` (rows for UAT-COVERAGE.md).

Run:  python uat/approved/_build.py            (writes files, then prints the static check)
      python uat/approved/_build.py --check    (static check only, exit 1 on any finding)

Nothing here runs the product; it only writes and checks scenario files.
"""
import copy
import io
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "_nguon"))

import _lib  # noqa: E402

for _n in ("g01", "g02", "g03", "g04", "g05", "g06", "g07", "g08", "g09", "g10", "g11", "g12"):
    __import__(_n)

CASES = _lib.CASES
SPEC = "docs/spec/SPEC.md"

ALL_AC_R = ["AC-R%02d" % i for i in range(1, 13)]
ALL_AC = ["AC-%02d" % i for i in range(1, 125)] + ALL_AC_R
ALL_J = ["J-%02d" % i for i in range(1, 7)]
ALL_QR = {"QR-%02d" % i for i in range(1, 35)}
FORBIDDEN = re.compile(r"(hành vi hiện tại|current behavio(u)?r|as[- ]is|như hiện tại)", re.I)

# Hand-off schema section 5: the type that asks for a block, the fields a declared block must carry (a half-declared
# block is a measurement that looks run and is not), and the placeholders the runner fills in from the sample data.
DEEP_BLOCK_KEYS = (("access", "access"), ("db", "db_assert"), ("audit", "audit_assert"), ("idem", "idempotency"),
                   ("perf", "perf_budget"))
TYPE_NEEDS = {"SECURITY": ("access",), "PERMISSIONS": ("access",), "DATA": ("db", "audit", "idem"),
              "PERFORMANCE": ("perf",)}
BLOCK_REQUIRED = {"access": ("url", "allow"), "db": ("query", "expect"), "audit": ("entity", "entity_id", "action"),
                  "idem": ("url", "count_query"), "perf": ("url", "p95_ms")}
READ_ONLY_SQL = re.compile(r"^\s*(SELECT|WITH)\b", re.I)
WRITE_SQL = re.compile(r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT)\b", re.I)
PLACEHOLDER = re.compile(r"\{([a-zA-Z]+):([^{}]+)\}")
PLACEHOLDER_KINDS = {"entry", "case", "user", "team", "code", "file", "preview", "updatedAt"}

PERSONA = {
    "cb1": "can-bo-quan-ly-ho-so (cb1, Tổ 1)", "cb2": "can-bo-quan-ly-ho-so (cb2, Tổ 2)",
    "tt1": "to-truong (tt1, Tổ 1)", "tt2": "to-truong (tt2, Tổ 2)", "ld": "lanh-dao (ld)",
    "qt": "quan-tri (qt)", "kq": "khong-co-quyen-so (kq, Tổ 10)", "ht": "nguoi-hai-to (ht)",
}


def tc_id(c):
    return "SDC-" + c["id"]


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def to_tc(c):
    regression = bool(c["reg"])
    cov = list(c["ac"]) + ([c["j"]] if c["j"] else [])
    src = "%s mục 5 %s" % (SPEC, ", ".join(c["ac"]))
    if c["j"]:
        src += "; mục 3 hành trình " + c["j"]
    if c["src"]:
        src += "; " + c["src"]
    qr_line = ""
    if c["qr"]:
        qr_line = "\nQuy tắc hợp lý phải đúng trên mọi màn đi qua (docs/quality-rules.md): " + ", ".join(c["qr"]) + "."
    tc = {
        "tc_id": tc_id(c),
        "title": c["title"],
        "type": c["t"],
        "platform": c["plat"],
        "persona": PERSONA[c["who"]],
        "journey_ref": c["j"] or c["ref"] or "S-01",
        "priority": c["p"],
        "severity_if_fail": c["s"],
        "oracle_type": "History" if regression else "Claim",
        "rule_ref": c["ac"][0],
        "oracle_source": src,
        "catches_bug": c["bug"],
        "coverage_ids": cov,
        "ac": c["ac"],
        "quality_rules": c["qr"],
        "regression": regression,
        "backend_policy": c["pol"],
        "determinism": {"auth_role": c["who"], "clock_freeze": c["clock"] or None,
                        "network_stubs": [], "serial": True},
        "seeding_method": "api",
        "data_required": ["bo-du-lieu-mau-7.3"],
        "preconditions": c["pre"],
        "test_data": c["data"],
        "steps": "\n".join("%d. %s" % (i + 1, s) for i, s in enumerate(c["steps"])),
        "expected": "\n".join("- " + e for e in c["exp"]) + qr_line,
        "evidence_required": (["screenshot-final", "trace"] if c["plat"] == "web" else ["request-response-log"]),
        "screens": c["ref"],
        "status": "chưa chạy",
    }
    if regression:
        tc["regression_target"] = c["reg"]
    if c["pol"] != "live":
        tc["mock_reason"] = c["why"]
    if c["trans"]:
        tr = dict(c["trans"])
        if not isinstance(tr.get("allowed"), bool):
            # Mixed cases (some targets allowed, some blocked) keep the detail in words.
            tr["note"] = str(tr.get("allowed"))
            tr["allowed"] = True
        tc["transition"] = tr
    for key, name in DEEP_BLOCK_KEYS:
        if c[key]:
            tc[name] = copy.deepcopy(c[key])
    if c["pend"]:
        tc["deep_block_pending"] = c["pend"]
    if c["note"]:
        tc["note"] = c["note"]
    return tc


def blocks_of(c):
    """The names of the deep-test blocks a scenario carries, in schema order."""
    return [name for key, name in DEEP_BLOCK_KEYS if c[key]]


def md_case(c):
    out = []
    out.append("### %s — %s\n" % (tc_id(c), c["title"]))
    out.append("| AC | Loại | Ưu tiên / mức lỗi | Vai | Nền tảng | Màn, luồng | Quy tắc hợp lý | Hồi quy |")
    out.append("| --- | --- | --- | --- | --- | --- | --- | --- |")
    out.append("| %s | %s | %s / %s | %s | %s | %s | %s | %s |\n" % (
        ", ".join(c["ac"]) + ((", " + c["j"]) if c["j"] else ""), c["t"], c["p"], c["s"], c["who"], c["plat"],
        c["ref"] or "—", ", ".join(c["qr"]) or "—",
        ("regression: true — " + c["reg"]) if c["reg"] else "không"))
    out.append("**Điều kiện đầu.** " + c["pre"] + "\n")
    if c["clock"]:
        out.append("**Đồng hồ máy chủ thử.** " + c["clock"] + " (giờ Việt Nam)\n")
    out.append("**Dữ liệu.** " + c["data"] + "\n")
    out.append("**Các bước.**\n")
    out.extend("%d. %s" % (i + 1, s) for i, s in enumerate(c["steps"]))
    out.append("\n**Kết quả mong đợi.**\n")
    out.extend("- " + e for e in c["exp"])
    out.append("\n**Lỗi mà kịch bản này bắt.** " + c["bug"] + "\n")
    if c["pol"] != "live":
        out.append("**Có gieo lỗi / giả lập.** " + c["why"] + "\n")
    if blocks_of(c):
        out.append("**Khối tầng sâu.** " + ", ".join("`%s`" % b for b in blocks_of(c)) + " (xem `uat.json`)\n")
    if c["pend"]:
        out.append("**Khối tầng sâu chưa khai.** " + c["pend"] + "\n")
    if c["note"]:
        out.append("**Ghi chú.** " + c["note"] + "\n")
    return "\n".join(out)


def deep_block_problems(c):
    """What is wrong with the deep-test blocks of one scenario (hand-off schema section 5)."""
    t = tc_id(c)
    found = []
    if c["pend"]:
        found.append("%s: còn deep_block_pending (%s)" % (t, c["pend"]))
    needs = TYPE_NEEDS.get(c["t"])
    if needs and not any(c[k] for k in needs):
        found.append("%s: type %s mà thiếu khối %s" % (t, c["t"], " hoặc ".join(n for k, n in DEEP_BLOCK_KEYS if k in needs)))
    if c["t"] == "STATE" and not c["trans"]:
        found.append("%s: type STATE mà thiếu transition" % t)
    for key, name in DEEP_BLOCK_KEYS:
        blk = c[key]
        if not blk:
            continue
        if not isinstance(blk, dict):
            found.append("%s: khối %s không phải bảng khai" % (t, name))
            continue
        for field in BLOCK_REQUIRED[key]:
            if blk.get(field) in (None, "", [], {}):
                found.append("%s: khối %s khai nửa vời, thiếu %s" % (t, name, field))
        for field in ("query", "count_query"):
            q = str(blk.get(field) or "")
            if q and (not READ_ONLY_SQL.match(q) or WRITE_SQL.search(q) or ";" in q):
                found.append("%s: khối %s.%s không phải một câu SELECT/WITH chỉ đọc" % (t, name, field))
        if key == "perf" and not isinstance(blk.get("p95_ms"), (int, float)):
            found.append("%s: perf_budget.p95_ms phải là số do SPEC đặt" % t)
        for kind, _label in PLACEHOLDER.findall(json.dumps(blk, ensure_ascii=False)):
            if kind not in PLACEHOLDER_KINDS:
                found.append("%s: khối %s có chỗ giữ chỗ lạ {%s:…}" % (t, name, kind))
    return found


def static_check():
    problems = []
    seen = set()
    for c in CASES:
        t = tc_id(c)
        if t in seen:
            problems.append("%s: trùng mã" % t)
        seen.add(t)
        if c["id"][:2] not in _lib.FOLDERS:
            problems.append("%s: nhóm không tồn tại" % t)
        for k in ("title", "pre", "data", "bug"):
            if not str(c[k]).strip():
                problems.append("%s: thiếu %s" % (t, k))
        if not c["steps"]:
            problems.append("%s: không có bước" % t)
        if not c["exp"]:
            problems.append("%s: không có kết quả mong đợi" % t)
        if not c["ac"]:
            problems.append("%s: không trỏ AC nào" % t)
        for a in c["ac"]:
            if a not in ALL_AC:
                problems.append("%s: AC lạ %s" % (t, a))
        for q in c["qr"]:
            if q not in ALL_QR:
                problems.append("%s: QR lạ %s" % (t, q))
        if c["plat"] == "web" and not c["qr"]:
            problems.append("%s: kịch bản qua màn hình mà không kiểm QR nào" % t)
        if c["pol"] != "live" and not c["why"]:
            problems.append("%s: giả lập mà không nêu lý do" % t)
        if c["who"] not in PERSONA:
            problems.append("%s: vai lạ %s" % (t, c["who"]))
        blob = " ".join(c["exp"]) + " " + c["src"]
        if FORBIDDEN.search(blob):
            problems.append("%s: kết quả mong đợi lấy sản phẩm đo chính nó" % t)
        if any(a.startswith("AC-R") for a in c["ac"]) and c["id"].startswith("11") and c["reg"] and not c["reg"].strip():
            problems.append("%s: hồi quy mà không nêu route/màn" % t)
        if c["j"] and "NHÌN" not in " ".join(c["steps"]):
            problems.append("%s: hành trình không nêu người dùng nhìn thấy gì" % t)
        problems.extend(deep_block_problems(c))
    covered = {}
    for c in CASES:
        for a in c["ac"]:
            covered.setdefault(a, []).append(tc_id(c))
    missing = [a for a in ALL_AC if a not in covered]
    for a in missing:
        problems.append("AC chưa có kịch bản: " + a)
    journeys = {c["j"] for c in CASES if c["j"]}
    for j in ALL_J:
        if j not in journeys:
            problems.append("Hành trình chưa có kịch bản: " + j)
    for a in ALL_AC_R:
        if not any(c["reg"] for c in CASES if a in c["ac"]):
            problems.append("AC hồi quy chưa có kịch bản đánh dấu regression: " + a)
    return problems, covered


def build():
    by_group = {}
    for c in CASES:
        by_group.setdefault(c["id"][:2], []).append(c)
    for g, folder in sorted(_lib.FOLDERS.items()):
        cases = by_group.get(g, [])
        doc = {
            "feature": "so-tam-dinh-chi-dinh-chi/" + folder,
            "title": _lib.FOLDER_TITLES[g],
            "generated_at": "2026-12-11",
            "spec": SPEC,
            "quality_rules": "docs/quality-rules.md",
            "data_set": "uat/approved/_bo-du-lieu-mau.md",
            "coverage_ledger": "uat/approved/_coverage-ledger.md",
            "evidence_profile": "signoff",
            "tc_count": len(cases),
            "test_cases": [to_tc(c) for c in cases],
            "data_fixtures": [{
                "id": "bo-du-lieu-mau-7.3",
                "description": "Bộ dữ liệu mẫu SPEC mục 7.3; các dòng được đặt tên ở uat/approved/_bo-du-lieu-mau.md",
                "setup_recipe": "Nạp qua công cụ gieo dữ liệu thử của dự án trên cơ sở dữ liệu thử; nạp lại trước mỗi kịch bản trừ kịch bản ghi \"Tiếp theo SDC-…\"",
                "cleanup_recipe": "Bỏ cơ sở dữ liệu thử sau lượt chạy",
            }],
        }
        write(os.path.join(HERE, folder, "uat.json"), json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
        head = ["# UAT — %s (%s)\n" % (_lib.FOLDER_TITLES[g], folder),
                "Nguồn kết quả mong đợi: `%s` và `docs/quality-rules.md`. Bộ dữ liệu: `uat/approved/_bo-du-lieu-mau.md`. "
                "Bản máy đọc: `uat.json` cùng thư mục. Sinh từ `uat/approved/_nguon/g%s.py` bằng `_build.py`; sửa ở nguồn rồi sinh lại.\n" % (SPEC, g),
                "Mỗi kịch bản chạy trên bộ dữ liệu mẫu vừa nạp lại, trừ khi điều kiện đầu ghi \"Tiếp theo SDC-…\". "
                "Chưa kịch bản nào được chạy.\n",
                "| Mã | AC | Kịch bản |", "| --- | --- | --- |"]
        head += ["| %s | %s | %s |" % (tc_id(c), ", ".join(c["ac"]) + ((", " + c["j"]) if c["j"] else ""), c["title"]) for c in cases]
        body = "\n\n".join(md_case(c) for c in cases)
        write(os.path.join(HERE, folder, "uat_%s.md" % folder), "\n".join(head) + "\n\n" + body + "\n")

    problems, covered = static_check()

    led = ["# Sổ phủ — Sổ Tạm đình chỉ / Đình chỉ (11/12/2026)\n",
           "Sinh từ `_build.py`. Mỗi dòng là một tiêu chí chấp nhận của `%s` mục 5 và các kịch bản phủ nó. "
           "Chưa kịch bản nào được chạy, nên đây là độ phủ của việc VIẾT, không phải của việc ĐO.\n" % SPEC,
           "`risk=CRITICAL` (đổi đường ghi trạng thái pháp lý của Vụ việc, Vụ án và phạm vi dữ liệu). "
           "`M2` (độ phức tạp của mã) và `FP` chưa khai được vì mã chưa tồn tại: sàn `TC_min` chưa phải ENSEMBLE, "
           "số kịch bản ở đây chỉ là hệ quả của việc phủ từng AC và từng hành trình.\n",
           "| cov_id | Kịch bản | Số kịch bản |", "| --- | --- | --- |"]
    for a in ALL_AC:
        led.append("| %s | %s | %d |" % (a, ", ".join(covered.get(a, [])) or "**CHƯA CÓ**", len(covered.get(a, []))))
    for j in ALL_J:
        ids = [tc_id(c) for c in CASES if c["j"] == j]
        led.append("| %s | %s | %d |" % (j, ", ".join(ids) or "**CHƯA CÓ**", len(ids)))
    led.append("\n## Khối tầng sâu chưa khai\n")
    led.append("Hợp đồng bàn giao đòi khối `access`, `db_assert`, `audit_assert`, `perf_budget`, `idempotency` cho các loại "
               "kịch bản SECURITY / PERMISSIONS, DATA, PERFORMANCE. Kịch bản nào chưa có địa chỉ route hoặc tên bảng để khai "
               "thì mang `deep_block_pending` và các cổng quyền, dữ liệu, hiệu năng của bộ chạy báo KHÔNG ÁP cho nó. "
               "Task 116 đã khai đủ khi route, bảng và tên thực thể nhật ký có; bảng dưới liệt kê những kịch bản còn nợ.\n")
    led += ["| Kịch bản | Khối còn nợ |", "| --- | --- |"]
    led += ["| %s | %s |" % (tc_id(c), c["pend"]) for c in CASES if c["pend"]]
    if not any(c["pend"] for c in CASES):
        led.append("\nKhông còn kịch bản nào mang `deep_block_pending`.")
    declared = [c for c in CASES if blocks_of(c)]
    led.append("\n## Khối tầng sâu đã khai\n")
    led.append("Khối khai trong `uat.json` của từng nhóm, từ các tham số `access`, `db`, `audit`, `idem`, `perf` của `S()` ở "
               "`_nguon/g*.py`. Giá trị lấy từ SPEC (ma trận mục 2, AC-85, AC-86 và các AC mà kịch bản nêu); địa chỉ route, tên "
               "bảng và tên thực thể nhật ký lấy từ mã hiện có. Chỗ giữ chỗ `{entry:NHÃN}`, `{case:NHÃN}`, `{user:TÀI-KHOẢN}`, "
               "`{team:NHÃN}`, `{code:NHÃN}`, `{file:NHÃN}`, `{preview:NHÃN}`, `{updatedAt:NHÃN}` do bộ chạy thay bằng mã thật "
               "của bộ dữ liệu mẫu trước khi gọi. Các khoá ngoài hợp đồng (`also`, `body`, `auth_role`, `expected_status_by_role`, "
               "`spec_row`, `note`) là phần mở rộng cho bộ chạy của dự án; công cụ chung bỏ qua chúng và chỉ đo khối chính.\n")
    led += ["| Kịch bản | Loại | Khối đã khai |", "| --- | --- | --- |"]
    led += ["| %s | %s | %s |" % (tc_id(c), c["t"], ", ".join("`%s`" % b for b in blocks_of(c))) for c in declared]
    write(os.path.join(HERE, "_coverage-ledger.md"), "\n".join(led) + "\n")

    rows = ["| Mã kịch bản | AC | Mô tả | Đã viết | Kết quả | Ghi chú |", "| --- | --- | --- | --- | --- | --- |"]
    for c in CASES:
        notes = []
        if c["reg"]:
            notes.append("regression: true — " + c["reg"])
        if c["pol"] != "live":
            notes.append("cần gieo lỗi / giả lập")
        if c["note"]:
            notes.append(c["note"])
        if blocks_of(c):
            notes.append("khối tầng sâu: " + ", ".join(blocks_of(c)))
        notes.append(_lib.FOLDERS[c["id"][:2]])
        rows.append("| %s | %s | %s | có | chưa chạy | %s |" % (
            tc_id(c), ", ".join(c["ac"]) + ((", " + c["j"]) if c["j"] else ""), c["title"].replace("|", "/"),
            "; ".join(notes).replace("|", "/")))
    write(os.path.join(HERE, "_coverage-rows.md"), "\n".join(rows) + "\n")
    return problems


def main():
    if "--check" in sys.argv:
        problems, _ = static_check()
    else:
        problems = build()
    per = {}
    for c in CASES:
        per[c["id"][:2]] = per.get(c["id"][:2], 0) + 1
    out = sys.stdout
    try:
        out.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    for g in sorted(_lib.FOLDERS):
        out.write("%s: %d\n" % (_lib.FOLDERS[g], per.get(g, 0)))
    out.write("TOTAL: %d\n" % len(CASES))
    for p in problems:
        out.write("PROBLEM: %s\n" % p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
