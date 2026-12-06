"""Test runner with exact multi-threaded line coverage enforcement (>=80%)."""

from __future__ import annotations

import ast
import os
import sys
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
APP_DIR = BACKEND_DIR / "app"
TESTS_DIR = BACKEND_DIR / "tests"

sys.path.insert(0, str(BACKEND_DIR))
os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ.setdefault("ENVIRONMENT", "test")

APP_DIR_STR = str(APP_DIR.resolve())
HIT_LINES: dict[str, set[int]] = {}


def _trace_calls(frame, event, _arg):
    if event == "line":
        filename = frame.f_code.co_filename
        if filename.startswith(APP_DIR_STR):
            HIT_LINES.setdefault(filename, set()).add(frame.f_lineno)
    return _trace_calls


def _executable_lines(py_file: Path) -> set[int]:
    """Compute executable statement line numbers in a Python source file using AST."""
    source = py_file.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(py_file))
    lines: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.stmt):
            if (
                isinstance(node, ast.Expr)
                and isinstance(node.value, ast.Constant)
                and isinstance(node.value.value, str)
            ):
                continue
            lines.add(node.lineno)
    return lines


def main() -> int:
    sys.settrace(_trace_calls)
    threading.settrace(_trace_calls)
    try:
        loader = unittest.TestLoader()
        suite = loader.discover(start_dir=str(TESTS_DIR), pattern="test_*.py")
        runner = unittest.TextTestRunner(verbosity=2)
        result = runner.run(suite)
    finally:
        threading.settrace(None)
        sys.settrace(None)

    total_exec = 0
    total_hit = 0
    print("\n--- Coverage Report (backend/app) ---")
    for py_file in sorted(APP_DIR.rglob("*.py")):
        resolved = str(py_file.resolve())
        exec_lines = _executable_lines(py_file)
        if not exec_lines:
            continue
        hit_lines = HIT_LINES.get(resolved, set())
        covered = len(exec_lines & hit_lines)
        total_exec += len(exec_lines)
        total_hit += covered
        pct = (covered / len(exec_lines)) * 100.0
        rel = py_file.relative_to(BACKEND_DIR)
        print(f"{str(rel):<48} {covered:4d}/{len(exec_lines):<4d} ({pct:5.1f}%)")

    overall = (total_hit / total_exec) * 100.0 if total_exec else 0.0
    print(f"TOTAL COVERAGE: {total_hit}/{total_exec} ({overall:.2f}%)")

    if not result.wasSuccessful():
        return 1
    if overall < 80.0:
        print(f"ERROR: Coverage {overall:.2f}% is below 80.0% threshold.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
