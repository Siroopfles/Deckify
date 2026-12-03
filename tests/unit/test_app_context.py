import os
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

with patch.dict(
    "sys.modules",
    {
        "decky": SimpleNamespace(
            DECKY_PLUGIN_SETTINGS_DIR=".",
            DECKY_PLUGIN_DIR=".",
            DECKY_PLUGIN_RUNTIME_DIR=".",
            logger=MagicMock(),
            emit=AsyncMock(),
        )
    },
):
    from py_modules.core.app_context import AppContext

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


class TestAppContext(unittest.IsolatedAsyncioTestCase):
    async def test_app_context_exposes_injected_dependencies(self):
        saved_payloads = []
        logger = MagicMock()
        emit = AsyncMock()
        exec_fn = AsyncMock(return_value="ok")
        registry = MagicMock()
        settings = {"audio_backend": "librespot"}

        ctx = AppContext(
            settings=settings,
            save_settings=lambda data: saved_payloads.append(dict(data)),
            exec_fn=exec_fn,
            logger=logger,
            emit=emit,
            feature_registry=registry,
            services={"sleep_timer": "mgr"},
        )

        self.assertIs(ctx.settings, settings)
        self.assertIs(ctx.exec_fn, exec_fn)
        self.assertIs(ctx.logger, logger)
        self.assertIs(ctx.emit, emit)
        self.assertIs(ctx.feature_registry, registry)
        self.assertEqual(ctx.get_service("sleep_timer"), "mgr")
        self.assertIsNone(ctx.get_service("missing"))

        ctx.persist_settings()
        self.assertEqual(saved_payloads, [settings])
        self.assertEqual(await ctx.exec_fn(lambda: "ok"), "ok")

    def test_no_main_module_or_get_main_attr_in_core_and_shims(self):
        targets = [
            os.path.join(ROOT_DIR, "py_modules", "common.py"),
            os.path.join(ROOT_DIR, "py_modules", "resilience.py"),
            os.path.join(ROOT_DIR, "main.py"),
        ]
        core_dir = os.path.join(ROOT_DIR, "py_modules", "core")
        for fname in os.listdir(core_dir):
            if fname.endswith(".py"):
                targets.append(os.path.join(core_dir, fname))

        for path in targets:
            with open(path, "r", encoding="utf-8") as f:
                content = f.read()
            self.assertNotIn("_MAIN_MODULE", content, f"_MAIN_MODULE found in {path}")
            self.assertNotIn("_get_main_attr", content, f"_get_main_attr found in {path}")

    def test_no_wildcard_imports_in_core(self):
        core_dir = os.path.join(ROOT_DIR, "py_modules", "core")
        for fname in os.listdir(core_dir):
            if fname.endswith(".py"):
                path = os.path.join(core_dir, fname)
                with open(path, "r", encoding="utf-8") as f:
                    for line_no, line in enumerate(f, start=1):
                        stripped = line.strip()
                        if stripped.startswith("#"):
                            continue
                        self.assertNotRegex(
                            stripped,
                            r"^from\s+\S+\s+import\s+\*",
                            f"Wildcard import in {path}:{line_no}",
                        )


if __name__ == "__main__":
    unittest.main()
