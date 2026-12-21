"""Research-only one-shot worker, NOT wired into application or safe for user PDFs.

Protocol: 4-byte big-endian metadata size, JSON metadata, 4-byte password size,
password UTF-8 bytes, 4-byte PDF size, PDF bytes, EOF. No paths or password argv.
Reply: 4-byte metadata size, fixed status JSON, 4-byte result size, PDF or empty.
All parser failures are opaque; stdout is reserved for the reply.
"""
import codecs
import ctypes as C
import errno
import hashlib
import io
import json
import logging
import mmap
import os
import platform
import re
import socket
import stat
import struct
import sys
import warnings

# Linux x86_64 research process. Parent has a separate wall-clock deadline.
# Resource limits complement the mandatory seccomp syscall allowlist.
def limits():
    import resource
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_AS, (768 * 1024**2, 768 * 1024**2))
    resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
    resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))

MAX_PDF = 8 * 1024**2
MAX_OUTPUT = 12 * 1024**2
MAX_PASSWORD = 127
MAX_META = 1024
MAX_OBJECTS = 10000
MAX_VALUES = 200000
MAX_PAGES = 1000
STATUS = frozenset({"rotated", "protected", "permission_denied",
                    "wrong_password", "unsupported", "invalid_request",
                    "unsafe_pdf", "verification_failed", "isolation_unavailable"})

class Refuse(Exception):
    def __init__(self, status):
        assert status in STATUS and status != "rotated"
        self.status = status

def require(condition, status="unsafe_pdf"):
    if not condition:
        raise Refuse(status)


# Only syscalls needed for already-loaded, single-threaded, in-memory PDF
# processing and the three inherited pipes. No open, socket, network, exec,
# clone, ptrace, ioctl, io_uring, pidfd, process_vm, shared memory or signals
# to other processes. Default-deny rather than a list of known bad syscalls.
# Do not widen this list to fix parser behavior; first diagnose/test platform.
LINUX_SYSCALLS = (
    "read", "write", "readv", "writev", "close", "lseek", "fstat",
    "munmap", "mremap", "madvise", "brk",
    "getrandom", "clock_gettime", "futex", "getpid", "gettid",
    "rt_sigaction", "rt_sigprocmask", "rt_sigreturn",
    "sigaltstack", "sched_yield", "getrusage", "exit", "exit_group",
)

def install_isolation():
    """Install an actual kernel seccomp filter BEFORE consuming any request.

    Research-only Linux x86_64 backend. No fallback on unavailable seccomp,
    unsupported architecture, unexpected descriptors or extra threads.
    Dynamic dependencies must be fully imported/loaded before filtering.
    """
    require(sys.platform == "linux" and platform.machine() == "x86_64",
            "isolation_unavailable")
    for fd in (0, 1, 2):
        require(stat.S_ISFIFO(os.fstat(fd).st_mode), "isolation_unavailable")
    for name in os.listdir("/proc/self/fd"):
        fd = int(name)
        if fd <= 2:
            continue
        try:
            os.fstat(fd)
        except OSError as exc:
            require(exc.errno == errno.EBADF, "isolation_unavailable")
        else:
            raise Refuse("isolation_unavailable")
    require(len(os.listdir("/proc/self/task")) == 1, "isolation_unavailable")
    libc = C.CDLL(None, use_errno=True)
    require(libc.prctl(38, 1, 0, 0, 0) == 0, "isolation_unavailable")  # NO_NEW_PRIVS
    seccomp = C.CDLL("libseccomp.so.2")
    seccomp.seccomp_init.argtypes = [C.c_uint32]
    seccomp.seccomp_init.restype = C.c_void_p
    seccomp.seccomp_syscall_resolve_name.argtypes = [C.c_char_p]
    seccomp.seccomp_syscall_resolve_name.restype = C.c_int
    seccomp.seccomp_rule_add.argtypes = [C.c_void_p, C.c_uint32, C.c_int, C.c_uint]
    seccomp.seccomp_rule_add.restype = C.c_int
    class ArgCompare(C.Structure):
        _fields_ = [("arg", C.c_uint), ("op", C.c_uint),
                    ("datum_a", C.c_uint64), ("datum_b", C.c_uint64)]
    seccomp.seccomp_rule_add_array.argtypes = [C.c_void_p, C.c_uint32, C.c_int,
                                              C.c_uint, C.POINTER(ArgCompare)]
    seccomp.seccomp_rule_add_array.restype = C.c_int
    seccomp.seccomp_attr_set.argtypes = [C.c_void_p, C.c_uint, C.c_uint32]
    seccomp.seccomp_attr_set.restype = C.c_int
    seccomp.seccomp_load.argtypes = [C.c_void_p]
    seccomp.seccomp_load.restype = C.c_int
    seccomp.seccomp_release.argtypes = [C.c_void_p]
    seccomp.seccomp_release.restype = None
    ctx = seccomp.seccomp_init(0x00050000 | errno.EPERM)  # SCMP_ACT_ERRNO
    require(bool(ctx), "isolation_unavailable")
    try:
        # Thread-synchronise even though the preflight requires one thread.
        require(seccomp.seccomp_attr_set(ctx, 4, 1) == 0, "isolation_unavailable")
        for syscall in LINUX_SYSCALLS:
            number = seccomp.seccomp_syscall_resolve_name(syscall.encode("ascii"))
            require(number >= 0, "isolation_unavailable")
            # SCMP_ACT_ALLOW
            require(seccomp.seccomp_rule_add(ctx, 0x7fff0000, number, 0) == 0,
                    "isolation_unavailable")
        # No new executable mappings after trusted dependency preload.
        # Linux mmap/mprotect argument 2 is protection flags (zero exec bit).
        no_execute = ArgCompare(2, 7, mmap.PROT_EXEC, 0)  # SCMP_CMP_MASKED_EQ
        for syscall in ("mmap", "mprotect"):
            number = seccomp.seccomp_syscall_resolve_name(syscall.encode("ascii"))
            require(number >= 0 and
                    seccomp.seccomp_rule_add_array(ctx, 0x7fff0000, number, 1,
                                                   C.byref(no_execute)) == 0,
                    "isolation_unavailable")
        require(seccomp.seccomp_load(ctx) == 0, "isolation_unavailable")
    finally:
        seccomp.seccomp_release(ctx)

    # Real canaries: if any access succeeds or produces an unexpected denial,
    # DO NOT accept input. They use no document/secret, do not read files,
    # and do not send packets. The relative file only exists in a disposable
    # empty cwd if the kernel filter has failed (parent rejects it).
    def blocked(action):
        try:
            result = action()
        except OSError as exc:
            require(exc.errno == errno.EPERM, "isolation_unavailable")
        else:
            if isinstance(result, int):
                os.close(result)
            elif result is not None:
                result.close()
            raise Refuse("isolation_unavailable")
    blocked(lambda: os.open("/etc/passwd", os.O_RDONLY))
    blocked(lambda: os.open("must-not-exist", os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    blocked(lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM))
    blocked(lambda: socket.socket(socket.AF_INET6, socket.SOCK_DGRAM))
    blocked(lambda: socket.socket(socket.AF_UNIX, socket.SOCK_STREAM))
    blocked(lambda: os.execve("/ps002-not-a-real-program", ["probe"], {}))
    blocked(lambda: mmap.mmap(-1, 4096, flags=mmap.MAP_PRIVATE | mmap.MAP_ANONYMOUS,
                              prot=mmap.PROT_READ | mmap.PROT_EXEC))

def warm_dependencies():
    # Trusted imports only, before receiving any untrusted bytes. Warm AES,
    # hashes and C library (the native solver reuses this handle). No input
    # from user is parsed and no paths from the request are used.
    import pypdf
    import pypdf._crypt_providers as provider
    import cryptography
    require(pypdf.__version__ == "6.21.4" and cryptography.__version__ == "50.0.0",
            "unsupported")
    require(provider.crypt_provider == ("cryptography", "50.0.0"), "unsupported")
    # pypdf can detect UTF-16 in PDF strings (including random encrypted
    # bytes). Warm the standard string codecs before blocking opens: no
    # lazy import of a codec after the kernel filter has been applied.
    for encoding in ("utf-8", "utf-8-sig", "utf-16", "utf-16le", "utf-16be",
                     "utf-32", "utf-32le", "utf-32be", "ascii", "latin-1", "cp1252"):
        codecs.lookup(encoding)
    for size in (16, 32):
        cipher = provider.CryptAES(b"\0" * size)
        require(cipher.decrypt(cipher.encrypt(b"synthetic warmup")) == b"synthetic warmup")
    hashlib.sha256(b"warmup").digest()
    hashlib.sha384(b"warmup").digest()
    hashlib.sha512(b"warmup").digest()
    # Load trusted native library before the filter and check its version.
    # No externally supplied input is processed here.
    global QPDF_LIBRARY
    QPDF_LIBRARY = C.CDLL("libqpdf.so.30")
    version = QPDF_LIBRARY.qpdf_get_qpdf_version
    version.restype = C.c_char_p
    require(version() == b"12.2.0", "unsupported")
    # R4 AES content encryption still uses the historical MD5/RC4 *password*
    # authentication algorithm. qpdf's OpenSSL backend lazily loads its
    # private legacy provider in RC4Loader; a sandboxed first read cannot do
    # so. Exercise actual trusted R4 and R6 synthetic memory-only documents
    # before confinement, never permit file opens for a user request, and
    # never accept RC4 document encryption. This also warms the qpdf writer.
    from pypdf import PdfWriter
    from pypdf.constants import UserAccessPermissions as P
    for algorithm in ("AES-128", "AES-256"):
        with io.BytesIO() as trusted:
            writer = PdfWriter()
            writer.add_blank_page(220, 310)
            writer.encrypt("synthetic-warm-read", "synthetic-warm-owner",
                           algorithm=algorithm, permissions_flag=P.ASSEMBLE_DOC | P.PRINT)
            writer.write(trusted)
            original = trusted.getvalue()
        before = inspect_pdf(original, "synthetic-warm-owner", [0], 90)
        result = native_rotate(original, b"synthetic-warm-owner", [0], 90)
        after = inspect_pdf(result, "synthetic-warm-read", [0], 90)
        require(before[:2] == after[:2] and before[2] == [0] and after[2] == [90],
                "isolation_unavailable")

def unpack(stream, max_size):
    length = stream.read(4)
    require(len(length) == 4, "invalid_request")
    n = struct.unpack(">I", length)[0]
    require(n <= max_size, "invalid_request")
    value = stream.read(n)
    require(len(value) == n, "invalid_request")
    return value

def pack(data):
    return struct.pack(">I", len(data)) + data

def reply(status, output=b""):
    sys.stdout.buffer.write(pack(json.dumps({"status": status}).encode("ascii")) + pack(output))
    sys.stdout.buffer.flush()

# All imports of native/parsing dependencies occur after the resource bounds.
def inspect_pdf(buf, password, selected, angle):
    from pypdf import PdfReader
    from pypdf.generic import DictionaryObject, ArrayObject, IndirectObject, NullObject
    from pypdf.errors import WrongPasswordError

    # Early conservative rejection for signatures and histories even if current
    # revision removes the reference. Not intended as an exhaustive PDF parser.
    revisions = len(re.findall(rb"(?m)^startxref\s*$", buf))
    require(revisions > 0)
    if revisions != 1:
        raise Refuse("protected")
    if re.search(rb"/(?:ByteRange|DocMDP|DocTimeStamp|XFA)\b", buf):
        raise Refuse("protected")

    r = PdfReader(io.BytesIO(buf), strict=True)
    require(r.is_encrypted, "unsupported")
    try:
        require(bool(r.decrypt(password)), "wrong_password")
    except WrongPasswordError:
        raise Refuse("wrong_password") from None

    # Research policy: restrict to standard AES R4 or R6; refuse unencrypted
    # metadata, alternate crypt filters, or legacy RC4. No owner override of P.
    e = r.trailer["/Encrypt"]
    require(e.get("/Filter") == "/Standard", "unsupported")
    rv = (int(e["/R"]), int(e["/V"]), int(e["/Length"]))
    require(rv in {(4, 4, 128), (6, 5, 256)}, "unsupported")
    if "/EncryptMetadata" in e:
        require(getattr(e["/EncryptMetadata"], "value", None) is True, "unsupported")
    require(e.get("/StmF") == "/StdCF" and e.get("/StrF") == "/StdCF"
            and e.get("/EFF", "/StdCF") == "/StdCF", "unsupported")
    cf = e["/CF"]
    require(set(cf.keys()) == {"/StdCF"}, "unsupported")
    standard = cf["/StdCF"]
    require(standard.get("/CFM") == ("/AESV2" if rv[0] == 4 else "/AESV3"),
            "unsupported")
    require(int(e["/P"]) & (1 << 10), "permission_denied")

    # Traverse all xref objects, including orphaned and compressed objects, and
    # recursively follow reachable dictionaries/arrays. Refuse signature fields
    # (including empty ones), signature values, XFA, usage/certification perms,
    # even if not reached from AcroForm. Unknown/missing objects fail closed.
    refs = {(int(obj), int(gen)) for gen, section in r.xref.items()
            for obj in section if obj != 0}
    refs.update((int(obj), 0) for obj in r.xref_objStm)
    require(len(refs) <= MAX_OBJECTS)
    seen_refs = set()
    seen_values = set()
    count = 0

    def walk(value, depth=0):
        nonlocal count
        count += 1
        require(count <= MAX_VALUES and depth <= 128)
        if isinstance(value, IndirectObject):
            ident = (value.idnum, value.generation)
            require(ident in refs)
            if ident in seen_refs:
                return
            seen_refs.add(ident)
            resolved = value.get_object()
            require(not isinstance(resolved, NullObject))
            walk(resolved, depth + 1)
            return
        if isinstance(value, (DictionaryObject, ArrayObject)):
            # pypdf caches indirect values; direct container cycles are not
            # expected. Refuse excessive recursion instead of guessing.
            identity = id(value)
            if identity in seen_values:
                return
            seen_values.add(identity)
        if isinstance(value, DictionaryObject):
            if set(value.keys()) & {"/ByteRange", "/XFA", "/DocMDP",
                                      "/UR", "/UR3", "/SigFlags"}:
                raise Refuse("protected")
            # /Perms inside the actual R6 encryption dictionary is not a
            # certification signature: it is an encrypted permissions block.
            # Do not exempt any other dictionary from the signature gate.
            if "/Perms" in value and value is not e:
                raise Refuse("protected")
            if any(k in value and value[k] in ("/Sig", "/DocTimeStamp", "/DocMDP", "/FieldMDP")
                   for k in ("/Type", "/FT", "/TransformMethod")):
                raise Refuse("protected")
            if "/SubFilter" in value and value["/SubFilter"] in (
                    "/adbe.x509.rsa_sha1", "/adbe.pkcs7.detached", "/adbe.pkcs7.sha1",
                    "/ETSI.CAdES.detached", "/ETSI.RFC3161"):
                raise Refuse("protected")
            for child in value.values():
                walk(child, depth + 1)
        elif isinstance(value, ArrayObject):
            for child in value:
                walk(child, depth + 1)

    walk(r.trailer)
    for obj, gen in sorted(refs):
        if (obj, gen) not in seen_refs:
            walk(IndirectObject(obj, gen, r))
    require(len(r.pages) in range(1, MAX_PAGES + 1))
    require(all(i < len(r.pages) for i in selected), "invalid_request")
    rotations = [int(p.rotation) for p in r.pages]
    require(all(rot % 90 == 0 for rot in rotations))

    # Key identity, permission, and first ID checked byte-for-byte, independent
    # of qpdf. This is not a comprehensive semantic equivalence proof.
    def raw(value):
        if isinstance(value, DictionaryObject):
            return {str(k): raw(v) for k, v in value.items()}
        if isinstance(value, ArrayObject):
            return [raw(x) for x in value]
        if isinstance(value, IndirectObject):
            return raw(value.get_object())
        if hasattr(value, "original_bytes"):
            return value.original_bytes
        if isinstance(value, bytes):
            return value
        return str(value)

    return raw(e), raw(r.trailer["/ID"][0]), rotations

def native_rotate(buf, password, selected, angle):
    # The exact audited C ABI/version; production would require signed pinned
    # packaging and native platform-specific implementations.
    lib = QPDF_LIBRARY
    ptr, oh, b = C.c_void_p, C.c_uint, C.c_char_p
    def bind(name, result, *args):
        f = getattr(lib, "qpdf_" + name)
        f.restype, f.argtypes = result, args
        return f
    version = bind("get_qpdf_version", b)
    require(version() == b"12.2.0", "unsupported")
    init = bind("init", ptr)
    cleanup = bind("cleanup", None, C.POINTER(ptr))
    read = bind("read_memory", C.c_int, ptr, b, b, C.c_size_t, b)
    error = bind("has_error", C.c_int, ptr)
    warning = bind("more_warnings", C.c_int, ptr)
    recover = bind("set_attempt_recovery", None, ptr, C.c_int)
    silence = bind("silence_errors", None, ptr)
    checked = bind("check_pdf", C.c_int, ptr)
    encrypted = bind("is_encrypted", C.c_int, ptr)
    assembly = bind("allow_modify_assembly", C.c_int, ptr)
    page_count = bind("get_num_pages", C.c_int, ptr)
    page = bind("get_page_n", oh, ptr, C.c_size_t)
    has = bind("oh_has_key", C.c_int, ptr, oh, b)
    key = bind("oh_get_key", oh, ptr, oh, b)
    isint = bind("oh_is_integer", C.c_int, ptr, oh)
    intval = bind("oh_get_int_value", C.c_longlong, ptr, oh)
    newint = bind("oh_new_integer", oh, ptr, C.c_longlong)
    replace = bind("oh_replace_key", None, ptr, oh, b, oh)
    initwrite = bind("init_write_memory", C.c_int, ptr)
    preserve = bind("set_preserve_encryption", None, ptr, C.c_int)
    write = bind("write", C.c_int, ptr)
    length = bind("get_buffer_length", C.c_size_t, ptr)
    buffer = bind("get_buffer", ptr, ptr)

    q = ptr(init())
    require(bool(q))
    try:
        silence(q)
        recover(q, 0)
        def good():
            require(not error(q) and not warning(q))
        require(read(q, b"isolated PDF", buf, len(buf), password) == 0)
        good()
        require(checked(q) == 0)
        good()
        require(encrypted(q) and assembly(q), "permission_denied")
        require(0 < page_count(q) <= MAX_PAGES)
        good()
        for i in selected:
            p = page(q, i)
            ancestor = p
            rotation = 0
            for _ in range(64):
                if has(q, ancestor, b"/Rotate"):
                    v = key(q, ancestor, b"/Rotate")
                    require(isint(q, v))
                    rotation = intval(q, v)
                    break
                if not has(q, ancestor, b"/Parent"):
                    break
                ancestor = key(q, ancestor, b"/Parent")
            else:
                raise Refuse("unsafe_pdf")
            require(rotation % 90 == 0)
            good()
            replace(q, p, b"/Rotate", newint(q, (rotation + angle) % 360))
            good()
        require(initwrite(q) == 0)
        good()
        preserve(q, 1)
        good()
        require(write(q) == 0)
        good()
        n = length(q)
        require(0 < n <= MAX_OUTPUT)
        address = buffer(q)
        require(bool(address))
        return C.string_at(address, n)
    finally:
        cleanup(C.byref(q))

def process(stream):
    # Production needs an independently reviewed worker/host protocol, IPC ACL,
    # cancellation, sandbox/AppContainer/etc, and no secret-bearing logs/dumps.
    # This experiment has a private inherited pipe, no sockets or path params.
    def unique_keys(pairs):
        result = dict(pairs)
        require(len(result) == len(pairs), "invalid_request")
        return result
    try:
        meta = json.loads(unpack(stream, MAX_META), object_pairs_hook=unique_keys)
    except (ValueError, UnicodeError):
        raise Refuse("invalid_request") from None
    require(isinstance(meta, dict) and set(meta) == {"pages", "angle"}, "invalid_request")
    selected, angle = meta["pages"], meta["angle"]
    require(type(angle) is int and angle in (-90, 90), "invalid_request")
    require(isinstance(selected, list) and 0 < len(selected) <= MAX_PAGES
            and all(type(i) is int and 0 <= i < MAX_PAGES for i in selected)
            and len(set(selected)) == len(selected), "invalid_request")
    pwd = unpack(stream, MAX_PASSWORD)
    require(b"\0" not in pwd, "invalid_request")
    try:
        password = pwd.decode("utf-8")
    except UnicodeError:
        raise Refuse("invalid_request") from None
    buf = unpack(stream, MAX_PDF)
    require(stream.read(1) == b"", "invalid_request")
    require(buf.startswith(b"%PDF-"), "unsafe_pdf")
    source_hash = hashlib.sha256(buf).digest()
    before = inspect_pdf(buf, password, selected, angle)
    output = native_rotate(buf, pwd, selected, angle)
    after = inspect_pdf(output, password, selected, angle)
    expected = [(r + angle) % 360 if i in selected else r % 360
                for i, r in enumerate(before[2])]
    require(before[:2] == after[:2] and
            expected == [r % 360 for r in after[2]] and
            source_hash == hashlib.sha256(buf).digest(), "verification_failed")
    return output

def main():
    limits()
    class FailOnParserWarning(logging.Handler):
        def emit(self, record):
            # Reject without emitting parser-supplied (potentially sensitive) text.
            raise Refuse("unsafe_pdf")
    root_logger = logging.getLogger()
    root_logger.handlers[:] = [FailOnParserWarning(level=logging.WARNING)]
    root_logger.setLevel(logging.WARNING)
    warnings.simplefilter("error")
    # Silence native/parser diagnostic streams even before untrusted parsing.
    # stdout is used exclusively for framed reply; no crash/diagnostic upload.
    try:
        warm_dependencies()
        install_isolation()
        reply("rotated", process(sys.stdin.buffer))
    except Refuse as exc:
        reply(exc.status)
    except Exception:
        reply("unsafe_pdf")
    # Password memory copies in CPython/ctypes cannot be reliably zeroed.
    # The one-shot process exits immediately; production native storage must be
    # audited separately.
    os._exit(0)

if __name__ == "__main__":
    main()
