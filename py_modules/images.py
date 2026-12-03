"""Transitional module-alias shim preserving legacy py_modules.images import paths."""

import importlib
import sys

sys.modules[__name__] = importlib.import_module("py_modules.integrations.images.proxy")
