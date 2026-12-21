import os
import subprocess
import tempfile
import unittest
from pathlib import Path

BASH = "/usr/bin/bash" if os.path.isfile("/usr/bin/bash") else "/bin/bash"
REPO_ROOT = Path(__file__).resolve().parents[2]
DEPLOY_SCRIPT = REPO_ROOT / "deploy.sh"


@unittest.skipUnless(os.path.isfile(BASH), "bash required")
class DeployScriptTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.bin = self.tmpdir / "bin"
        self.bin.mkdir()
        self.log = self.tmpdir / "calls.log"
        self.workspace = self.tmpdir / "repo"
        self.workspace.mkdir()
        (self.workspace / "dist").mkdir()
        (self.workspace / "dist" / "index.js").write_text("console.log('ok');\n", encoding="utf-8")
        (self.workspace / "py_modules").mkdir()
        (self.workspace / "main.py").write_text("# main\n", encoding="utf-8")
        (self.workspace / "package.json").write_text("{}\n", encoding="utf-8")
        (self.workspace / "plugin.json").write_text('{"name":"Deckify"}\n', encoding="utf-8")

        self.script = self.workspace / "deploy.sh"
        self.script.write_text(DEPLOY_SCRIPT.read_text(encoding="utf-8"), encoding="utf-8", newline="\n")
        self.script.chmod(0o755)

        ssh = self.bin / "ssh"
        ssh.write_text(
            "#!/usr/bin/env bash\n"
            'printf "SSH: %s\\n" "$*" >> "$CALL_LOG"\n'
            'if [[ "$*" == *"test -w"* ]] && [[ "${FAKE_WRITABLE:-0}" == "0" ]]; then exit 1; fi\n'
            "exit 0\n",
            encoding="utf-8",
            newline="\n",
        )
        ssh.chmod(0o755)

        scp = self.bin / "scp"
        scp.write_text(
            "#!/usr/bin/env bash\n"
            'printf "SCP: %s\\n" "$*" >> "$CALL_LOG"\n'
            'if [[ "${FAKE_SCP_FAIL_PLUGIN_JSON:-0}" == "1" ]] && [[ "$*" == *"plugin.json"* ]]; then exit 1; fi\n'
            "exit 0\n",
            encoding="utf-8",
            newline="\n",
        )
        scp.chmod(0o755)

    def run_deploy(self, *args: str, env_overrides: dict[str, str] | None = None):
        env = {
            **os.environ,
            "PATH": f"{self.bin}:{os.environ.get('PATH', '')}",
            "CALL_LOG": str(self.log),
            "FAKE_WRITABLE": "0",
            "FAKE_SCP_FAIL_PLUGIN_JSON": "0",
        }
        for key in ("DECK_IP", "DECK_PORT", "DECK_USER", "DECK_DIR", "PLUGIN_NAME"):
            env.pop(key, None)
        if env_overrides:
            env.update(env_overrides)
        return subprocess.run(
            [BASH, str(self.script), *args],
            env=env,
            capture_output=True,
            text=True,
            timeout=10,
        )

    def read_calls(self) -> list[str]:
        return self.log.read_text(encoding="utf-8").splitlines() if self.log.exists() else []

    def test_parametrized_user_and_dir_without_hardcoded_deck_chown(self):
        result = self.run_deploy(
            env_overrides={"DECK_USER": "gamer", "FAKE_SCP_FAIL_PLUGIN_JSON": "1"}
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        calls = "\n".join(self.read_calls())
        self.assertIn("gamer@steamdeck.local", calls)
        self.assertIn("chown -R gamer:gamer /home/gamer/homebrew/plugins/Deckify", calls)
        self.assertNotIn("deck:deck", calls)
        self.assertIn("sudo chown gamer:gamer /home/gamer/homebrew/plugins/Deckify/plugin.json", result.stdout)
        self.assertIn("SSH: ", calls)
        self.assertIn(" -- gamer@steamdeck.local ", calls)

    def test_explicit_cli_user_host_and_dir_override(self):
        result = self.run_deploy(
            "steamuser@mybox.local",
            env_overrides={"DECK_DIR": "/opt/steamuser", "FAKE_WRITABLE": "1"},
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Target: steamuser@mybox.local:/opt/steamuser/homebrew/plugins/Deckify", result.stdout)
        calls = "\n".join(self.read_calls())
        self.assertIn(" -- steamuser@mybox.local ", calls)
        self.assertIn("SCP: -P 22 -o StrictHostKeyChecking=accept-new -o ConnectTimeout=5 -- ", calls)

    def test_partial_vscode_settings_does_not_fail_under_pipefail(self):
        vscode = self.workspace / ".vscode"
        vscode.mkdir()
        (vscode / "settings.json").write_text('{"deckip": "deckbox.local"}\n', encoding="utf-8")
        result = self.run_deploy(env_overrides={"FAKE_WRITABLE": "1"})
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Target: deck@deckbox.local:/home/deck/homebrew/plugins/Deckify", result.stdout)

    def test_injection_inputs_are_rejected_before_ssh(self):
        cases = [
            ({}, ("-oProxyCommand=id",)),
            ({}, ("deck;id@steamdeck.local",)),
            ({}, ("deck@host$(id)",)),
            ({"DECK_USER": "deck:root"}, ()),
            ({"DECK_USER": "-leading"}, ()),
            ({"DECK_IP": "host name"}, ()),
            ({"DECK_DIR": "relative/dir"}, ()),
            ({"DECK_DIR": "/home/deck/../etc"}, ()),
            ({"DECK_DIR": "/home/deck;id"}, ()),
            ({"PLUGIN_NAME": "../other"}, ()),
            ({"DECK_PORT": "22;id"}, ()),
            ({"DECK_PORT": "0"}, ()),
            ({"DECK_PORT": "70000"}, ()),
        ]
        for env_overrides, args in cases:
            with self.subTest(env_overrides=env_overrides, args=args):
                result = self.run_deploy(*args, env_overrides=env_overrides)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(self.read_calls(), [])

    def test_source_has_no_hardcoded_lan_ip_or_deck_colon_deck(self):
        content = DEPLOY_SCRIPT.read_text(encoding="utf-8")
        self.assertNotIn("192.168", content)
        self.assertNotIn("deck:deck", content)


if __name__ == "__main__":
    unittest.main()
