import importlib.util
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("collector", pathlib.Path(__file__).parents[1] / "scripts" / "collect-release.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ReleaseTest(unittest.TestCase):
    def make(self, root, app):
        paths = m.expected(app, "v1.2.3") | {"release-body.md"}
        for n in paths:
            (root / n).write_bytes(b"fixture")
        return paths

    def test_complete_both_platform_sets(self):
        for app in ("editor", "reader"):
            with tempfile.TemporaryDirectory() as d:
                p = pathlib.Path(d); inbox = p / "in"; inbox.mkdir()
                self.make(inbox, app)
                m.collect(inbox, p / "out", p / "notes", app, "v1.2.3")
                self.assertEqual({x.name for x in (p / "out").iterdir()}, m.expected(app, "v1.2.3") | {"SHA256SUMS.txt"})
                self.assertEqual(len((p / "out" / "SHA256SUMS.txt").read_text().splitlines()), len(m.expected(app, "v1.2.3")))

    def test_missing_apk_blocks_publication(self):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d); inbox = p / "in"; inbox.mkdir()
            self.make(inbox, "editor")
            (inbox / "PDFEditor-Android.apk").unlink()
            with self.assertRaisesRegex(ValueError, "Missing"):
                m.collect(inbox, p / "out", p / "notes", "editor", "v1.2.3")
            self.assertFalse((p / "out").exists())

    def test_duplicate_and_empty_block_publication(self):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d); inbox = p / "in"; inbox.mkdir()
            self.make(inbox, "reader")
            (inbox / "nested").mkdir(); (inbox / "nested" / "PDFReader-Android.apk").write_bytes(b"dup")
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                m.collect(inbox, p / "out", p / "notes", "reader", "v1.2.3")
            (inbox / "nested" / "PDFReader-Android.apk").unlink()
            (inbox / "PDFReader-Windows.exe").write_bytes(b"")
            with self.assertRaisesRegex(ValueError, "Empty"):
                m.collect(inbox, p / "out", p / "notes", "reader", "v1.2.3")

    def test_bad_tag_rejected(self):
        with self.assertRaises(ValueError):
            m.expected("editor", "v1.2.3-invalid")
