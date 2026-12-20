#!/usr/bin/env python3
"""Require compatible, strictly increasing Android release metadata."""
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = "io.github.jkusa87art.pakerreader"
VERSION = re.compile(r"(0|[1-9]\d*)\.(0|[1-9]\d?)\.(0|[1-9]\d?)")


def version_code(version):
    if not VERSION.fullmatch(version):
        raise ValueError("Invalid semantic version")
    major, minor, patch = map(int, version.split("."))
    code = major * 10000 + minor * 100 + patch
    if not 0 < code <= 2100000000:
        raise ValueError("Invalid Android versionCode")
    return code


def project_version(root=Path(".")):
    desktop = ET.parse(root / "PakerReader/PakerReader.csproj").getroot()
    android = ET.parse(root / "PakerReaderAndroid/PakerReaderAndroid.csproj").getroot()
    version = desktop.findtext(".//Version")
    if not version or android.findtext(".//ApplicationDisplayVersion") != version:
        raise ValueError("Project versions differ")
    if int(android.findtext(".//ApplicationVersion") or "0") != version_code(version):
        raise ValueError("Project versionCode differs")
    if android.findtext(".//ApplicationId") != PACKAGE:
        raise ValueError("Unexpected Android package ID")
    return version


def metadata(badging):
    line = next((line for line in badging.splitlines() if line.startswith("package:")), "")
    fields = dict(re.findall(r"(\w+)='([^']*)'", line))
    if fields.get("name") != PACKAGE or not fields.get("versionCode", "").isdigit():
        raise ValueError("Invalid APK package metadata")
    version = fields.get("versionName", "")
    return version, int(fields["versionCode"])


def compare(expected, previous_badging, current_badging):
    old_version, old_code = metadata(previous_badging)
    new_version, new_code = metadata(current_badging)
    expected_code = version_code(expected)
    if new_version != expected or new_code != expected_code:
        raise ValueError("Candidate APK version differs from the release")
    if new_code <= old_code or version_code(old_version) >= expected_code:
        raise ValueError("APK version does not strictly increase")
    return old_version, old_code, new_version, new_code


def main(argv=None):
    argv = sys.argv if argv is None else argv
    if len(argv) == 2 and argv[1] == "projects":
        print(project_version())
        return
    if len(argv) != 6 or argv[1] != "apk":
        raise SystemExit("usage: check-apk-version.py projects | apk VERSION AAPT OLD_APK NEW_APK")
    _, _, expected, aapt, old_apk, new_apk = argv
    badging = lambda apk: subprocess.check_output([aapt, "dump", "badging", apk], text=True)
    old_version, old_code, new_version, new_code = compare(expected, badging(old_apk), badging(new_apk))
    print(f"Verified package ID and increasing Android version: {old_version} ({old_code}) -> {new_version} ({new_code})")


if __name__ == "__main__":
    main()
