import hashlib
import io
import os
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path

SHELL = "/bin/sh" if os.path.isfile("/bin/sh") else None
REPO_ROOT = Path(__file__).resolve().parents[2]
INSTALL_SCRIPT = REPO_ROOT / "install.sh"
RELEASE_URL = "https://github.com/Siroopfles/Deckify/releases/download/v1.0.0/Deckify.tar.gz"
RELEASE_JSON = f'{{"assets":[{{"browser_download_url":"{RELEASE_URL}"}}]}}'


def _build_tarball(path: Path, entries: list[tuple[str, bytes | None, str | None, str | None]]) -> str:
    """Create a .tar.gz from (name, data, type, linkname) tuples and return its sha256."""
    with tarfile.open(path, "w:gz") as tf:
        for name, data, kind, linkname in entries:
            info = tarfile.TarInfo(name)
            if kind == "symlink":
                info.type = tarfile.SYMTYPE
                info.linkname = linkname or "/etc/passwd"
                tf.addfile(info)
            elif kind == "hardlink":
                info.type = tarfile.LNKTYPE
                info.linkname = linkname or "Deckify/plugin.json"
                tf.addfile(info)
            else:
                payload = data or b""
                info.size = len(payload)
                tf.addfile(info, io.BytesIO(payload))
    return hashlib.sha256(path.read_bytes()).hexdigest()


@unittest.skipUnless(SHELL, "POSIX shell required")
class InstallScriptTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.home = self.tmpdir / "fake-home"
        self.plugins = self.home / "homebrew" / "plugins"
        self.plugins.mkdir(parents=True)
        self.bin = self.tmpdir / "bin"
        self.bin.mkdir()
        self.assets = self.tmpdir / "assets"
        self.assets.mkdir()
        self.log = self.tmpdir / "commands.log"

        # Fake curl serving release metadata, tarball, and SHA256SUMS.txt from self.assets.
        curl = self.bin / "curl"
        curl.write_text(
            "#!/bin/sh\n"
            'out=""\n'
            'url=""\n'
            "while [ $# -gt 0 ]; do\n"
            '  case "$1" in\n'
            '    -o) out="$2"; shift 2 ;;\n'
            '    --proto) shift 2 ;;\n'
            '    -*) shift ;;\n'
            '    *) url="$1"; shift ;;\n'
            "  esac\n"
            "done\n"
            'case "$url" in\n'
            '  */Deckify.tar.gz) cp "$FAKE_TARBALL" "$out" ;;\n'
            '  */SHA256SUMS.txt) cp "$FAKE_SHA256SUMS" "$out" ;;\n'
            '  */releases/*) printf "%s\\n" "$FAKE_RELEASE_JSON" ;;\n'
            "  *) exit 1 ;;\n"
            "esac\n",
            encoding="utf-8",
            newline="\n",
        )
        curl.chmod(0o755)

        # Fake sudo: executes filesystem commands directly in tmpdir; logs/no-ops systemctl & chown.
        sudo = self.bin / "sudo"
        sudo.write_text(
            "#!/bin/sh\n"
            'printf "%s\\n" "$*" >> "$COMMAND_LOG"\n'
            'case "$1" in\n'
            "  systemctl|chown|pkill) exit 0 ;;\n"
            '  *) exec "$@" ;;\n'
            "esac\n",
            encoding="utf-8",
            newline="\n",
        )
        sudo.chmod(0o755)

        # Stub pgrep so install.sh never inspects host processes.
        pgrep = self.bin / "pgrep"
        pgrep.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8", newline="\n")
        pgrep.chmod(0o755)

        self.tarball = self.assets / "Deckify.tar.gz"
        self.sums = self.assets / "SHA256SUMS.txt"

    def run_install(self, *args: str, home: str | None = None):
        env = {
            **os.environ,
            "PATH": f"{self.bin}:{os.environ.get('PATH', '')}",
            "HOME": str(self.home) if home is None else home,
            "FAKE_RELEASE_JSON": RELEASE_JSON,
            "FAKE_TARBALL": str(self.tarball),
            "FAKE_SHA256SUMS": str(self.sums),
            "COMMAND_LOG": str(self.log),
        }
        if home == "__UNSET__":
            env.pop("HOME", None)
        return subprocess.run(
            [SHELL, str(INSTALL_SCRIPT), *args],
            env=env,
            capture_output=True,
            text=True,
            timeout=15,
        )

    def _write_sums(self, digest: str):
        self.sums.write_text(f"{digest}  Deckify.tar.gz\n", encoding="utf-8")

    def test_valid_tarball_with_matching_checksum_installs(self):
        digest = _build_tarball(
            self.tarball,
            [("Deckify/plugin.json", b'{"name":"Deckify"}\n', None, None)],
        )
        self._write_sums(digest)
        result = self.run_install("--ref", "v1.0.0", "--sha256", digest)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        installed = self.plugins / "Deckify" / "plugin.json"
        self.assertTrue(installed.is_file())
        self.assertIn('"Deckify"', installed.read_text(encoding="utf-8"))

    def test_symlink_entry_is_rejected(self):
        digest = _build_tarball(
            self.tarball,
            [
                ("Deckify/plugin.json", b'{"name":"Deckify"}\n', None, None),
                ("Deckify/evil_sym", None, "symlink", "/etc/passwd"),
            ],
        )
        self._write_sums(digest)
        result = self.run_install("--ref", "v1.0.0")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unsafe link or special", result.stdout + result.stderr)
        self.assertFalse((self.plugins / "Deckify").exists())

    def test_hardlink_entry_is_rejected(self):
        digest = _build_tarball(
            self.tarball,
            [
                ("Deckify/plugin.json", b'{"name":"Deckify"}\n', None, None),
                ("Deckify/evil_hard", None, "hardlink", "Deckify/plugin.json"),
            ],
        )
        self._write_sums(digest)
        result = self.run_install("--ref", "v1.0.0")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unsafe link or special", result.stdout + result.stderr)
        self.assertFalse((self.plugins / "Deckify").exists())

    def test_path_traversal_and_absolute_paths_are_rejected(self):
        for bad_name in ["../escape", "Deckify/../../escape", "/etc/escape"]:
            with self.subTest(bad_name=bad_name):
                digest = _build_tarball(
                    self.tarball,
                    [
                        ("Deckify/plugin.json", b'{"name":"Deckify"}\n', None, None),
                        (bad_name, b"boom", None, None),
                    ],
                )
                self._write_sums(digest)
                result = self.run_install("--ref", "v1.0.0")
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("unsafe paths", result.stdout + result.stderr)
                self.assertFalse((self.plugins / "Deckify").exists())

    def test_checksum_mismatch_is_rejected_before_extraction(self):
        _build_tarball(
            self.tarball,
            [("Deckify/plugin.json", b'{"name":"Deckify"}\n', None, None)],
        )
        self._write_sums("0" * 64)
        result = self.run_install("--ref", "v1.0.0")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("checksum verification failed", result.stdout + result.stderr)
        self.assertFalse((self.plugins / "Deckify").exists())

    def test_cli_sha256_mismatch_is_rejected(self):
        digest = _build_tarball(
            self.tarball,
            [("Deckify/plugin.json", b'{"name":"Deckify"}\n', None, None)],
        )
        self._write_sums(digest)
        result = self.run_install("--ref", "v1.0.0", "--sha256", "a" * 64)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("does not match", result.stdout + result.stderr)
        self.assertFalse((self.plugins / "Deckify").exists())

    def test_unsafe_ref_and_home_are_rejected(self):
        for bad_ref in ["../main", "-flag", "foo/bar", "bad ref"]:
            with self.subTest(bad_ref=bad_ref):
                result = self.run_install("--ref", bad_ref)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("invalid --ref", result.stderr)
        for bad_home in ["/", "", "relative/home", "__UNSET__"]:
            with self.subTest(bad_home=bad_home):
                result = self.run_install(home=bad_home)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("HOME must be", result.stderr)


if __name__ == "__main__":
    unittest.main()
