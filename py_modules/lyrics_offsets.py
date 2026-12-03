"""Transitional module-alias shim preserving legacy py_modules.lyrics_offsets import paths."""

import importlib
import sys

sys.modules[__name__] = importlib.import_module("py_modules.domains.playback.lyrics_offsets")
