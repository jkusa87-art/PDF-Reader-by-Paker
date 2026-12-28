#!/usr/bin/env python3
"""Verify complete deliveries before a public GitHub release is created."""
import argparse
import hashlib
from pathlib import Path
import re
import shutil


def expected(app, tag):
    if app not in ("editor", "reader") or not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
        raise ValueError("Invalid app or tag")
    v = tag[1:]
    title = app.title()
    prefix = "PDF" + title
    names = {
        f"Paker{title}-Setup-{v}.exe", f"{prefix}-Windows.exe", f"{prefix}-Windows7.exe",
        f"{prefix}-{v}-przenosny.zip", f"{prefix}-{v}-Store.msix",
        f"{prefix}-{v}.apk", f"{prefix}-Android.apk",
        f"{prefix}-{v}-linux-x64.tar.gz", f"{prefix}-{v}-x86_64.AppImage",
        f"{prefix}-Linux.AppImage", f"pdf-{app}-by-paker_{v}_amd64.deb",
    }
    if app == "editor":
        names |= {f"{prefix}-macOS-AppleSilicon.dmg", f"{prefix}-macOS-Intel.dmg"}
    return names


def collect(root, dest, notes, app, tag):
    required = expected(app, tag)
    actual = {}
    for p in root.rglob("*"):
        if not p.is_file():
            continue
        if p.name not in required | {"release-body.md"}:
            raise ValueError(f"Unexpected delivery: {p.name}")
        if p.name in actual:
            raise ValueError(f"Duplicate delivery: {p.name}")
        if not p.stat().st_size:
            raise ValueError(f"Empty delivery: {p.name}")
        actual[p.name] = p
    if missing := (required | {"release-body.md"}) - actual.keys():
        raise ValueError("Missing deliveries: " + ", ".join(sorted(missing)))
    dest.mkdir(parents=True, exist_ok=False)
    shutil.copyfile(actual["release-body.md"], notes)
    hashes = []
    for name in sorted(required):
        out = dest / name
        shutil.copyfile(actual[name], out)
        with out.open("rb") as f:
            h = hashlib.file_digest(f, "sha256").hexdigest()
        hashes.append(f"{h}  {name}")
    (dest / "SHA256SUMS.txt").write_text("\n".join(hashes) + "\n", encoding="utf-8")
    print(f"Verified {len(required)} delivery files and created checksums")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--root", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--notes", type=Path, required=True)
    p.add_argument("--app", choices=["editor", "reader"], required=True)
    p.add_argument("--tag", required=True)
    a = p.parse_args()
    collect(a.root, a.out, a.notes, a.app, a.tag)
