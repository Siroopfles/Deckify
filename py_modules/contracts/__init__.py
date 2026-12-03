"""Backend contract definitions for Deckify."""

from py_modules.contracts.common import FieldMeta, RpcError, RpcResult, contract
from py_modules.contracts.features import (
    FEATURE_LABELS,
    OPTIONAL_FEATURE_IDS,
    FeatureStatus,
)
from py_modules.contracts.library import (
    AccentThemeMode,
    AlbumItem,
    ArtistItem,
    ChordBindingsMap,
    DuckingState,
    EpisodeItem,
    OfflineState,
    PlaylistItem,
    PodcastShow,
    QueueItem,
    SyncedLine,
)
from py_modules.contracts.playback import (
    AudioBackend,
    DeviceScope,
    FsmState,
    IntentAction,
    PlaybackIntent,
    PlaybackState,
    RepeatState,
    SpotifyDevice,
    StatusResponse,
    TrackMeta,
)
from py_modules.contracts.rpc import RPC_SPECS, RpcMethodSpec

__all__ = [
    "OPTIONAL_FEATURE_IDS",
    "FEATURE_LABELS",
    "FeatureStatus",
    "FieldMeta",
    "RpcError",
    "RpcResult",
    "contract",
    "OfflineState",
    "AccentThemeMode",
    "PlaylistItem",
    "AlbumItem",
    "ArtistItem",
    "EpisodeItem",
    "PodcastShow",
    "QueueItem",
    "SyncedLine",
    "ChordBindingsMap",
    "DuckingState",
    "AudioBackend",
    "DeviceScope",
    "FsmState",
    "IntentAction",
    "RepeatState",
    "TrackMeta",
    "SpotifyDevice",
    "PlaybackIntent",
    "PlaybackState",
    "StatusResponse",
    "RPC_SPECS",
    "RpcMethodSpec",
]
