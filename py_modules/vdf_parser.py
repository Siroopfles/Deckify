"""Transitional module-alias shim preserving legacy py_modules.vdf_parser import paths."""

import importlib
import sys

sys.modules[__name__] = importlib.import_module("py_modules.integrations.steam.vdf_parser")
