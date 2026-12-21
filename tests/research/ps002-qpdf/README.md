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
