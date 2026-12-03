import os
import re
import unittest

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


class TestArchitectureLayout(unittest.TestCase):
    def test_target_domain_directories_exist(self):
        required_dirs = [
            "py_modules/contracts",
            "py_modules/core",
            "py_modules/domains",
            "py_modules/integrations",
            "py_modules/features",
            "src/contracts",
            "src/core",
            "src/app",
            "src/features",
            "src/shared",
            "contracts",
            "tests/unit",
            "tests/contract",
            "tests/integration",
            "tests/e2e",
        ]
        for rel in required_dirs:
            full = os.path.join(ROOT_DIR, rel)
            self.assertTrue(os.path.isdir(full), f"Missing target directory: {rel}")

        for pkg in (
            "py_modules/contracts",
            "py_modules/core",
            "py_modules/domains",
            "py_modules/integrations",
            "py_modules/features",
            "tests/unit",
            "tests/contract",
            "tests/integration",
            "tests/e2e",
        ):
            init_file = os.path.join(ROOT_DIR, pkg, "__init__.py")
            self.assertTrue(os.path.isfile(init_file), f"Missing __init__.py in {pkg}")

    def test_root_entrypoints_intact_and_no_bin_py_modules_shadowing(self):
        self.assertTrue(os.path.isfile(os.path.join(ROOT_DIR, "main.py")))
        self.assertTrue(os.path.isfile(os.path.join(ROOT_DIR, "plugin.json")))
        self.assertFalse(
            os.path.exists(os.path.join(ROOT_DIR, "bin", "py_modules")),
            "bin/py_modules must not exist (shadows primary py_modules/)",
        )

    def test_main_py_uses_safe_sys_modules_get(self):
        main_path = os.path.join(ROOT_DIR, "main.py")
        with open(main_path, "r", encoding="utf-8") as f:
            content = f.read()
        self.assertIn("sys.modules.get(__name__)", content)
        self.assertIsNone(
            re.search(r"sys\.modules\s*\[\s*__name__\s*\]", content),
            "main.py must never index sys.modules[__name__] because Decky runs main.py with __name__ == '_'",
        )


if __name__ == "__main__":
    unittest.main()
