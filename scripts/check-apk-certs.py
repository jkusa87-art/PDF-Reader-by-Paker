#!/usr/bin/env python3
"""Compare signer identities from successful apksigner verification.
Accept numbered, SDK-range and scheme-version signer labels used by Android build tools.
Never use a public-key digest or source stamp as an APK signing certificate.
"""
import re
import sys
from pathlib import Path

PATTERN = re.compile(r"^\s*(Signer (?:#\d+|\(minSdkVersion=\d+,\s*maxSdkVersion=\d+\))|V[1-9]\d*\.\d+ Signer:)\s+certificate SHA-256 digest:\s*([0-9a-fA-F:]+)\s*$", re.MULTILINE)

def certificates(output):
    result = []
    for label, digest in PATTERN.findall(output):
        digest = digest.replace(":", "").lower()
        if len(digest) != 64:
            raise ValueError("Malformed SHA-256 digest")
        result.append((re.sub(r"\s+", "", label), digest))
    if not result or len(set(label for label, _ in result)) != len(result):
        raise ValueError("Missing or ambiguous verified signer certificates")
    return sorted(result)

def compare(previous, current):
    if certificates(previous) != certificates(current):
        raise ValueError("APK signing certificate(s) or signing scope changed")
    return certificates(current)

if __name__ == "__main__":
    try:
        for label, digest in compare(Path(sys.argv[1]).read_text(), Path(sys.argv[2]).read_text()):
            print(f"Verified matching {label}: {digest}")
    except (ValueError, OSError) as exc:
        sys.exit(f"Certificate verification failed: {exc}")
