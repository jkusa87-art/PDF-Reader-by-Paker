#!/usr/bin/env bash
# Pobiera silnik pdf.js (pakiet npm pdfjs-dist) do web/pdfjs. Uruchamiane przy budowaniu (GitHub Actions).
# Do tego pdf-lib (@cantoo/pdf-lib, MIT) – zapis podkreśleń, przekreśleń i notatek w pliku PDF.
set -euo pipefail
VERSION="${PDFJS_VERSION:-5.7.284}"
PDFLIB="${PDFLIB_VERSION:-2.11.1}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/web/pdfjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cd "$TMP"
npm pack --silent "pdfjs-dist@$VERSION" "@cantoo/pdf-lib@$PDFLIB" >/dev/null
mkdir pdflib
tar -xzf cantoo-pdf-lib-*.tgz -C pdflib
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
cp "$TMP/pdflib/package/dist/pdf-lib.esm.min.js" "$DEST/pdf-lib.esm.min.js"
cp "$TMP/pdflib/package/LICENSE.md" "$DEST/LICENSE-pdf-lib.txt"
echo "pdf.js $VERSION + pdf-lib $PDFLIB -> $DEST"
