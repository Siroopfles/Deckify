"""Property-based fuzzing suite for Python parsers and untrusted payloads (TEST-03, D-09).

Uses `hypothesis` with configurable profiles:
- `pr` (default): 100 examples per property
- `nightly`: 5,000 examples per property

Controlled via `DECKIFY_FUZZ_PROFILE` and `DECKIFY_FUZZ_SEED`.
"""

from __future__ import annotations

import logging
import os
import sys
import unittest

try:
    import pytest

    _fuzz_mark = pytest.mark.fuzz
except ImportError:  # pragma: no cover - allows `python3 -m unittest` without pytest

    def _fuzz_mark(obj):
        return obj


try:
    from hypothesis import HealthCheck, given, settings
    from hypothesis import strategies as st

    _HAS_HYPOTHESIS = True
except ImportError:  # pragma: no cover - allows `python3 -m unittest discover` when hypothesis is absent
    _HAS_HYPOTHESIS = False

    def given(*_args, **_kwargs):
        def _decorator(fn):
            return fn

        return _decorator

    class _DummySt:
        def __getattr__(self, _name):
            return lambda *a, **kw: _DummySt()

        def map(self, _fn):
            return _DummySt()

    st = _DummySt()
    _untrusted_json = st
    _unicode_adversarial = st


_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

import contextlib  # noqa: E402

from py_modules.contracts.playback import SpotifyDevice, TrackMeta  # noqa: E402
from py_modules.domains.playback.fsm import (  # noqa: E402
    VALID_FSM_STATES,
    PlaybackStateMachine,
)
from py_modules.features import cjk_tables  # noqa: E402
from py_modules.features.romanize import (  # noqa: E402
    align_romalrc_to_lines,
    detect_song_script,
    has_cjk,
    parse_romalrc,
    romanize_chinese,
    romanize_japanese,
    romanize_korean,
    romanize_line,
)
from py_modules.integrations.spotify.client import _parse_lrc_content  # noqa: E402
from py_modules.integrations.steam.vdf_parser import (  # noqa: E402
    normalize_appid,
    parse_appmanifest,
    parse_binary_vdf,
    parse_libraryfolders_vdf,
    parse_text_vdf,
)

logger = logging.getLogger("deckify.fuzz")

FUZZ_PROFILE = os.environ.get("DECKIFY_FUZZ_PROFILE", "pr").strip().lower()
if FUZZ_PROFILE not in ("pr", "nightly"):
    FUZZ_PROFILE = "pr"

FUZZ_SEED = int(os.environ.get("DECKIFY_FUZZ_SEED", "20260405"))

if _HAS_HYPOTHESIS:
    settings.register_profile(
        "pr",
        max_examples=100,
        deadline=None,
        suppress_health_check=[HealthCheck.too_slow],
    )
    settings.register_profile(
        "nightly",
        max_examples=5000,
        deadline=None,
        suppress_health_check=[HealthCheck.too_slow],
    )
    settings.load_profile(FUZZ_PROFILE)

    safe_profile = "nightly" if FUZZ_PROFILE == "nightly" else "pr"
    logger.info("Hypothesis fuzz profile=%s seed=%d", safe_profile, FUZZ_SEED)
    print(f"[fuzz] hypothesis profile={safe_profile} seed={FUZZ_SEED}")

    _json_scalars = st.one_of(
        st.none(),
        st.booleans(),
        st.integers(min_value=-10**12, max_value=10**12),
        st.floats(allow_nan=True, allow_infinity=True),
        st.text(max_size=64),
    )

    _untrusted_json = st.recursive(
        _json_scalars,
        lambda children: st.one_of(
            st.lists(children, max_size=8),
            st.dictionaries(st.text(max_size=24), children, max_size=8),
        ),
        max_leaves=32,
    )

    _unicode_adversarial = st.text(
        alphabet=st.one_of(
            st.characters(min_codepoint=0x3040, max_codepoint=0x30FF),  # Hiragana/Katakana
            st.characters(min_codepoint=0xAC00, max_codepoint=0xD7AF),  # Hangul
            st.characters(min_codepoint=0x4E00, max_codepoint=0x9FFF),  # CJK Unified
            st.characters(min_codepoint=0x0300, max_codepoint=0x036F),  # Combining marks
            st.characters(min_codepoint=0x1F300, max_codepoint=0x1F9FF),  # Emojis
            st.sampled_from(["\x00", "\n", "\r", "\t", " ", "[", "]", ":", ".", "ㅇ", "っ", "ー"]),
            st.characters(max_codepoint=127),
        ),
        max_size=128,
    )


@_fuzz_mark
@unittest.skipUnless(_HAS_HYPOTHESIS, "hypothesis not installed")
class TestFuzzParsers(unittest.TestCase):
    """Property-based fuzzing for Deckify Python parsers and contracts."""

    @given(data=st.binary(max_size=2048))
    def test_parse_binary_vdf_arbitrary_bytes(self, data: bytes):
        result = parse_binary_vdf(data)
        self.assertIsInstance(result, dict)

    @given(
        content=st.one_of(
            st.text(max_size=1024),
            st.lists(
                st.sampled_from(['"', "{", "}", "\\", "\n", "\t", "app", "123", "\x00"]),
                max_size=200,
            ).map("".join),
        )
    )
    def test_parse_text_vdf_and_manifests_arbitrary_text(self, content: str):
        parsed = parse_text_vdf(content)
        self.assertIsInstance(parsed, dict)

        folders = parse_libraryfolders_vdf(content)
        self.assertIsInstance(folders, list)

        manifest = parse_appmanifest(content)
        self.assertTrue(manifest is None or isinstance(manifest, dict))

    @given(
        raw_appid=st.one_of(
            st.none(),
            st.booleans(),
            st.integers(min_value=-(2**64), max_value=2**64),
            st.text(max_size=32),
            st.floats(allow_nan=True, allow_infinity=True),
        )
    )
    def test_normalize_appid_arbitrary_values(self, raw_appid):
        res = normalize_appid(raw_appid)
        if res is not None:
            self.assertIsInstance(res, int)
            self.assertGreaterEqual(res, 0)
            self.assertLess(res, 2**32)

    @given(text=_unicode_adversarial)
    def test_romanize_and_cjk_tables_unicode_safety(self, text: str):
        self.assertIsInstance(cjk_tables.HANGUL_INITIALS, (list, tuple))
        self.assertIsInstance(cjk_tables.HIRAGANA_MAP, dict)
        self.assertIsInstance(cjk_tables.KATAKANA_MAP, dict)
        self.assertIsInstance(cjk_tables.HANZI_PINYIN, dict)

        self.assertIsInstance(has_cjk(text), bool)
        self.assertIsInstance(romanize_korean(text), str)
        self.assertIsInstance(romanize_japanese(text), str)
        self.assertIsInstance(romanize_chinese(text), str)

        line_out = romanize_line(text)
        self.assertTrue(line_out is None or isinstance(line_out, str))

        script = detect_song_script([text])
        self.assertTrue(script is None or script in ("ko", "ja", "zh"))

    @given(
        raw_lrc=st.one_of(
            st.text(max_size=1024),
            st.lists(
                st.tuples(
                    st.integers(min_value=-10, max_value=999),
                    st.integers(min_value=-10, max_value=99),
                    st.integers(min_value=0, max_value=999),
                    _unicode_adversarial,
                ).map(lambda t: f"[{t[0]}:{t[1]:02d}.{t[2]:02d}]{t[3]}"),
                max_size=30,
            ).map("\n".join),
        )
    )
    def test_lrc_parsers_arbitrary_malformed_lines(self, raw_lrc: str):
        parsed_lrc = _parse_lrc_content(raw_lrc)
        self.assertTrue(parsed_lrc is None or isinstance(parsed_lrc, dict))
        if isinstance(parsed_lrc, dict):
            self.assertIn("ok", parsed_lrc)

        roma_entries = parse_romalrc(raw_lrc)
        self.assertIsInstance(roma_entries, list)
        for ts_ms, text in roma_entries:
            self.assertIsInstance(ts_ms, int)
            self.assertGreaterEqual(ts_ms, 0)
            self.assertIsInstance(text, str)

        aligned = align_romalrc_to_lines(
            [{"time": 1000, "text": "line"}],
            roma_entries,
        )
        self.assertIsInstance(aligned, list)

    @given(
        payload=_untrusted_json,
        state=st.one_of(st.none(), st.sampled_from(sorted(VALID_FSM_STATES)), st.text(max_size=16)),
        source=st.sampled_from(["onevent", "web_api", "cdp", "system", "unknown"]),
    )
    def test_untrusted_json_payloads_contracts_and_fsm(self, payload, state, source: str):
        fsm = PlaybackStateMachine()
        track_dict = payload if isinstance(payload, dict) else None
        try:
            res = fsm.apply_event(
                source,
                state=state,
                track=track_dict,
                position_ms=payload if isinstance(payload, int) else None,
            )
            self.assertIn(res.state, VALID_FSM_STATES)
        except (ValueError, TypeError):
            pass

        if isinstance(payload, dict):
            with contextlib.suppress(TypeError, ValueError):
                TrackMeta(**{k: v for k, v in payload.items() if isinstance(k, str)})
            with contextlib.suppress(TypeError, ValueError):
                SpotifyDevice(**{k: v for k, v in payload.items() if isinstance(k, str)})


if __name__ == "__main__":
    unittest.main()
