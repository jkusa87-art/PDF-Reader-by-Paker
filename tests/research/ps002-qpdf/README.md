# PS-002: protected PDF rotation — experiment only

**This is not a production feature or tool for user documents.** The script
constructs temporary synthetic documents itself; it accepts no input paths.
It tests qpdf's encryption-preserving writer separately from the reader's
current pdf-lib code. The existing refusal for protected documents remains.

## Reproduction

Tested on Linux x86_64 with Python 3.12, pypdf 6.21.4 and system
`libqpdf.so.30` reporting qpdf 12.2.0. Use only a vetted system installation
of these dependencies in the isolated test environment; the test does not
download software. Execute `python audit.py` from this directory. Temporary
files are deleted automatically. The passwords and secret markers in the
script are intentionally synthetic.

Eight successful transformations cover AES-128 (R4), AES-256 (R6), plain
xref and object streams, and both password types. Verify exact encryption
dictionary and first document ID, correct passwords and failed wrong password,
page selection including inherited rotation, annotation, form value, attachment,
bookmark, metadata, stream bytes, absence of synthetic sensitive plaintext
markers in the result and untouched source SHA-256. Eight negative cases cover
disallowed assembly permission (even when owner password is supplied),
signature field fixture, and wrong password. They must create no output.
A signature field fixture is not a real cryptographically signed document.

## Implementation boundary

The research uses a strict reader plus independent pypdf checks and native qpdf
C API with recovery disabled and preserve_encryption enabled. It is not a
general PDF preflight, sandbox, UI integration, or claim that arbitrary files
remain intact. It intentionally refuses signed/unsupported documents and
restricted assembly permissions. Rotating signed material can invalidate the
signature; no attempt should be made to preserve apparent validity by ignoring
existing signatures.

Before production:
- choose and audit a supported pinned qpdf source release and its dependencies,
  notices, license and deterministic build; package for supported Windows/Linux
  and Android ABIs, fail closed without a usable backend;
- use a bounded, isolated worker (no network, no uncontrolled filesystem paths,
  no password arguments, logging, crash upload or remote service); pass input
  and output buffers through authenticated native IPC; enforce time and memory
  bounds and cancellation;
- exhaustive preflight on an authenticated document: supported encryption,
  assembly permission, all signatures (including indirect/nested/unreferenced
  and certification signatures), XFA and malformed structures, with no recovery;
- write a new copy only; independently reopen it before offering Save As;
  validate encryption algorithm/permissions/key identity, metadata/attachments/
  forms/annotation and page tree, check source unchanged and reject failures;
- run unit/fixture fuzz/regression tests, actual native Windows/Linux and Android
  tests; verify release package signature/upgrade and catalog; no substitute
  fallback if safety cannot be proven. Browser-only mode retains safe refusal.

## Stage 2: one-shot process and real signed fixtures (research only)

On Linux x86_64, Python 3.12.16, pypdf 6.21.4, cryptography 50.0.0,
system libqpdf 12.2.0 (C ABI checked at startup), and OpenSSL 3.5.10:

    python test_worker_research.py

The parent generates every fixture (no user-supplied input paths), creates a
private child stdin/stdout pipe with sanitized environment and closed extra
file descriptors, and enforces a 12-second wall-clock deadline. The child
uses memory-only qpdf read/write and a fixed binary framing with length
bounds. Requests contain only authenticated document bytes, its password
and a small allowlisted rotation request (page indices, +90 or -90).
There are no file paths, passwords on the command line or in the environment,
or parser error messages in the reply. The worker refuses the entire request
if any gate fails and returns no output PDF. The parent tests that its
temporary working directory stays empty and that diagnostic streams contain
no output. The original source is never opened by the child.

This limited Linux worker also sets an 8 MiB input cap, 12 MiB output cap,
127-byte UTF-8 password cap, 1,000-page cap, 10,000-xref-object cap, traversal
budget, 768 MiB address-space cap, 8-second CPU limit, zero core dump size and
zero regular-file write size limit. These limits and a one-shot pipe are
**not** a complete security boundary. There is no OS-enforced network or
filesystem sandbox, no verified dependency packaging, no secure memory wiping
in CPython/ctypes, no bounded hostile-child transport, and no tested mobile or
Windows isolation. This is intentionally not an application backend.

Strict preflight accepts only standard AES-128 R4 or AES-256 R6 with expected
crypt filters and encrypted metadata. The independent pypdf and qpdf checks
both require assembly permission; even a valid owner password does not
override denied document assembly. Strict parsing rejects malformed input
and warnings; qpdf recovery is disabled. Preflight conservatively rejects
multiple revisions, signature/certification indicators, XFA, and signature
fields (including unsigned ones). It traverses all enumerated xref objects,
including compressed and unreferenced dictionaries and recursive values.
A critical distinction identified by the tests: the R6 encryption
dictionary's own /Perms value is encrypted permission-validation material,
not a certification signature; only that exact dictionary is exempted from
the /Perms signature check. An independent postflight checks encryption
dictionary, first ID and selected-page rotation. This is not a comprehensive
semantic equivalence proof; the fixture harness checks additional document
content independently.

The five test groups passed locally:
- 16 subprocess transformations across both AES algorithms, both password
  types, plain xref and object streams, clockwise one-page/counterclockwise
  multi-page selection. Verify both passwords, wrong-password refusal,
  exact encryption dictionary/permissions/first ID, page selection, content
  streams, annotation, form value, attachment, bookmark, metadata, source
  SHA-256 and absence of synthetic sensitive plaintext markers in the output.
- Eight standalone denials for wrong password, forbidden assembly with user
  and owner password, and signature field for both AES algorithms.
- Six protected structures: nested signature, unreferenced signature,
  indirect signature type, XFA, certification permissions and a compressed
  signature-field fixture.
- Two actual detached RSA/CMS ByteRange PDF signatures using ephemeral
  synthetic certificates, one unencrypted and one AES-256 R6 encrypted:
  independent OpenSSL CMS verification of the bytes actually covered by each
  ByteRange, and negative control in which a one-byte mutation is rejected.
  The worker refuses to rotate both originals with no output. This proves
  cryptographic integrity of synthetic signatures, not certificate trust
  or signature-validation completeness.
- Protocol/limit/type/malformed-xref denials, including duplicate metadata
  keys, trailing/truncated data, invalid UTF-8/NUL password, out-of-range /
  duplicate indices, disallowed angle, input size caps, unexpected path
  parameters, legacy RC4 and multi-revision history.

The existing 8 success / 8 denial tests from Stage 1 also pass. No browser,
production renderer, native package, installed app or release was changed.

## Remaining production gates

The next stage must be a reviewed pinned native helper, not distribution of
the Python prototype. Prefer a single minimal operation API with a one-shot
private inherited pipe and separate read-only result validation (desktop);
a non-exported isolated Android service with bounded file descriptor IPC
and caller identity verification; explicit no-network policy; OS-enforced
filesystem restrictions, memory/time/process-tree bounds and cancellation.
Secure native buffers and their lifecycle must be independently reviewed;
do not log/display the password via exception text or preserve it in crash
dumps. On helper failure the host must discard the result and continue
refusing durable edits on protected material. Do not silently fall back to
rebuilding or decrypting a protected PDF. The product needs a safe Save As
with explicit consent and no overwrite of source.

Opaque or unsupported PDF structures and uncertain historical signatures
must remain blocked. More independent malformed-file, revision, signature,
encryption and semantic-equivalence regression/fuzz tests are mandatory,
including a stronger structural comparison across the whole saved document.
Pin and review the exact native upstream/source and dependency digests,
licenses, CVEs, reproducible architecture builds and verified package
provenance. Tested Windows/Linux and every Android ABI with actual client IPC,
process death/cancellation, tamper cases and strict packaging remain open.
This PR must stay draft; the published app's encrypted/signed-document refusal
is unchanged.
