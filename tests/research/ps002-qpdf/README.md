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
bounds. Requests contain document bytes, a candidate password,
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
**not** a complete security boundary. At this stage there was no OS-enforced network or filesystem sandbox or
bounded hostile-child transport (stage 3 below adds a Linux implementation).
There remains no verified production dependency packaging, secure memory
wiping in CPython/ctypes, or tested mobile or Windows isolation. This is intentionally not an application backend.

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

## Stage 3: kernel confinement, bounded parent and independent research CI

This stage strengthens the **research** Linux worker; not a production feature.
Local Linux x86_64 tests use real kernel seccomp (libseccomp 2.6.0).
Landlock returned ENOSYS and bubblewrap failed in the local environment:
neither is claimed or silently used as a fallback.

Before the child reads a single request byte, it checks that stdin/stdout/
stderr are pipes, there are no other open descriptors and exactly one thread,
preloads only trusted dependencies/codecs, sets NO_NEW_PRIVS, then requires
successful installation of a TSYNC default-deny seccomp allowlist. Only a
small, explicit set of syscalls for memory allocation, pipe I/O, CPU/time
and own process termination is allowed. No open/openat, socket, network,
exec/fork/clone, ptrace, ioctl, io_uring, pidfd, process_vm, or shared-memory
syscalls. New mmap/mprotect mappings with executable protection are denied.
No paths are accepted from the request. Mandatory real canaries verify the
kernel rejects filesystem opens for reading and creation, IPv4/IPv6/Unix
socket creation, exec and executable mmap (EPERM) before the request can
be parsed; no packets are sent, no file data is read. An unavailable or
failing filter means refusal, never unsandboxed processing.

The parent itself now controls nonblocking pipe input/output with a wall
deadline, capped allocation and hostile-child output limits. Any stderr,
excess reply, nonzero exit, or deadline aborts and kills the dedicated
child process group. The resulting reply still needs valid framing and
status, full request transmission before a rotated result is accepted.
Tests use synthetic child processes to prove actual oversized-reply,
stderr, timeout and failed-child handling. A real bug uncovered here was
lazy UTF-16 codec loading by pypdf when random encrypted strings resembled
UTF-16: fixed by preloading trusted standard codecs before confinement,
not by permitting filesystem access. Synthetic CMS tests are unchanged.

Locally all six test groups passed under the mandatory filter, including
the previous 16 transformations, 8 denial cases, protected structures,
real CMS signatures, protocol limits and new parent-transport adversarial
cases. The original Stage 1 audit remains independent and uses no
untrusted input; it deliberately does not exercise the sandbox.

A dedicated read-only GitHub Actions workflow runs only on research PR
changes, builds qpdf 12.2.0 from the upstream source tarball with SHA-256
`b3d1575b2218badc3549d6977524bb0f8c468c6528eebc8967bbe3078cf2cace`
(the actual downloaded archive matched the upstream published checksum),
selects OpenSSL and disables insecure random options. It verifies the
loaded library path/version/build digest and installs exact Linux x86_64
Python 3.12 wheels with mandatory SHA-256 hashes (pypdf, cryptography,
cffi, pycparser). The local download of all four wheels with required
hashes succeeded. Actions checkout/setup-python are pinned by commit.
The source checksum file's PGP signature has **not** been independently
verified and OS package inputs are recorded but are not an immutable
reproducible toolchain; this pinning is only for the research CI, not a
claim that this qpdf release is presently production-security audited.
No release permissions, no product secrets, no package publication.

### Platform-specific follow-up gates

- Linux: replace the Python/ctypes process with a pinned native helper and
  review argument-aware syscall rules, OS sandbox escape surface, process
  resource controls, executable/library integrity and secure memory.
  Keep a mandatory no-network and filesystem restriction verified
  by canaries; never relax the kernel filter to make a document pass.
- Windows: design a restricted-token/AppContainer helper without network
  capabilities, precisely scoped binary and pipe ACLs, inherited handles
  allowlisted, validated peer identity, creation under a Job Object for
  process-tree termination, memory/CPU limits and denial probes for network,
  unrelated files and child creation; no evidence yet.
- Android: non-exported isolated UID service (not a WebView bridge that
  accepts arbitrary paths), peer identity verification, bounded
  ParcelFileDescriptor pipes, no network capability, lifecycle/death and
  timeout/cancellation tests, no access to caller files beyond explicit
  descriptors. Verify per supported Android ABI/API, including native
  arm64 and real emulator denial probes; no evidence yet.
- All platforms: strict parser and complete independent semantic/encryption
  revalidation, permission gates, native password lifecycle and wiping,
  signed binary/dependency provenance, audited licenses and vulnerability
  status, fuzzing, crash/cancellation/partial response and tamper tests.
  No password-bearing logs, crash reports, command line or environment.
  No rewrite of signed PDF, no source overwrite, no weak fallback. Do not
  turn the research prototype into a production feature or merge/publish it.

The Python code remains an experiment; kernel seccomp constrains the
already-loaded process on Linux but does not prove memory safety, protect
against all kernel vulnerabilities or guarantee password zeroization.

## Stage 4: dependency warm-up and Windows isolation-only canary

The first dedicated research run 50921208572 built libqpdf 12.2.0 from
the pinned upstream source (OpenSSL backend). The independent original
audit passed 8 transformations and 8 denials, but all 8 AES-128 R4
worker transformation cases failed on unexpected diagnostic stderr.
AES-256, protected/signature denials and parent framing tests passed.
Local distro libqpdf instead links GnuTLS. Upstream implementation
shows that R4 password validation uses historical RC4 key derivation even
for AES content encryption and the OpenSSL backend lazily loads its
private legacy provider. This is a plausible cause of the CI-only
failure, not yet proven by retest. Warm the required backend by exercising
**trusted, program-generated synthetic R4 and R6 PDFs** in memory before
installing seccomp. This is never user-request data; do not broaden the
syscall allowlist, and still reject RC4 document encryption in strict
preflight. The complete Linux synthetic suite is rerun afterward.

An independent Windows-hosted research CI job compiles a native MSVC
canary with no parser and no user content. It attempts to create a fresh
AppContainer with zero declared capabilities, an explicit allowlist of
three inherited anonymous pipe handles, sanitized environment, and
process creation suspended until assignment to a Job Object (one process,
memory/CPU bounds, kill-on-close). Only the disposable executable and
its test directory receive read/execute grants to that SID. It checks
the actual token's AppContainer identity and empty capability list,
an existing private file readable by the host but denied to the child,
a denied create operation in the image directory, a local TCP loopback
listener (positive host control; expected child denial), denied creation
of another copy of the benign canary process, bounded private pipe
framing and deadline/Job termination of an authenticated hanging child.
The job uses only a synthetic temporary directory and removes it. No
external network connection, user content, package/secret access, or
release. This job is not a Windows PDF worker. Its runtime result must
be verified on a genuine Windows runner; local Linux cannot execute it.
Even a successful canary would not prove all AppContainer escape paths,
network policy, argument-aware constraints, arbitrary DLL load behavior,
or memory wiping. Native qpdf packaging and Android isolation remain
unproven; production protected/signed PDF refusal is unchanged.

The next exact-head test (50929358081, Linux job 157217491999) passed
all six mandatory worker groups (10.4 s) with the pinned OpenSSL-native
qpdf build, including the formerly failing AES-128 R4 cases, plus the
independent 8+8 audit. All seccomp canaries remained enforced. There is
still no production dependency/package or full security review.

On Windows the same run's actual MSVC compilation succeeded, but
CreateProcessW failed with Win32 203 (missing environment variable) before
any child existed. Microsoft documents that the AppContainer profile
and its temporary paths are redirected from LOCALAPPDATA during launch:
https://learn.microsoft.com/windows/win32/secauthz/implementing-an-appcontainer .
Independent published launcher experiments also reproduce 203 when that
variable is omitted:
https://github.com/Convira/convira-sandbox/issues/1 .
The next probe supplies only the specific host LOCALAPPDATA OS path,
validated against the disposable profile returned by GetAppContainerFolderPath,
SystemRoot and profile-scoped TEMP/TMP in an explicit sorted Unicode
block. A synthetic host environment sentinel must be absent in the child;
its actual LOCALAPPDATA and temporary paths must be the disposable
AppContainer's. No full environment fallback or credential inheritance.
The new runtime result is pending; compilation alone proves no isolation.

Windows attempt 50930365797 job 157220908312: actual MSVC compiled;
minimal environment allowed CreateProcessW to succeed and the parent
reached the resumed probe wait, but the child failed to return within
the 12-second deadline. This establishes that error 203 is resolved,
not that the boundary works. The next probe reports fixed synthetic
progress markers (never input contents) and a bounded diagnostic after
terminating the job on failure. Loopback connect is nonblocking with an
internal three-second cap; only explicit WSAEACCES is counted as a
denial. Timeout, generic connection refusal or startup hang still fail.

Windows attempt 50930859260 job 157222559585 ran the actual native
probe and emitted START, FRAMES_OK, EOF_OK, TOKEN_OK, ENV_OK and FILES_OK.
The loopback select was still pending at three seconds; no WSAEACCES
was observed. The probe failed. It did not establish network denial,
process-creation denial or the Job deadline. Linux in the same attempt
(job 157222559013) passed the independent qpdf audit and all six groups.

The next research probe verifies the exact fresh AppContainer SID is not
loopback exempt with the documented read-only
[NetworkIsolationGetAppContainerConfig](https://learn.microsoft.com/windows/win32/api/networkisolation/nf-networkisolation-networkisolationgetappcontainerconfig)
API, both before and after the network attempt. It tests the Job deadline
first, independently, and requires positive host loopback controls before
and after the child probe plus no unexpected child connection at the
listener. An explicit Winsock WSAEACCES remains evidence; a merely pending
socket is reported as pending, never as success. The pending case can only
pass if the trusted host finds a real scoped WFP CLASSIFY_DROP event using
[FwpmNetEventEnum2](https://learn.microsoft.com/windows/win32/api/fwpmu/nf-fwpmu-fwpmneteventenum2)
with exact application ID, package SID, TCP loopback destination port/address,
probe time range, and actual blocking ALE_AUTH_CONNECT_V4 filter/layer.
No firewall rule, event-collection setting or loopback exception is modified;
if collection is disabled, access denied, no match exists, or the evidence
is otherwise unavailable, the gate remains a failure. No unrelated event
data, SID, image path or endpoint is printed. This is only an isolated
synthetic loopback canary, not a proof of complete Windows network isolation.
Native Windows execution of this revised probe is pending.
The identity predicate also has an explicitly synthetic positive fixture
and ten negative variants (other port/address, stale/future time, missing
package flag, different application, missing/different SID, allow event,
inbound direction); these do not substitute for the real WFP evidence.

Actual Windows job 157446942032 on e31acb8bfa49591e23e00aebe116d813267d1fe0
compiled successfully and passed the identity matcher fixtures, exact SID
nonexemption both times, actual Job deadline, host listener both times,
actual child token/environment/read/write/child-creation checks. The
child still had a pending socket and no matching WFP kernel denial; the
job failed as required. This establishes separate process and deadline
canaries, NOT network isolation. A final narrowly scoped diagnostic uses
read-only collection/keyword-option queries and aggregate counts of event
types (including capability-drop), exact identity matches and matching ALE
layer for the same synthetic app + ephemeral port + TCP + time window only.
No raw events/identifiers are exposed or global policy changed. No other
event type or timeout is accepted as evidence by this diagnostic. If the
runner cannot supply valid WFP evidence, the Windows research remains
blocked and must use a suitable separately approved test environment or
an independently auditable alternative; do not keep repeating equivalent
runs or release a Windows worker without that evidence.
