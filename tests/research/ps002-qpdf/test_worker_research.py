"""Synthetic fixture-only audit: no document paths supplied by user."""
import datetime
import hashlib
import io
import json
import os
from pathlib import Path
import re
import selectors
import signal
import struct
import subprocess
import sys
import tempfile
import time
import unittest

from audit import fixture, data, digest, with_object_streams
from pypdf import PdfReader, PdfWriter
from pypdf.constants import UserAccessPermissions as P
from pypdf.generic import (
    NameObject as N, TextStringObject as S, DictionaryObject as D,
    ArrayObject as A, NumberObject as I, ByteStringObject as B,
)
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import Encoding, pkcs7
from cryptography.x509.oid import NameOID

WORKER = Path(__file__).with_name("worker_research.py").resolve()
ALLOWED = P.ASSEMBLE_DOC | P.PRINT | P.FILL_FORM_FIELDS | P.EXTRACT_TEXT_AND_GRAPHICS
BLOCKED = P.PRINT | P.FILL_FORM_FIELDS
MARKERS = (b"synthetic-comment-secret", b"synthetic-value-secret",
           b"synthetic attachment secret", b"synthetic title secret",
           b"synthetic bookmark secret")

def frame(value):
    return struct.pack(">I", len(value)) + value

def request(src, pwd=b"synthetic-read", pages=None, angle=90):
    return frame(json.dumps({"pages": [0] if pages is None else pages,
                             "angle": angle}).encode()) + frame(pwd) + frame(src)

# Parent-side limits are independent of worker behavior. Never use an
# unbounded subprocess.communicate() for a potentially compromised helper.
MAX_REQUEST = 8 * 1024**2 + 1024 + 127 + 12
MAX_REPLY = 12 * 1024**2 + 1024 + 8
class WorkerFailure(Exception):
    pass

def bounded_exchange(command, payload, cwd, timeout=12, max_reply=MAX_REPLY):
    if len(payload) > MAX_REQUEST:
        raise WorkerFailure("request limit")
    deadline = time.monotonic() + timeout
    proc = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, cwd=cwd,
                            env={"PATH": os.defpath, "LANG": "C.UTF-8"},
                            close_fds=True, start_new_session=True)
    response = bytearray()
    sent = 0
    completed = False
    try:
        with selectors.DefaultSelector() as selector:
            for stream, event, channel in ((proc.stdin, selectors.EVENT_WRITE, "input"),
                                           (proc.stdout, selectors.EVENT_READ, "output"),
                                           (proc.stderr, selectors.EVENT_READ, "error")):
                os.set_blocking(stream.fileno(), False)
                selector.register(stream, event, channel)
            def finish(stream):
                selector.unregister(stream)
                stream.close()
            while selector.get_map():
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise WorkerFailure("deadline")
                events = selector.select(remaining)
                if not events:
                    raise WorkerFailure("deadline")
                for key, _ in events:
                    stream, channel = key.fileobj, key.data
                    fd = stream.fileno()
                    if channel == "input":
                        if sent == len(payload):
                            finish(stream)
                            continue
                        try:
                            sent += os.write(fd, payload[sent:sent+65536])
                        except BlockingIOError:
                            continue
                        except BrokenPipeError:
                            # A malformed header may be denied before all input
                            # is consumed; only a well-framed denial is accepted.
                            finish(stream)
                            continue
                        if sent == len(payload):
                            finish(stream)
                    else:
                        # Read at most one byte past the cap in order to detect
                        # hostile-child excess without allocating excess output.
                        cap = 1 if channel == "error" else max_reply - len(response) + 1
                        try:
                            chunk = os.read(fd, min(65536, cap))
                        except BlockingIOError:
                            continue
                        if not chunk:
                            finish(stream)
                            continue
                        if channel == "error":
                            raise WorkerFailure("unexpected diagnostic output")
                        if len(response) + len(chunk) > max_reply:
                            raise WorkerFailure("reply limit")
                        response.extend(chunk)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise WorkerFailure("deadline")
        try:
            rc = proc.wait(timeout=remaining)
        except subprocess.TimeoutExpired:
            raise WorkerFailure("deadline") from None
        if rc != 0:
            raise WorkerFailure("worker terminated")
        completed = True
        return bytes(response), sent == len(payload)
    finally:
        if not completed:
            # One task per new process group; terminate a stuck child and any
            # descendants that could otherwise keep the inherited pipes open.
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
        for stream in (proc.stdin, proc.stdout, proc.stderr):
            stream.close()

def invoke(payload, pwd=b"synthetic-read"):
    # Child receives only private stdin pipe. Neither password nor source or
    # destination path is passed in argv/environment. No inherited extra fds.
    with tempfile.TemporaryDirectory() as isolated:
        response, all_sent = bounded_exchange(
            [sys.executable, "-I", "-B", str(WORKER)], payload, isolated)
        assert not list(Path(isolated).iterdir()), "worker must not create files"
    assert not pwd or pwd not in response, "synthetic password leaked"
    buf = io.BytesIO(response)
    def read(max_len):
        prefix = buf.read(4)
        assert len(prefix) == 4
        size = struct.unpack(">I", prefix)[0]
        assert size <= max_len
        body = buf.read(size)
        assert len(body) == size
        return body
    status = json.loads(read(1024))["status"]
    output = read(12 * 1024**2)
    assert buf.read(1) == b""
    assert status in {"rotated", "protected", "permission_denied", "wrong_password",
                      "unsupported", "invalid_request", "unsafe_pdf",
                      "verification_failed", "isolation_unavailable"}
    assert bool(output) == (status == "rotated")
    assert status != "rotated" or all_sent
    return status, output

def altered_encrypted_fixture(src, dst, kind):
    reader = PdfReader(src, strict=True)
    assert reader.decrypt("synthetic-owner")
    writer = PdfWriter(clone_from=reader)
    root = writer._root_object
    if kind == "nested":
        # Signature field under otherwise unrelated parent and indirect value.
        field = D({N("/FT"): N("/Sig"), N("/T"): S("nested synthetic")})
        child = writer._add_object(field)
        parent = writer._add_object(D({N("/Kids"): A([child])}))
        root[N("/AcroForm")].get_object()[N("/Fields")].append(parent)
    elif kind == "orphan":
        writer._add_object(D({N("/Type"): N("/Sig")}))
    elif kind == "indirect-type":
        writer._add_object(D({N("/FT"): writer._add_object(N("/Sig"))}))
    elif kind == "xfa":
        root[N("/AcroForm")].get_object()[N("/XFA")] = S("synthetic xfa")
    elif kind == "certification":
        root[N("/Perms")] = writer._add_object(D({N("/DocMDP"): writer._add_object(D({N("/Type"): N("/Sig")}))}))
    elif kind == "bad-ref":
        from pypdf.generic import IndirectObject
        root[N("/MissingSynthetic")] = IndirectObject(999999, 0, writer)
    else:
        raise ValueError("fixture")
    writer.encrypt("synthetic-read", "synthetic-owner", algorithm="AES-256",
                   permissions_flag=ALLOWED)
    writer.write(dst)

def real_cms_signed_pdf(encrypted=False):
    """Create PDF with real signature field, detached CMS over actual ByteRange.

    PDF signature Contents must remain plaintext even in an encrypted document.
    For the encrypted synthetic writer, replace the preallocated encrypted hex
    string in-place (same byte length) with CMS+padding before verifying.
    """
    placeholder = b"\0" * 8192
    slot = 1111111111
    writer = PdfWriter()
    page = writer.add_blank_page(220, 310)
    sig = writer._add_object(D({
        N("/Type"): N("/Sig"),
        N("/Filter"): N("/Adobe.PPKLite"),
        N("/SubFilter"): N("/adbe.pkcs7.detached"),
        N("/ByteRange"): A([I(0), I(slot), I(slot), I(slot)]),
        N("/Contents"): B(placeholder),
    }))
    field = writer._add_object(D({
        N("/Type"): N("/Annot"), N("/Subtype"): N("/Widget"),
        N("/FT"): N("/Sig"), N("/T"): S("synthetic-signed"),
        N("/V"): sig, N("/Rect"): A([I(10), I(10), I(100), I(50)]),
        N("/P"): page.indirect_reference,
    }))
    page[N("/Annots")] = A([field])
    writer._root_object[N("/AcroForm")] = writer._add_object(D({
        N("/Fields"): A([field]), N("/SigFlags"): I(3)
    }))
    if encrypted:
        writer.encrypt("synthetic-read", "synthetic-owner", algorithm="AES-256",
                       permissions_flag=ALLOWED)
    out = io.BytesIO()
    writer.write(out)
    pdf = out.getvalue()
    original_pdf = pdf
    if encrypted:
        # AES IV + ciphertext expands the pypdf placeholder. Only signature
        # Contents is replaced; all other encrypted data remains untouched.
        matches = list(re.finditer(rb"/Contents (<[0-9a-fA-F]{16384,}>)", pdf))
        assert len(matches) == 1
        start, end = matches[0].span(1)
    else:
        contents = b"<" + b"00" * len(placeholder) + b">"
        assert pdf.count(contents) == 1
        start = pdf.index(contents)
        end = start + len(contents)
    slot_bytes = (end - start - 2) // 2
    raw_range = b"[ 0 1111111111 1111111111 1111111111 ]"
    assert pdf.count(raw_range) == 1
    patched_range = f"[ 0 {start:010d} {end:010d} {len(pdf)-end:010d} ]".encode()
    assert len(patched_range) == len(raw_range)
    pdf = pdf.replace(raw_range, patched_range)
    signed_bytes = pdf[:start] + pdf[end:]
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "PS002 synthetic certificate")])
    date = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(date - datetime.timedelta(days=1))
            .not_valid_after(date + datetime.timedelta(days=1)).sign(key, hashes.SHA256()))
    der = (pkcs7.PKCS7SignatureBuilder().set_data(signed_bytes)
           .add_signer(cert, key, hashes.SHA256())
           .sign(Encoding.DER, [pkcs7.PKCS7Options.DetachedSignature, pkcs7.PKCS7Options.Binary]))
    assert len(der) < slot_bytes
    pdf = pdf[:start] + b"<" + der.hex().encode() + b"00" * (slot_bytes-len(der)) + b">" + pdf[end:]
    assert len(pdf) == len(original_pdf)
    r = PdfReader(io.BytesIO(pdf), strict=True)
    if encrypted:
        assert r.is_encrypted and r.decrypt("synthetic-read")
        assert len(r.pages) == 1
        # Contents is intentionally exempt from encryption for valid signatures.
        # Independently inspect exact raw bytes for the signed range and CMS.
        assert bytes.fromhex(pdf[start+1:end-1].decode())[:len(der)] == der
        match = re.search(rb"/ByteRange \[ (\d+) (\d+) (\d+) (\d+) \]", pdf)
        assert match
        a, b, c, d = map(int, match.groups())
    else:
        value = r.get_fields()["synthetic-signed"]["/V"]
        assert bytes(value["/Contents"])[:len(der)] == der
        a, b, c, d = map(int, value["/ByteRange"])
    assert (a, b, c, d) == (0, start, end, len(pdf)-end)
    assert pdf[a:b] + pdf[c:c+d] == signed_bytes
    # Independent cryptographic verification (not a trust-chain statement).
    with tempfile.TemporaryDirectory() as d:
        folder = Path(d)
        (folder/"signature.der").write_bytes(der)
        (folder/"bytes").write_bytes(signed_bytes)
        proc = subprocess.run(["openssl", "cms", "-verify", "-binary", "-inform", "DER",
                               "-in", str(folder/"signature.der"), "-content", str(folder/"bytes"),
                               "-noverify"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.returncode == 0 and proc.stdout == signed_bytes
        # Independently prove mutation breaks signature.
        (folder/"bytes").write_bytes(bytes([signed_bytes[0] ^ 1]) + signed_bytes[1:])
        bad = subprocess.run(["openssl", "cms", "-verify", "-binary", "-inform", "DER",
                              "-in", str(folder/"signature.der"), "-content", str(folder/"bytes"),
                              "-noverify"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        assert bad.returncode != 0
    return pdf

class WorkerAudit(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.src = self.folder/"source.pdf"
        self.dst = self.folder/"out.pdf"

    def test_preservation_matrix(self):
        for alg in ("AES-128", "AES-256"):
            for streams in (False, True):
                for pwd in ("synthetic-read", "synthetic-owner"):
                    for angle, selected in ((90, [0]), (-90, [0, 2])):
                        with self.subTest(alg=alg, streams=streams, pwd_kind=pwd.split("-")[-1], angle=angle):
                            fixture(self.src, alg, ALLOWED)
                            src = self.src
                            if streams:
                                src = self.folder/"streams.pdf"
                                with_object_streams(self.src, src)
                            original = src.read_bytes()
                            sha = digest(src)
                            before = data(src, pwd)
                            status, output = invoke(request(original, pwd.encode(), selected, angle), pwd.encode())
                            self.assertEqual(status, "rotated")
                            self.dst.write_bytes(output)
                            after = data(self.dst, pwd)
                            self.assertEqual(before[:2], after[:2])
                            expected = [(r+angle)%360 if i in selected else r%360 for i,r in enumerate(before[2])]
                            self.assertEqual(after[2], expected)
                            self.assertEqual(before[3:], after[3:])
                            self.assertEqual(digest(src), sha)
                            for user in ("synthetic-read", "synthetic-owner"):
                                self.assertEqual(data(self.dst, user), after)
                            self.assertFalse(PdfReader(self.dst, strict=True).decrypt("wrong"))
                            for marker in MARKERS:
                                self.assertNotIn(marker, output)

    def test_denials(self):
        for alg in ("AES-128", "AES-256"):
            for permissions, signed, pwd, expected in (
                (BLOCKED, False, b"synthetic-read", "permission_denied"),
                (BLOCKED, False, b"synthetic-owner", "permission_denied"),
                (ALLOWED, True, b"synthetic-owner", "protected"),
                (ALLOWED, False, b"incorrect", "wrong_password"),
            ):
                with self.subTest(alg=alg, expected=expected):
                    fixture(self.src, alg, permissions, signed)
                    original = self.src.read_bytes()
                    self.assertEqual(invoke(request(original, pwd), pwd), (expected, b""))
                    self.assertEqual(self.src.read_bytes(), original)

    def test_hidden_signatures_and_xfa(self):
        fixture(self.src, "AES-256", ALLOWED)
        for kind in ("nested", "orphan", "indirect-type", "xfa", "certification"):
            with self.subTest(kind=kind):
                altered_encrypted_fixture(self.src, self.dst, kind)
                original = self.dst.read_bytes()
                self.assertEqual(invoke(request(original)), ("protected", b""))
                self.assertEqual(self.dst.read_bytes(), original)
        # Compressed signature field: no plaintext FT/Sig marker dependency.
        altered_encrypted_fixture(self.src, self.dst, "nested")
        compressed = self.folder/"streams.pdf"
        from audit import lib, ptr, init, silence, recover, read, initwrite, preserve, object_mode, write, error, warning, cleanup
        import ctypes as C
        q = ptr(init()); silence(q); recover(q, 0)
        try:
            self.assertEqual(read(q, bytes(self.dst), b"synthetic-owner"), 0)
            self.assertEqual(initwrite(q, bytes(compressed)), 0)
            preserve(q, 1)
            object_mode(q, 2)
            self.assertEqual(write(q), 0)
            self.assertFalse(error(q) or warning(q))
        finally:
            cleanup(C.byref(q))
        self.assertIn(b"/ObjStm", compressed.read_bytes())
        self.assertNotIn(b"/FT /Sig", compressed.read_bytes())
        self.assertEqual(invoke(request(compressed.read_bytes())), ("protected", b""))

    def test_real_cryptographic_signature(self):
        for encrypted in (False, True):
            with self.subTest(encrypted=encrypted):
                pdf = real_cms_signed_pdf(encrypted)
                password = b"synthetic-owner" if encrypted else b""
                self.assertEqual(invoke(request(pdf, password), password), ("protected", b""))
        print("Real detached CMS ByteRange (unencrypted and AES-256 R6): OpenSSL verified originals, rejected mutations; worker refused.")

    def test_bounded_parent_transport(self):
        for command, timeout, cap, error in (
            ("import os; os.write(1, b'x'*65536)", 3, 1024, "reply limit"),
            ("import os; os.write(2, b'x')", 3, 1024, "unexpected diagnostic"),
            ("import time; time.sleep(20)", 0.3, 1024, "deadline"),
            ("raise SystemExit(7)", 3, 1024, "worker terminated"),
        ):
            with self.subTest(case=error):
                before = time.monotonic()
                with self.assertRaisesRegex(WorkerFailure, error):
                    bounded_exchange([sys.executable, "-I", "-B", "-c", command],
                                     b"", self.folder, timeout=timeout, max_reply=cap)
                self.assertLess(time.monotonic() - before, timeout + 2)
        print("Parent transport: oversized reply, stderr, timeout, failed child: all terminated/refused.")

    def test_protocol_and_unsupported(self):
        fixture(self.src, "AES-128", ALLOWED)
        pdf = self.src.read_bytes()
        for payload in (
            request(pdf, pages=[]), request(pdf, pages=[0,0]),
            request(pdf, pages=[True]), request(pdf, angle=180),
            request(pdf, pwd=b"a"*128), request(pdf, pwd=b"x\0y"),
            request(pdf) + b"junk", request(pdf)[:-1],
            request(pdf, pwd=b"\xff"),
            struct.pack(">I", 1025),
            frame(b'{"pages":[0],"angle":90}') + frame(b"x") + struct.pack(">I", 8*1024**2+1),
            frame(b'{"pages":[0],"pages":[1],"angle":90}'),
            frame(json.dumps({"pages":[0],"angle":90,"path":"/tmp/a"}).encode()),
        ):
            self.assertEqual(invoke(payload), ("invalid_request", b""))
        self.assertEqual(invoke(request(pdf, pages=[100])), ("invalid_request", b""))
        self.assertEqual(invoke(request(b"%PDF-1.5\nnot a PDF")), ("unsafe_pdf", b""))
        broken = re.sub(rb"(?m)(^startxref\s*\n)\d+", rb"\g<1>0", pdf)
        self.assertNotEqual(broken, pdf)
        self.assertEqual(invoke(request(broken)), ("unsafe_pdf", b""))
        fixture(self.src, "RC4-128", ALLOWED)
        self.assertEqual(invoke(request(self.src.read_bytes())), ("unsupported", b""))
        # Explicit historical revision policy.
        self.assertEqual(invoke(request(pdf + b"startxref\n0\n%%EOF\n")), ("protected", b""))

if __name__ == "__main__":
    unittest.main(verbosity=2)
