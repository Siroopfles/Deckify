import unittest
from unittest.mock import patch

from py_modules.rpc.ecosystem_mixin import EcosystemRpcMixin


class _Host(EcosystemRpcMixin):
    pass


class EcosystemManagerSingletonTests(unittest.TestCase):
    def test_managers_preserved_across_calls(self):
        host = _Host()
        with (
            patch("py_modules.rpc.ecosystem_mixin.soundtrack.SoundtrackManager") as st,
            patch("py_modules.rpc.ecosystem_mixin.BluetoothProfileManager") as bt,
            patch("py_modules.rpc.ecosystem_mixin.CutsceneDetector") as cd,
        ):
            first = host._get_soundtrack_manager()
            bt_inst = host._bt_profile_manager
            cd_inst = host._cutscene_detector
            second = host._get_soundtrack_manager()
            self.assertIs(first, second)
            self.assertIs(host._bt_profile_manager, bt_inst)
            self.assertIs(host._cutscene_detector, cd_inst)
            self.assertEqual(st.call_count, 1)
            self.assertEqual(bt.call_count, 1)
            self.assertEqual(cd.call_count, 1)


if __name__ == "__main__":
    unittest.main()
