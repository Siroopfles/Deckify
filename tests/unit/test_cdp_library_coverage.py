"""Unit tests for py_modules.integrations.cdp.library helpers."""

from __future__ import annotations

from py_modules.integrations.cdp import library as cdp_lib


def test_cdp_fetch_folder_tree_variants() -> None:
    sample = [{"id": "sp-1", "name": "Rock", "playlists": [], "subfolders": []}]
    assert cdp_lib.cdp_fetch_folder_tree(eval_fn=lambda *_a, **_kw: sample) == sample
    assert cdp_lib.cdp_fetch_folder_tree(eval_fn=lambda *_a, **_kw: {"ok": True, "tree": sample}) == sample
    assert cdp_lib.cdp_fetch_folder_tree(eval_fn=lambda *_a, **_kw: {"ok": False}) is None

    def boom(*_a, **_kw):
        raise RuntimeError("cdp down")

    assert cdp_lib.cdp_fetch_folder_tree(eval_fn=boom) is None


def test_cdp_toggle_like_and_liked_tracks() -> None:
    ok_eval = lambda *_a, **_kw: {"ok": True}  # noqa: E731
    fail_eval = lambda *_a, **_kw: {"ok": False, "error": "nope"}  # noqa: E731
    empty_fail = lambda *_a, **_kw: {}  # noqa: E731

    assert cdp_lib.cdp_toggle_like_track("spotify:track:1", liked=True, eval_fn=ok_eval) == {"ok": True}
    assert cdp_lib.cdp_toggle_like_track("spotify:track:1", liked=False, eval_fn=fail_eval)["ok"] is False
    assert cdp_lib.cdp_toggle_like_track("spotify:track:1", eval_fn=empty_fail)["ok"] is False

    liked_res = cdp_lib.cdp_get_liked_tracks(
        offset=0,
        fetch_all=True,
        limit=50,
        eval_fn=lambda *_a, **_kw: {"ok": True, "tracks": [{"id": "t1"}], "total": 1, "offset": 0},
    )
    assert liked_res["ok"] is True
    assert liked_res["total"] == 1
    assert cdp_lib.cdp_get_liked_tracks(eval_fn=empty_fail)["ok"] is False


def test_cdp_get_playlist_tracks_and_episodes() -> None:
    assert cdp_lib.cdp_get_playlist_tracks(None)["ok"] is False  # type: ignore[arg-type]
    assert cdp_lib.cdp_get_playlist_tracks("   ")["ok"] is False

    ok_pl = lambda *_a, **_kw: {  # noqa: E731
        "ok": True,
        "tracks": [{"id": "t1"}],
        "total": 1,
        "playlist_description": "<b>Hello</b> world",
    }
    res = cdp_lib.cdp_get_playlist_tracks("spotify:playlist:abc123", eval_fn=ok_pl)
    assert res["ok"] is True
    assert res["playlist_description"] == "Hello world"
    assert cdp_lib.cdp_get_playlist_tracks("abc", eval_fn=lambda *_a, **_kw: {})["ok"] is False

    ep_res = cdp_lib.cdp_get_saved_episodes(
        eval_fn=lambda *_a, **_kw: {"ok": True, "episodes": [{"id": "e1"}], "total": 1, "offset": 0}
    )
    assert ep_res["ok"] is True
    assert cdp_lib.cdp_get_saved_episodes(eval_fn=lambda *_a, **_kw: {})["ok"] is False


def test_cdp_playlist_mutations() -> None:
    ok = lambda *_a, **_kw: {"ok": True, "uri": "spotify:playlist:p1", "id": "p1"}  # noqa: E731
    fail = lambda *_a, **_kw: {}  # noqa: E731

    # Create
    assert cdp_lib.cdp_create_playlist("")["ok"] is False
    assert cdp_lib.cdp_create_playlist("Mix", description="desc", eval_fn=ok)["ok"] is True
    assert cdp_lib.cdp_create_playlist("Mix", eval_fn=fail)["ok"] is False

    # Update
    assert cdp_lib.cdp_update_playlist_details("", "New")["ok"] is False
    assert cdp_lib.cdp_update_playlist_details("p1", "  ")["ok"] is False
    assert cdp_lib.cdp_update_playlist_details("p1", "New", "d", eval_fn=ok)["ok"] is True
    assert cdp_lib.cdp_update_playlist_details("spotify:playlist:p1", "New", eval_fn=fail)["ok"] is False

    # Delete
    assert cdp_lib.cdp_delete_playlist("")["ok"] is False
    assert cdp_lib.cdp_delete_playlist("p1", eval_fn=ok) == {"ok": True}
    assert cdp_lib.cdp_delete_playlist("p1", eval_fn=fail)["ok"] is False

    # Reorder
    assert cdp_lib.cdp_reorder_playlist_track("", "u1", "u2")["ok"] is False
    assert cdp_lib.cdp_reorder_playlist_track("p1", "u1", "u2", move_after=True, eval_fn=ok) == {"ok": True}
    assert cdp_lib.cdp_reorder_playlist_track("p1", "u1", "u2", eval_fn=fail)["ok"] is False

    # Remove
    assert cdp_lib.cdp_remove_from_playlist("", "spotify:track:1")["ok"] is False
    assert cdp_lib.cdp_remove_from_playlist("p1", "spotify:track:1", uid="u1", eval_fn=ok) == {"ok": True}
    assert cdp_lib.cdp_remove_from_playlist("p1", "spotify:track:1", eval_fn=fail)["ok"] is False

    # Add
    assert cdp_lib.cdp_add_to_playlist("p1", [])["ok"] is False
    assert cdp_lib.cdp_add_to_playlist("p1", ["spotify:track:1"], eval_fn=ok) == {"ok": True}
    assert cdp_lib.cdp_add_to_playlist("p1", ["spotify:track:1"], eval_fn=fail)["ok"] is False
