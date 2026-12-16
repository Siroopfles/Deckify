import logging
import os
import stat
import tempfile
import unittest

from py_modules.core.logging import (
    correlation_id_var,
    new_correlation_id,
    redact_text,
    setup_logging,
)


class TestLoggingRedaction(unittest.TestCase):
    def test_redact_text_bearer_and_oauth_keys(self):
        secrets = [
            "BQA_super_secret_access_12345",
            "AQD_super_secret_refresh_67890",
            "pkce_verifier_secret_abcdef",
            "client_secret_xyz987",
            "my_spotify_client_id_112233",
            "oauth_code_999888",
        ]
        sample = (
            f"Authorization: Bearer {secrets[0]} "
            f'{{"access_token": "{secrets[0]}", "refresh_token": "{secrets[1]}"}} '
            f"code_verifier={secrets[2]} client_secret={secrets[3]} "
            f"spotify_client_id={secrets[4]} "
            f"http://127.0.0.1:39281/callback?code={secrets[5]}&code_verifier={secrets[2]}"
        )
        redacted = redact_text(sample)
        for secret in secrets:
            self.assertNotIn(secret, redacted)
        self.assertIn("[REDACTED]", redacted)

    def test_redacting_filter_scrubs_percent_formatted_args(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            handler = setup_logging(tmpdir, logger_name=None)
            logger = logging.getLogger("test.redaction.percent")
            logger.handlers.clear()
            logger.setLevel(logging.DEBUG)
            logger.propagate = False
            logger.addHandler(handler)

            val_a = "BQA_" + "percent_arg_dummy_val"
            val_b = "AQD_" + "percent_arg_dummy_val"
            logger.info(
                "Auth payload access_token=%s refresh_token=%s",
                val_a,
                val_b,
            )
            logger.info("Header: Authorization: Bearer %s", val_a)
            handler.flush()
            handler.close()

            log_path = os.path.join(tmpdir, "deckify.log")
            with open(log_path, encoding="utf-8") as fh:
                content = fh.read()

            self.assertNotIn(val_a, content)
            self.assertNotIn(val_b, content)
            self.assertIn("access_token=[REDACTED]", content)
            self.assertIn("refresh_token=[REDACTED]", content)
            self.assertIn("Bearer [REDACTED]", content)

    def test_correlation_id_propagation_and_generator(self):
        cid = new_correlation_id()
        self.assertEqual(len(cid), 8)
        int(cid, 16)  # valid hex

        with tempfile.TemporaryDirectory() as tmpdir:
            handler = setup_logging(tmpdir, logger_name=None)
            logger = logging.getLogger("test.correlation")
            logger.handlers.clear()
            logger.setLevel(logging.INFO)
            logger.propagate = False
            logger.addHandler(handler)

            logger.info("outside context")
            token = correlation_id_var.set(cid)
            try:
                logger.info("inside context")
            finally:
                correlation_id_var.reset(token)
            logger.info("after reset")

            handler.flush()
            handler.close()

            log_path = os.path.join(tmpdir, "deckify.log")
            with open(log_path, encoding="utf-8") as fh:
                lines = fh.read().splitlines()

            self.assertEqual(len(lines), 3)
            self.assertIn("[-] test.correlation: outside context", lines[0])
            self.assertIn(f"[{cid}] test.correlation: inside context", lines[1])
            self.assertIn("[-] test.correlation: after reset", lines[2])

    def test_rotating_file_handler_rollover(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            handler = setup_logging(tmpdir, max_bytes=200, backup_count=2, logger_name=None)
            logger = logging.getLogger("test.rotation")
            logger.handlers.clear()
            logger.setLevel(logging.INFO)
            logger.propagate = False
            logger.addHandler(handler)

            for i in range(15):
                logger.info("event %d access_token=secret_%d", i, i)

            handler.flush()
            handler.close()

            files = sorted(os.listdir(tmpdir))
            self.assertIn("deckify.log", files)
            self.assertIn("deckify.log.1", files)
            for fname in files:
                fpath = os.path.join(tmpdir, fname)
                if os.name != "nt":
                    self.assertEqual(stat.S_IMODE(os.stat(fpath).st_mode), 0o600)
                with open(fpath, encoding="utf-8") as fh:
                    self.assertNotIn("secret_", fh.read())

    def test_exception_traceback_is_redacted(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            handler = setup_logging(tmpdir, max_bytes=4096, backup_count=1, logger_name=None)
            logger = logging.getLogger("test.exc_redaction")
            logger.handlers.clear()
            logger.setLevel(logging.INFO)
            logger.propagate = False
            logger.addHandler(handler)

            dummy = "BQA_" + "exc_trace_val"
            try:
                raise ValueError(f"Failed request access_token={dummy} Bearer {dummy}")
            except ValueError:
                logger.exception("Unhandled sync error")

            handler.flush()
            handler.close()
            with open(os.path.join(tmpdir, "deckify.log"), encoding="utf-8") as fh:
                content = fh.read()
            self.assertNotIn(dummy, content)
            self.assertIn("[REDACTED]", content)

    def test_setup_logging_attaches_redacting_filter_to_decky_logger(self):
        import io
        import sys
        import types
        from unittest import mock

        from py_modules.core.logging import RedactingFilter

        decky_logger = logging.getLogger("test.fake_decky_logger")
        decky_logger.handlers.clear()
        decky_logger.filters.clear()
        decky_logger.setLevel(logging.INFO)
        decky_logger.propagate = False
        stream = io.StringIO()
        stream_handler = logging.StreamHandler(stream)
        decky_logger.addHandler(stream_handler)

        fake_decky = types.SimpleNamespace(logger=decky_logger)
        with tempfile.TemporaryDirectory() as tmpdir, mock.patch.dict(sys.modules, {"decky": fake_decky}):
            h1 = setup_logging(tmpdir, logger_name=None)
            h2 = setup_logging(tmpdir, logger_name=None)
            h1.close()
            h2.close()

            # Idempotent deduplication check
            redacting_count = sum(isinstance(f, RedactingFilter) for f in decky_logger.filters)
            self.assertEqual(redacting_count, 1)

            secret_token = "BQA_decky_logger_secret_999"
            decky_logger.info("Sending Authorization: Bearer %s", secret_token)
            output = stream.getvalue()
            self.assertNotIn(secret_token, output)
            self.assertIn("Bearer [REDACTED]", output)

    def test_spawn_deck_subprocess_env_strips_loader_vars_and_pins_path(self):
        from unittest import mock

        from py_modules.core.process import _SAFE_PATH, _STRIPPED_ENV_VARS, spawn_deck_subprocess_env

        polluted = {
            "LD_LIBRARY_PATH": "/evil/lib",
            "LD_PRELOAD": "/evil/preload.so",
            "LD_AUDIT": "/evil/audit.so",
            "GCONV_PATH": "/evil/gconv",
            "LOCPATH": "/evil/loc",
            "PATH": "/tmp/hijack:/usr/bin",
        }
        with mock.patch.dict(os.environ, polluted, clear=False):
            env = spawn_deck_subprocess_env(
                extra_env={
                    "LD_PRELOAD": "/override/attempt.so",
                    "LD_LIBRARY_PATH": "/override/lib",
                    "PATH": "/tmp/hijack",
                    "CUSTOM_SAFE": "ok",
                }
            )
        for var in _STRIPPED_ENV_VARS:
            self.assertNotIn(var, env)
        self.assertEqual(env["PATH"], _SAFE_PATH)
        self.assertEqual(env["CUSTOM_SAFE"], "ok")

    def test_build_deck_command_requires_absolute_runuser_when_root(self):
        from unittest import mock

        from py_modules.core import process as proc_mod

        with (
            mock.patch.object(proc_mod.os, "geteuid", return_value=0, create=True),
            mock.patch.object(proc_mod.os.path, "isfile", side_effect=lambda p: p == "/usr/sbin/runuser"),
            mock.patch.object(proc_mod.os, "access", return_value=True),
        ):
            argv, _ = proc_mod._build_deck_command(["/usr/bin/true"], extra_env={"LD_PRELOAD": "/bad.so", "FOO": "bar"})
            self.assertEqual(argv[0], "/usr/sbin/runuser")
            self.assertIn("/usr/bin/env", argv)
            self.assertIn(f"PATH={proc_mod._SAFE_PATH}", argv)
            self.assertIn("FOO=bar", argv)
            self.assertFalse(any(a.startswith("LD_PRELOAD=") for a in argv))

        with (
            mock.patch.object(proc_mod.os, "geteuid", return_value=0, create=True),
            mock.patch.object(proc_mod.os.path, "isfile", return_value=False),
        ):
            with self.assertRaises(RuntimeError):
                proc_mod._build_deck_command(["/usr/bin/true"])


if __name__ == "__main__":
    unittest.main()
