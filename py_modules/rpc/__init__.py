"""Domain RPC mixins composed into main.Plugin."""

from py_modules.rpc.audio_mixin import AudioRpcMixin
from py_modules.rpc.ecosystem_mixin import EcosystemRpcMixin
from py_modules.rpc.library_mixin import LibraryRpcMixin
from py_modules.rpc.playback_mixin import PlaybackRpcMixin
from py_modules.rpc.settings_mixin import SettingsRpcMixin

__all__ = [
    "AudioRpcMixin",
    "EcosystemRpcMixin",
    "LibraryRpcMixin",
    "PlaybackRpcMixin",
    "SettingsRpcMixin",
]
