"""Pure-stdlib local music metadata parser and symlink-safe library scanner."""

from py_modules.features.local_music.metadata import (
    FOLDER_COVER_NAMES,
    MAX_FLAC_BLOCK_BYTES,
    MAX_LOCAL_COVER_BYTES,
    MAX_TAG_BYTES,
    SUPPORTED_EXTENSIONS,
    LocalTrackMetadata,
    decode_synchsafe,
    find_folder_cover,
    parse_audio_metadata,
)
from py_modules.features.local_music.scanner import (
    LocalMusicScanner,
    get_default_music_dirs,
    is_path_within_roots,
)

__all__ = [
    "FOLDER_COVER_NAMES",
    "MAX_FLAC_BLOCK_BYTES",
    "MAX_LOCAL_COVER_BYTES",
    "MAX_TAG_BYTES",
    "SUPPORTED_EXTENSIONS",
    "LocalMusicScanner",
    "LocalTrackMetadata",
    "decode_synchsafe",
    "find_folder_cover",
    "get_default_music_dirs",
    "is_path_within_roots",
    "parse_audio_metadata",
]
