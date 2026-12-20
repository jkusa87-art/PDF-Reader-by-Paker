import importlib.util
import pathlib
import tempfile
import unittest
from unittest import mock

spec = importlib.util.spec_from_file_location("apk_version", pathlib.Path(__file__).parents[1] / "scripts" / "check-apk-version.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def apk(version, code, package=m.PACKAGE):
    return f"package: name='{package}' versionCode='{code}' versionName='{version}'"


class ApkVersionTest(unittest.TestCase):
    def test_strictly_increasing_version(self):
        self.assertEqual(m.compare("0.11.8", apk("0.11.7", 1107), apk("0.11.8", 1108)),
                         ("0.11.7", 1107, "0.11.8", 1108))

    def test_equal_or_lower_code_is_rejected(self):
        for candidate in (apk("0.11.8", 1107), apk("0.11.8", 1106)):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                m.compare("0.11.8", apk("0.11.7", 1107), candidate)

    def test_wrong_version_name_or_package_is_rejected(self):
        for candidate in (apk("0.11.7", 1108), apk("0.11.8", 1108, "invalid.package")):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                m.compare("0.11.8", apk("0.11.7", 1107), candidate)

    def test_newer_previous_release_is_rejected(self):
        with self.assertRaises(ValueError):
            m.compare("0.11.8", apk("0.11.9", 1109), apk("0.11.8", 1108))

    def test_version_code_mapping_and_limits(self):
        self.assertEqual(m.version_code("1.2.3"), 10203)
        for version in ("v0.11.8", "0.011.8", "0.11.100", "0.0.0"):
            with self.subTest(version=version), self.assertRaises(ValueError):
                m.version_code(version)

    def test_project_versions_must_match(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "PakerReader").mkdir()
            (root / "PakerReaderAndroid").mkdir()
            (root / "PakerReader/PakerReader.csproj").write_text("<Project><Version>0.11.8</Version></Project>")
            (root / "PakerReaderAndroid/PakerReaderAndroid.csproj").write_text(
                "<Project><ApplicationId>io.github.jkusa87art.pakerreader</ApplicationId>"
                "<ApplicationDisplayVersion>0.11.8</ApplicationDisplayVersion>"
                "<ApplicationVersion>1108</ApplicationVersion></Project>")
            self.assertEqual(m.project_version(root), "0.11.8")

    def test_cli_accepts_documented_apk_arguments(self):
        with mock.patch.object(m.subprocess, "check_output",
                               side_effect=[apk("0.11.7", 1107), apk("0.11.8", 1108)]) as check:
            m.main(["check-apk-version.py", "apk", "0.11.8", "aapt", "old.apk", "new.apk"])
        self.assertEqual(check.call_count, 2)

    def test_cli_rejects_missing_apk_argument(self):
        with self.assertRaises(SystemExit):
            m.main(["check-apk-version.py", "apk", "0.11.8", "aapt", "old.apk"])


if __name__ == "__main__":
    unittest.main()
