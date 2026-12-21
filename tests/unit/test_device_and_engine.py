import asyncio
import json
import os
import socket
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock, patch

from py_modules.core import config as common
from py_modules.domains.audio import device, engine
from py_modules.integrations.images import proxy as images


class DeviceModuleTests(unittest.IsolatedAsyncioTestCase):
    def test_resolve_device_hostname(self):
        with patch("socket.gethostname", return_value="my-steamdeck"):
            self.assertEqual(device.resolve_device_hostname(), "my-steamdeck")
        with patch("socket.gethostname", side_effect=Exception("Failed")):
            self.assertEqual(device.resolve_device_hostname(), "Steam Deck")

    def test_get_lan_ip(self):
        mock_sock = MagicMock()
        mock_sock.getsockname.return_value = ["192.168.1.100", 50000]
        with patch("socket.socket", return_value=mock_sock):
            self.assertEqual(device._get_lan_ip(), "192.168.1.100")

        with patch("socket.socket", side_effect=Exception("No network")):
            self.assertEqual(device._get_lan_ip(), "127.0.0.1")

    def test_get_mdns_host(self):
        with patch("socket.gethostname", return_value="steamdeck"):
            self.assertEqual(device._get_mdns_host(), "steamdeck.local")
        with (
            patch("socket.gethostname", side_effect=Exception("error")),
            patch.object(device, "_get_lan_ip", return_value="192.168.1.50"),
        ):
            self.assertEqual(device._get_mdns_host(), "192.168.1.50")

    def test_ensure_ssl_cert_paths(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cert_file = os.path.join(tmpdir, "cert.pem")
            key_file = os.path.join(tmpdir, "key.pem")

            with patch.object(device, "SSL_CERT", cert_file), \
                 patch.object(device, "SSL_KEY", key_file):

                # 1. openssl fails (non-zero return code)
                with patch("subprocess.run") as mock_run:
                    mock_run.return_value = SimpleNamespace(returncode=1, stderr="Bad args")
                    ctx, err = device._ensure_ssl_cert()
                    self.assertIsNone(ctx)
                    self.assertIn("openssl failed", err)

                # 2. openssl raises exception
                with patch("subprocess.run", side_effect=Exception("Missing openssl")):
                    ctx, err = device._ensure_ssl_cert()
                    self.assertIsNone(ctx)
                    self.assertIn("Failed to run openssl", err)

                # 3. openssl succeeds and cert loads
                with patch("subprocess.run") as mock_run, \
                     patch("ssl.SSLContext") as mock_ctx_cls:
                    mock_run.return_value = SimpleNamespace(returncode=0, stderr="")
                    # create empty dummy files
                    open(cert_file, "w").close()
                    open(key_file, "w").close()
                    mock_ctx = MagicMock()
                    mock_ctx_cls.return_value = mock_ctx

                    ctx, err = device._ensure_ssl_cert()
                    self.assertIsNotNone(ctx)
                    self.assertIsNone(err)
                    mock_ctx.load_cert_chain.assert_called_once_with(cert_file, key_file)

                # 4. load_cert_chain fails
                with patch("ssl.SSLContext") as mock_ctx_cls:
                    mock_ctx = MagicMock()
                    mock_ctx.load_cert_chain.side_effect = Exception("Corrupt pem")
                    mock_ctx_cls.return_value = mock_ctx

                    ctx, err = device._ensure_ssl_cert()
                    self.assertIsNone(ctx)
                    self.assertIn("Failed to load SSL cert", err)

    def test_shutdown_system_sync(self):
        with patch("subprocess.Popen") as mock_popen:
            device.shutdown_system_sync()
            # 47-04: absolute systemctl path, fixed argv, sanitized env
            # (no LD_LIBRARY_PATH) instead of a bare PATH-resolved name.
            mock_popen.assert_called_once()
            argv = mock_popen.call_args[0][0]
            self.assertEqual(argv, ["/usr/bin/systemctl", "poweroff"])
            self.assertFalse(mock_popen.call_args[1]["shell"])
            self.assertNotIn("LD_LIBRARY_PATH", mock_popen.call_args[1]["env"])

    async def test_suspend_resume_monitor_lifecycle(self):
        on_sleep = AsyncMock()
        on_resume = AsyncMock()
        monitor = device.SuspendResumeMonitor(on_sleep=on_sleep, on_resume=on_resume)

        # Idempotent start
        with patch.object(monitor, "_monitor_loop", new_callable=AsyncMock):
            monitor.start()
            self.assertTrue(monitor._running)
            monitor.start()
            self.assertTrue(monitor._running)

            await monitor.stop()
            self.assertFalse(monitor._running)
            self.assertIsNone(monitor._task)

    async def test_suspend_resume_monitor_loop_busctl_missing(self):
        monitor = device.SuspendResumeMonitor()
        monitor._running = True
        # The loop probes candidates with isfile/access (47-04 absolute
        # binaries); patching os.path.exists left the real busctl in place
        # and this test hung forever in `busctl monitor` on hosts/CI with
        # busctl installed.
        with patch("os.path.isfile", return_value=False), patch("os.access", return_value=False):
            result = await asyncio.wait_for(monitor._monitor_loop(), timeout=5)
            self.assertIsNone(result)
            # Exits cleanly when busctl is missing

    async def test_suspend_resume_monitor_loop_events(self):
        on_sleep = AsyncMock()
        on_resume = AsyncMock()
        sync_sleep = Mock()
        monitor = device.SuspendResumeMonitor(on_sleep=on_sleep, on_resume=on_resume)
        monitor._running = True

        mock_proc = MagicMock()
        # Feed 3 lines: prepare for sleep true, prepare for sleep false, then empty (EOF)
        mock_proc.stdout.readline = AsyncMock(side_effect=[
            b"org.freedesktop.login1 Member=PrepareForSleep boolean true\n",
            b"org.freedesktop.login1 Member=PrepareForSleep boolean false\n",
            b"",
        ])

        with patch("os.path.isfile", return_value=True), patch("os.access", return_value=True), \
             patch("asyncio.create_subprocess_exec", return_value=mock_proc), \
             patch("asyncio.sleep", new_callable=AsyncMock) as mock_sleep:
            # Run one iteration of the outer loop then stop
            async def stop_after_read(*args, **kwargs):
                monitor._running = False
            mock_sleep.side_effect = stop_after_read

            await monitor._monitor_loop()
            on_sleep.assert_awaited()
            on_resume.assert_awaited()

        # Test sync callback execution and exception safety
        monitor2 = device.SuspendResumeMonitor(on_sleep=sync_sleep, on_resume=Mock(side_effect=Exception("Boom")))
        monitor2._running = True
        mock_proc2 = MagicMock()
        mock_proc2.stdout.readline = AsyncMock(side_effect=[
            b"PrepareForSleep: true\n",
            b"PrepareForSleep: false\n",
            b"",
        ])
        with patch("os.path.isfile", return_value=True), patch("os.access", return_value=True), \
             patch("asyncio.create_subprocess_exec", return_value=mock_proc2), \
             patch("asyncio.sleep", new_callable=AsyncMock) as mock_sleep2:
            async def stop2(*args, **kwargs):
                monitor2._running = False
            mock_sleep2.side_effect = stop2
            await monitor2._monitor_loop()
            sync_sleep.assert_called()


class EngineModuleTests(unittest.TestCase):
    def test_parse_pactl_sink_inputs_various(self):
        # Empty input
        self.assertIsNone(engine._parse_pactl_sink_inputs(""))

        # No matching spotify / librespot input
        unrelated = """
Sink Input #10
    Driver: PipeWire
    application.name = "firefox"
    Sample Specification: s16le 2ch 48000Hz
"""
        self.assertIsNone(engine._parse_pactl_sink_inputs(unrelated))

        # Spotify Client corked vs active
        corked_sp = """
Sink Input #1
    application.name = "com.spotify.Client"
    Sample Specification: s24le 2ch 44100Hz
    Resample method: soxr
    Corked: yes
"""
        res_corked = engine._parse_pactl_sink_inputs(corked_sp)
        self.assertIsNotNone(res_corked)
        self.assertFalse(res_corked["active"])
        self.assertEqual(res_corked["format_label"], "24-bit · 44.1 kHz")

    def test_cdp_get_page_target(self):
        targets = [
            {"id": "1", "type": "background_page", "title": "bg"},
            {"id": "2", "type": "page", "title": "Main Window", "webSocketDebuggerUrl": "ws://127.0.0.1:9229/page/2"},
        ]
        with patch("urllib.request.urlopen") as mock_open:
            resp = MagicMock()
            resp.read.return_value = json.dumps(targets).encode("utf-8")
            resp.__enter__.return_value = resp
            mock_open.return_value = resp

            # By page type
            t = engine._cdp_get_page_target(9229)
            self.assertEqual(t["id"], "2")

            # By title
            t_title = engine._cdp_get_page_target(9229, target_title="Main Window")
            self.assertEqual(t_title["id"], "2")

        with patch("urllib.request.urlopen", side_effect=Exception("Offline")):
            self.assertIsNone(engine._cdp_get_page_target(9229))

    def test_cdp_call_and_evaluate(self):
        # Target not available -> None
        with patch.object(engine, "_cdp_get_page_target", return_value=None):
            self.assertIsNone(engine._cdp_call("Test.method"))

        target = {"webSocketDebuggerUrl": "ws://127.0.0.1:9229/devtools/page/test"}
        with patch.object(engine, "_cdp_get_page_target", return_value=target):
            mock_sock = MagicMock()
            handshake_resp = b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n"

            # Construct valid unmasked text frame containing {"id": 1, "result": {"result": {"value": "success"}}}
            msg_bytes = json.dumps({"id": 1, "result": {"result": {"value": "success"}}}).encode("utf-8")
            frame = bytearray([0x81, len(msg_bytes)]) + msg_bytes

            mock_sock.recv.side_effect = [handshake_resp, bytes(frame), b""]

            with patch("socket.create_connection", return_value=mock_sock):
                res = engine._cdp_call("Test.method")
                self.assertIsNotNone(res)
                self.assertEqual(res["result"]["value"], "success")

            # Test evaluate wrapper
            with patch.object(engine, "_cdp_call") as mock_call:
                mock_call.return_value = {"result": {"value": 123}}
                val = engine._cdp_evaluate("1 + 1")
                self.assertEqual(val, 123)

                mock_call.return_value = None
                self.assertIsNone(engine._cdp_evaluate("bad"))

    def test_fetch_spotify_cdp_folder_tree(self):
        fake_tree = [
            {"id": "root-1", "name": "Playlists", "type": "folder", "playlists": [{"id": "pl-1", "name": "Vibes"}]}
        ]
        with patch.object(engine, "_cdp_evaluate", return_value=fake_tree):
            res = engine._fetch_spotify_cdp_folder_tree()
            self.assertEqual(len(res), 1)
            self.assertEqual(res[0]["name"], "Playlists")


class ImagesModuleTests(unittest.IsolatedAsyncioTestCase):
    def test_image_redirect_handler_limits(self):
        handler = images._ImageRedirectHandler()
        req = MagicMock()
        # Invalid host raises ValueError
        with self.assertRaises(ValueError):
            handler.redirect_request(req, None, 302, "Found", {}, "https://evil.com/bad.png")

    def test_fetch_spotify_image_size_limit(self):
        # 47-02: pinned fetch resolves DNS and requires public answers;
        # mock resolution + cache miss instead of touching real DNS/disk.
        public_dns = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))]
        with patch("urllib.request.build_opener") as mock_opener_cls, \
             patch(
                 "py_modules.integrations.images.proxy.socket.getaddrinfo",
                 return_value=public_dns,
             ), \
             patch("os.path.isfile", return_value=False):
            mock_opener = MagicMock()
            mock_resp = MagicMock()
            mock_resp.headers = MagicMock()
            mock_resp.headers.get_content_type.return_value = "image/jpeg"
            # Return body larger than 5MB
            mock_resp.read.return_value = b"x" * (6 * 1024 * 1024)
            mock_resp.__enter__.return_value = mock_resp
            mock_opener.open.return_value = mock_resp
            mock_opener_cls.return_value = mock_opener

            with self.assertRaises(RuntimeError) as cm:
                images._fetch_spotify_image("https://i.scdn.co/image/large")
            self.assertIn("size limit", str(cm.exception))


class AdditionalCoverageTests(unittest.IsolatedAsyncioTestCase):
    def test_settings_load_fallbacks_and_sanitization(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            f = os.path.join(tmpdir, "invalid_settings.json")
            # 1. Invalid backend & quality for librespot
            with open(f, "w") as fp:
                json.dump({
                    "audio_backend": "nonexistent_backend",
                    "audio_quality": "invalid_qual",
                    "device_name": "Steam Deck",
                    "device_name_customized": False,
                }, fp)
            s1 = common._load_settings(f)
            self.assertEqual(s1["audio_backend"], "librespot")
            self.assertEqual(s1["audio_quality"], "320")
            self.assertEqual(s1["device_name"], "")

            # 2. Spotify Client with lossless quality
            with open(f, "w") as fp:
                json.dump({
                    "audio_backend": "spotify_client",
                    "audio_quality": "lossless",
                }, fp)
            s2 = common._load_settings(f)
            self.assertEqual(s2["audio_quality"], "lossless")
            self.assertEqual(s2["bitrate"], 320)

            # 3. Spotify Client with invalid quality
            with open(f, "w") as fp:
                json.dump({
                    "audio_backend": "spotify_client",
                    "audio_quality": "unknown_q",
                }, fp)
            s3 = common._load_settings(f)
            self.assertEqual(s3["audio_quality"], "320")

    async def test_suspend_monitor_stop_with_proc(self):
        mon = device.SuspendResumeMonitor()
        mock_proc = MagicMock()
        mock_proc.terminate = Mock()
        mock_proc.wait = AsyncMock()
        mon._proc = mock_proc
        mon._running = True

        await mon.stop()
        mock_proc.terminate.assert_called_once()
        mock_proc.wait.assert_awaited_once()
        self.assertIsNone(mon._proc)

    def test_cdp_call_extended_payload_lengths(self):
        target = {"webSocketDebuggerUrl": "ws://127.0.0.1:9229/devtools/page/test"}
        with patch.object(engine, "_cdp_get_page_target", return_value=target):
            mock_sock = MagicMock()
            handshake_resp = b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n"

            msg_bytes = json.dumps({"id": 1, "result": {"result": {"value": "ok"}}}).encode("utf-8")
            # 126 length header response
            frame = bytearray([0x81, 126]) + len(msg_bytes).to_bytes(2, "big") + msg_bytes
            mock_sock.recv.side_effect = [handshake_resp, bytes(frame), b""]

            with patch("socket.create_connection", return_value=mock_sock):
                # Send large params so payload exceeds 126 bytes
                large_params = {"big_data": "x" * 200}
                res = engine._cdp_call("Test.extended", params=large_params)
                self.assertIsNotNone(res)
                self.assertEqual(res["result"]["value"], "ok")

    def test_resolve_spotify_sink_input_ids_denies_steamwebhelper_and_chromium(self):
        stdout = """
Sink Input #11
    application.process.id = "999"
    application.name = "steamwebhelper"
    media.name = "Spotify"
Sink Input #12
    application.process.id = "999"
    application.name = "Chromium"
    media.name = "Spotify Web Player"
Sink Input #13
    application.process.binary = "chromium-browser"
    media.name = "Spotify"
Sink Input #14
    node.name = "chromium.output"
    media.name = "librespot"
Sink Input #15
    application.process.id = "1234"
    application.name = "librespot"
"""
        ids = engine.resolve_spotify_sink_input_ids(stdout, pids={"999", "1234"})
        self.assertEqual(ids, ["15"])

    def test_sink_name_validation_rejects_flag_injection_and_shell_chars(self):
        for bad in ("", "   ", "--version", "-bad", "sink; rm", "sink name", "sink\nname", "$(id)"):
            self.assertFalse(engine._is_valid_sink_name(bad), f"Expected invalid: {bad!r}")
            self.assertFalse(engine._set_pactl_sink_input(bad), f"Expected rejected: {bad!r}")

        for good in ("@DEFAULT_SINK@", "alsa_output.pci-0000_04_00.6.acp5x", "bluez_output.AA_BB_CC.1"):
            self.assertTrue(engine._is_valid_sink_name(good), f"Expected valid: {good!r}")


class LifecycleNonBlockingTests(unittest.IsolatedAsyncioTestCase):
    async def test_lifecycle_nonblocking_kill(self):
        import asyncio
        import subprocess
        import threading

        from py_modules.domains.audio import lifecycle

        def _make_slow_proc(pid: int, wait_s: float = 0.2, timeout_first: bool = False):
            calls = {"wait": 0}
            gate = threading.Event()
            proc = MagicMock()
            proc.pid = pid
            proc.poll.return_value = None

            def slow_wait(timeout=None):
                calls["wait"] += 1
                gate.wait(timeout=wait_s)
                if timeout_first and calls["wait"] == 1:
                    raise subprocess.TimeoutExpired(cmd="fake", timeout=timeout or 0)
                return 0

            proc.wait.side_effect = slow_wait
            return proc

        fake_self = SimpleNamespace(
            _spotify_client_process=_make_slow_proc(101, 0.2),
            _kwin_process=_make_slow_proc(102, 0.2),
            _virtual_display=":99",
            _process=_make_slow_proc(103, 0.15, timeout_first=True),
            _clear_pid=Mock(),
        )
        sp_proc = fake_self._spotify_client_process
        kw_proc = fake_self._kwin_process
        ls_proc = fake_self._process

        ticks = 0
        done = asyncio.Event()

        async def ticker():
            nonlocal ticks
            while not done.is_set():
                ticks += 1
                await asyncio.sleep(0)

        with (
            patch.object(lifecycle, "_build_deck_command", return_value=(["true"], {})),
            patch("subprocess.run", return_value=SimpleNamespace(returncode=0)),
        ):
            ticker_task = asyncio.create_task(ticker())
            try:
                await lifecycle._kill_spotify_client(fake_self)
                await lifecycle._kill_librespot(fake_self)
            finally:
                done.set()
                await ticker_task

        self.assertGreater(ticks, 0, "Event loop was blocked during process teardown")
        self.assertIsNone(fake_self._spotify_client_process)
        self.assertIsNone(fake_self._kwin_process)
        self.assertIsNone(fake_self._virtual_display)
        self.assertIsNone(fake_self._process)
        sp_proc.terminate.assert_called_once()
        kw_proc.terminate.assert_called_once()
        ls_proc.terminate.assert_called_once()
        ls_proc.kill.assert_called_once()
        fake_self._clear_pid.assert_called_once()
