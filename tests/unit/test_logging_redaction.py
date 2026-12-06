import logging
import os
import tempfile
import unittest

from py_modules.core.logging import (
    CorrelationIdFilter,
    RedactingFilter,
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

            secret_access = "BQA_percent_arg_secret_token"
            secret_refresh = "AQD_percent_arg_refresh_token"
            logger.info(
                "Auth payload access_token=%s refresh_token=%s",
                secret_access,
                secret_refresh,
            )
            logger.info("Header: Authorization: Bearer %s", secret_access)
            handler.flush()
            handler.close()

            log_path = os.path.join(tmpdir, "deckify.log")
            with open(log_path, "r", encoding="utf-8") as fh:
                content = fh.read()

            self.assertNotIn(secret_access, content)
            self.assertNotIn(secret_refresh, content)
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
            with open(log_path, "r", encoding="utf-8") as fh:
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
                with open(os.path.join(tmpdir, fname), "r", encoding="utf-8") as fh:
                    self.assertNotIn("secret_", fh.read())


if __name__ == "__main__":
    unittest.main()
