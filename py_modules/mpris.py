"""Transitional module-alias shim preserving legacy py_modules.mpris import paths and --worker CLI."""

import importlib
from pathlib import Path
import sys

if __name__ == "__main__" and "--worker" in sys.argv:
    import asyncio

    _root = str(Path(__file__).resolve().parents[1])
    if _root not in sys.path:
        sys.path.insert(0, _root)
    from py_modules.integrations.mpris.worker import _run_worker_main

    asyncio.run(_run_worker_main())
else:
    sys.modules[__name__] = importlib.import_module("py_modules.integrations.mpris.service")
