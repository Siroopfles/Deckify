"""Unit tests for pure-stdlib contract definitions and scripts/codegen.py."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class TestCodegenContracts(unittest.TestCase):
    """Verify pure-stdlib dataclass contracts, codegen output, and --check drift gate."""

    def test_codegen_generates_schemas_ts_and_validators(self) -> None:
        from py_modules.contracts.common import RpcError, RpcResult
        from py_modules.contracts.playback import (
            PlaybackIntent,
            PlaybackState,
            SpotifyDevice,
            StatusResponse,
            TrackMeta,
        )
        import scripts.codegen as codegen

        self.assertTrue(getattr(TrackMeta, "__contract_passthrough__", False))
        self.assertTrue(getattr(SpotifyDevice, "__contract_passthrough__", False))
        self.assertFalse(getattr(PlaybackState, "__contract_passthrough__", True))
        self.assertFalse(getattr(StatusResponse, "__contract_passthrough__", True))
        self.assertFalse(getattr(PlaybackIntent, "__contract_passthrough__", True))
        self.assertFalse(getattr(RpcError, "__contract_passthrough__", True))
        self.assertFalse(getattr(RpcResult, "__contract_passthrough__", True))

        outputs = codegen.render_all()
        self.assertIn("contracts/common.schema.json", outputs)
        self.assertIn("contracts/playback.schema.json", outputs)
        self.assertIn("src/contracts/rpc.ts", outputs)
        self.assertIn("src/contracts/validators.ts", outputs)

        playback_schema = json.loads(outputs["contracts/playback.schema.json"])
        self.assertTrue(playback_schema["definitions"]["TrackMeta"]["additionalProperties"])
        self.assertFalse(playback_schema["definitions"]["PlaybackState"]["additionalProperties"])
        self.assertFalse(playback_schema["definitions"]["StatusResponse"]["additionalProperties"])

        validators_ts = outputs["src/contracts/validators.ts"]
        self.assertIn("export const TrackMetaSchema = v.looseObject(", validators_ts)
        self.assertIn("export const SpotifyDeviceSchema = v.looseObject(", validators_ts)
        self.assertIn("export const PlaybackStateSchema = v.strictObject(", validators_ts)
        self.assertIn("export const StatusResponseSchema = v.strictObject(", validators_ts)

    def test_codegen_check_passes_when_synced_and_fails_on_drift(self) -> None:
        import scripts.codegen as codegen

        # Ensure disk is synced first
        codegen.write_all()
        proc_ok = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "codegen.py"), "--check"],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc_ok.returncode, 0, msg=proc_ok.stdout + proc_ok.stderr)

        # Test drift detection in an isolated temp root
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            codegen.write_all(root=tmp_root)
            self.assertEqual(codegen.check_all(root=tmp_root), [])

            target = tmp_root / "src" / "contracts" / "validators.ts"
            target.write_text(target.read_text(encoding="utf-8") + "\n// drift\n", encoding="utf-8")
            drifted = codegen.check_all(root=tmp_root)
            self.assertIn("src/contracts/validators.ts", drifted)


if __name__ == "__main__":
    unittest.main()
