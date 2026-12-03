"""Transitional module-alias shim preserving legacy py_modules.cjk_tables import paths."""

import importlib
import sys

sys.modules[__name__] = importlib.import_module("py_modules.features.cjk_tables")
