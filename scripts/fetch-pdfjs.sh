#!/usr/bin/env bash
# Pobiera silnik pdf.js (pakiet npm pdfjs-dist) do web/pdfjs. Uruchamiane przy budowaniu (GitHub Actions).
set -euo pipefail
VERSION="${PDFJS_VERSION:-5.7.284}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/web/pdfjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cd "$TMP"
npm pack --silent "pdfjs-dist@$VERSION" >/dev/null
tar -xzf pdfjs-dist-*.tgz
P="$TMP/package"

rm -rf "$DEST"
mkdir -p "$DEST"
# wersja „legacy” działa także w starszych WebView na Androidzie
cp "$P/legacy/build/pdf.min.mjs" "$P/legacy/build/pdf.worker.min.mjs" "$DEST/"
cp "$P/legacy/web/pdf_viewer.mjs" "$P/legacy/web/pdf_viewer.css" "$DEST/"
cp -r "$P/legacy/web/images" "$DEST/images"
cp -r "$P/cmaps" "$P/standard_fonts" "$P/wasm" "$P/iccs" "$DEST/"
cp "$P/LICENSE" "$DEST/LICENSE-pdfjs.txt"
echo "pdf.js $VERSION -> $DEST"
