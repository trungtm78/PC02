# -*- coding: utf-8 -*-
"""Proof for Task 116 that the scenarios were not changed, only given deep-test blocks.

Task 116 declares the deep-test blocks of the scenarios that carried `deep_block_pending`. It may add `access`, `db`,
`audit`, `idem`, `perf`, change `t` and drop `pend`; it may never touch a step or an expected result. This script reads the
generator sources `uat/approved/_nguon/g*.py` of a git revision (default HEAD) and of the working tree, compares them call by
call with `ast`, and reads the unified diff itself:

  * every `S(...)` call has the same arguments in both, except `t`, `pend` and the five block arguments;
  * a call whose `t` changed carries a block now, and no call still carries `pend`;
  * no changed line of the diff carries `steps=` or `exp=`, and a removed line is only a `pend=` line, the `ac=` line that
    holds `t=`, an import line or the `MATRIX_NOTE` line.

Run from anywhere:  python tools/uat-so-tdc/kiem-khong-doi-ca.py [revision] [--selftest]
    exit 0 = unchanged, 1 = a difference; `--selftest` proves the check can go red (mutations in memory, nothing written)
"""
import ast
import os
import re
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SOURCE_DIR = os.path.join(ROOT, "uat", "approved", "_nguon")
SOURCES = sorted(f for f in os.listdir(SOURCE_DIR) if re.match(r"g\d\d\.py$", f))
ALLOWED_CHANGED = {"t", "pend", "access", "db", "audit", "idem", "perf"}
BLOCK_ARGS = {"access", "db", "audit", "idem", "perf"}


def calls_of(text):
    """{scenario id: {argument name: dump of its value}} of every S("GG-NN", ...) call of a source."""
    found = {}
    for node in ast.walk(ast.parse(text)):
        if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "S" and node.args:
            args = {"title": ast.dump(node.args[1])} if len(node.args) > 1 else {}
            for kw in node.keywords:
                args[kw.arg] = ast.dump(kw.value)
            found[ast.literal_eval(node.args[0])] = args
    return found


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8").stdout


def compare(name, old_text, new_text):
    """The problems of one source against its revision, and how many scenarios were compared / changed type / carry a block."""
    problems = []
    old, new = calls_of(old_text), calls_of(new_text)
    compared = changed_type = with_blocks = 0
    if set(old) != set(new):
        problems.append("%s: the set of scenarios changed: %s" % (name, sorted(set(old) ^ set(new))))
    for sid in sorted(set(old) & set(new)):
        compared += 1
        for key in sorted((set(old[sid]) | set(new[sid])) - ALLOWED_CHANGED):
            if old[sid].get(key) != new[sid].get(key):
                problems.append("%s: argument `%s` of %s changed" % (name, key, sid))
        carries = bool(BLOCK_ARGS & set(new[sid]))
        with_blocks += carries
        if old[sid].get("t") != new[sid].get("t"):
            changed_type += 1
            if not carries:
                problems.append("%s: the type of %s changed but it carries no block" % (name, sid))
        if "pend" in new[sid]:
            problems.append("%s: %s still has `pend`" % (name, sid))
    return problems, compared, changed_type, with_blocks


def selftest():
    """The check can go red: a step edited in memory, an expected result edited, a scenario dropped."""
    revision = "HEAD"
    old_text = git("show", "%s:uat/approved/_nguon/g01.py" % revision)
    for label, mutated in (
        ("a step edited", old_text.replace("Bấm mục", "Nhấn mục", 1)),
        ("an expected result edited", old_text.replace("Quay lại thì về", "Quay lại thì tới", 1)),
        ("a scenario dropped", old_text.replace('S("01-01"', 'S("01-99"', 1)),
    ):
        found = compare("g01.py", old_text, mutated)[0]
        print("%-28s -> %s" % (label, "red (%d problem)" % len(found) if found else "NOT DETECTED"))
        if not found:
            return 1
    return 0


def main():
    if "--selftest" in sys.argv:
        return selftest()
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    revision = args[0] if args else "HEAD"
    problems = []
    compared = changed_type = with_blocks = 0
    for name in SOURCES:
        old_text = git("show", "%s:uat/approved/_nguon/%s" % (revision, name))
        with open(os.path.join(SOURCE_DIR, name), encoding="utf-8") as handle:
            new_text = handle.read()
        found, n, t, b = compare(name, old_text, new_text)
        problems += found
        compared, changed_type, with_blocks = compared + n, changed_type + t, with_blocks + b
    diff = git("diff", "-U0", revision, "--", "uat/approved/_nguon/")
    for line in diff.splitlines():
        if not line or line[0] not in "+-" or line.startswith(("+++", "---")):
            continue
        body = line[1:]
        if re.match(r"\s*(steps|exp)=", body):
            problems.append("the diff touches a steps=/exp= line: %s" % line[:100])
        if line[0] == "-" and body.strip() and not (
            body.startswith("  pend=") or body.startswith("from _lib import") or body.startswith("MATRIX_NOTE = ")
            or (body.startswith("  ac=") and ' t="' in body)
            # _lib.py: the signature and the S() docstring/constructor lines that gained the block arguments
            or body.startswith("CASES") or "def S(" in body or "pend=pend" in body or "note=note" in body
            or "j      journey code" in body or body.strip().startswith("pend=\"\", trans=None")
        ):
            problems.append("the diff removes a line that is not a pend, type, import or signature line: %s" % line[:100])
    print("scenarios compared: %d; type changed: %d; carrying a block: %d" % (compared, changed_type, with_blocks))
    for problem in problems:
        print("PROBLEM:", problem)
    print("FAILED" if problems else "OK: no steps/exp argument and no scenario text changed")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
