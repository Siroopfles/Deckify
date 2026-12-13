import json
import os
import stat
import tempfile
import unittest
from unittest.mock import patch

from py_modules.core.atomic_io import (
    atomic_write_bytes,
    atomic_write_json,
    quarantine_corrupt_file,
)


class TestAtomicIO(unittest.TestCase):
    def test_atomic_write_json_writes_valid_json_and_cleans_tmp(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            target = os.path.join(tmpdir, "nested", "settings.json")
            payload = {"schema_version": 2, "audio": {"auto_ducking": True}}

            atomic_write_json(target, payload)

            self.assertTrue(os.path.isfile(target))
            with open(target, encoding="utf-8") as f:
                loaded = json.load(f)
            self.assertEqual(loaded, payload)

            # Zero leftover .tmp_* files in target directory
            leftovers = [
                name for name in os.listdir(os.path.dirname(target))
                if name.startswith(".tmp_")
            ]
            self.assertEqual(leftovers, [])

            # Check 0o600 permissions on POSIX
            if os.name == "posix":
                mode = stat.S_IMODE(os.stat(target).st_mode)
                self.assertEqual(mode, 0o600)

    def test_atomic_write_bytes_writes_raw_bytes(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            target = os.path.join(tmpdir, "tokens.bin")
            atomic_write_bytes(target, b"secret-token-bytes")
            with open(target, "rb") as f:
                self.assertEqual(f.read(), b"secret-token-bytes")

    def test_simulated_fsync_failure_preserves_existing_file_and_cleans_tmp(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            target = os.path.join(tmpdir, "settings.json")
            original = {"schema_version": 2, "keep": "original"}
            atomic_write_json(target, original)

            with (
                patch("py_modules.core.atomic_io.os.fsync", side_effect=OSError("disk full")),
                self.assertRaises(OSError),
            ):
                atomic_write_json(target, {"schema_version": 2, "keep": "corrupted"})

            with open(target, encoding="utf-8") as f:
                self.assertEqual(json.load(f), original)

            leftovers = [name for name in os.listdir(tmpdir) if name.startswith(".tmp_")]
            self.assertEqual(leftovers, [])

    def test_simulated_json_serialization_failure_preserves_existing_file(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            target = os.path.join(tmpdir, "settings.json")
            original = {"valid": True}
            atomic_write_json(target, original)

            with self.assertRaises(TypeError):
                atomic_write_json(target, {"bad": object()})

            with open(target, encoding="utf-8") as f:
                self.assertEqual(json.load(f), original)

            leftovers = [name for name in os.listdir(tmpdir) if name.startswith(".tmp_")]
            self.assertEqual(leftovers, [])

    def test_quarantine_corrupt_file_moves_to_backup_and_handles_missing(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            missing = os.path.join(tmpdir, "does_not_exist.json")
            self.assertIsNone(quarantine_corrupt_file(missing))

            corrupt = os.path.join(tmpdir, "settings.json")
            with open(corrupt, "w", encoding="utf-8") as f:
                f.write("{not valid json")

            backup = quarantine_corrupt_file(corrupt, suffix_ts="20261203T193500Z")
            self.assertEqual(backup, f"{corrupt}.corrupt.20261203T193500Z")
            self.assertFalse(os.path.exists(corrupt))
            self.assertTrue(os.path.isfile(backup))
            with open(backup, encoding="utf-8") as f:
                self.assertEqual(f.read(), "{not valid json")

    def test_quarantine_corrupt_file_never_raises_on_os_error(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            corrupt = os.path.join(tmpdir, "settings.json")
            with open(corrupt, "w", encoding="utf-8") as f:
                f.write("corrupt")

            with patch("py_modules.core.atomic_io.os.replace", side_effect=OSError("perm denied")):
                result = quarantine_corrupt_file(corrupt, suffix_ts="123")
                self.assertIsNone(result)


if __name__ == "__main__":
    unittest.main()
