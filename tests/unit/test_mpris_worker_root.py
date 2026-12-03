"""Unit tests verifying mpris/worker.py resolves _PLUGIN_ROOT 3 levels up and imports py_modules."""

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class TestMprisWorkerRootResolution(unittest.TestCase):
    def test_worker_resolves_plugin_root_and_imports_py_modules_from_tempdir(self) -> None:
        repo_root = Path(__file__).resolve().parents[2]
        worker_path = repo_root / "py_modules" / "integrations" / "mpris" / "worker.py"
        self.assertTrue(worker_path.is_file(), f"Missing worker entrypoint: {worker_path}")

        env = os.environ.copy()
        env.pop("PYTHONPATH", None)
        script = (
            "import importlib.util, sys\n"
            f"spec = importlib.util.spec_from_file_location('mpris_worker_test', {str(worker_path)!r})\n"
            "mod = importlib.util.module_from_spec(spec)\n"
            "spec.loader.exec_module(mod)\n"
            "import py_modules\n"
            "print(mod._PLUGIN_ROOT)\n"
            "print(py_modules.__file__)\n"
        )
        proc = subprocess.run(
            [sys.executable, "-c", script],
            cwd=tempfile.gettempdir(),
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, f"stderr: {proc.stderr}\nstdout: {proc.stdout}")
        lines = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
        self.assertGreaterEqual(len(lines), 2, proc.stdout)
        self.assertEqual(Path(lines[0]).resolve(), repo_root.resolve())
        self.assertIn("py_modules", lines[1])
