import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("apk_certs", Path(__file__).parents[1] / "scripts/check-apk-certs.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class CertTest(unittest.TestCase):
    def test_numbered_match(self):
        line = "Signer #1 certificate SHA-256 digest: " + "ab"*32
        self.assertEqual(len(mod.compare(line, line)), 1)
    def test_sdk_range_match(self):
        line = "Signer (minSdkVersion=24, maxSdkVersion=32) certificate SHA-256 digest: " + "cd"*32
        self.assertEqual(len(mod.compare(line, line)), 1)
    def test_build_tools_37_signer(self):
        line = "V3.0 Signer: certificate SHA-256 digest: " + "ef"*32
        output = "Verifies\nNumber of signers: 1\n" + line + "\nV3.0 Signer: public key SHA-256 digest: " + "ab"*32 + "\n"
        self.assertEqual(len(mod.compare(output, output)), 1)
        with self.assertRaises(ValueError):
            mod.compare(output, output.replace("ef"*32, "12"*32))
        with self.assertRaises(ValueError):
            mod.compare(output, output.replace("V3.0 Signer:", "V3.1 Signer:"))
    def test_mismatch_and_changed_scope(self):
        prefix = "Signer #1 certificate SHA-256 digest: "
        with self.assertRaises(ValueError):
            mod.compare(prefix + "ab"*32, prefix + "cd"*32)
        with self.assertRaises(ValueError):
            mod.compare(prefix + "ab"*32, "Signer (minSdkVersion=24, maxSdkVersion=32) certificate SHA-256 digest: " + "ab"*32)
    def test_missing_and_invalid(self):
        for line in ["Signer #1 public key SHA-256 digest: " + "ab"*32, "Signer #1 certificate SHA-256 digest: abc", ""]:
            with self.assertRaises(ValueError):
                mod.certificates(line)
