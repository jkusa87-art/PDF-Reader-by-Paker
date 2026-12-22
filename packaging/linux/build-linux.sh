#!/usr/bin/env bash
# Buduje paczki Linuxa: tar.gz, .deb i AppImage.  Użycie: build-linux.sh 0.9.0
set -euo pipefail
V="${1:?numer wersji}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/dist-linux"
APP="io.github.jkusa87art.PakerReader"
rm -rf "$OUT" && mkdir -p "$OUT"

dotnet publish "$ROOT/PakerReader/PakerReader.csproj" -c Release -r linux-x64 --self-contained true \
  -p:Version="$V" -p:UpdateRepo="${GITHUB_REPOSITORY:-jkusa87-art/PDF-Reader-by-Paker}" -o "$OUT/app"
rm -f "$OUT/app"/*.pdb "$OUT/app"/*.ico
cp "$ROOT/LICENSE.txt" "$ROOT/NOTICE.md" "$ROOT/THIRD-PARTY-NOTICES.txt" "$OUT/app/"

# ── tar.gz ──
mkdir -p "$OUT/tar/PDFReader-$V"
cp -r "$OUT/app/." "$OUT/tar/PDFReader-$V/"
tar -C "$OUT/tar" -czf "$OUT/PDFReader-$V-linux-x64.tar.gz" "PDFReader-$V"

# ── .deb ──
D="$OUT/deb"
mkdir -p "$D/DEBIAN" "$D/opt/pdf-reader-by-paker" "$D/usr/bin" "$D/usr/share/applications" "$D/usr/share/icons/hicolor/256x256/apps" "$D/usr/share/icons/hicolor/scalable/apps"
cp -r "$OUT/app/." "$D/opt/pdf-reader-by-paker/"
ln -s /opt/pdf-reader-by-paker/PakerReader "$D/usr/bin/pakerreader"
cp "$ROOT/packaging/linux/$APP.desktop" "$D/usr/share/applications/"
cp "$ROOT/PakerReader/pakerreader.png" "$D/usr/share/icons/hicolor/256x256/apps/$APP.png"
cp "$ROOT/art/pakerreader.svg" "$D/usr/share/icons/hicolor/scalable/apps/$APP.svg"
SIZE=$(du -sk "$D" | cut -f1)
cat > "$D/DEBIAN/control" <<CTRL
Package: pdf-reader-by-paker
Version: $V
Section: text
Priority: optional
Architecture: amd64
Depends: libwebkit2gtk-4.1-0, libgtk-3-0, libnotify4, xdg-utils, libglib2.0-bin
Installed-Size: $SIZE
Maintainer: PakerSoft <pakersoft@gmail.com>
Homepage: https://github.com/jkusa87-art/PDF-Reader-by-Paker
Description: PDF Reader by Paker - free PDF reader
 Reads, searches and prints PDF files, fills in forms and lets you
 highlight, add text and sign documents. No account needed.
CTRL
cat > "$D/DEBIAN/postinst" <<'POST'
#!/bin/sh
update-desktop-database -q /usr/share/applications 2>/dev/null || true
gtk-update-icon-cache -q /usr/share/icons/hicolor 2>/dev/null || true
POST
chmod 755 "$D/DEBIAN/postinst"
dpkg-deb --root-owner-group --build "$D" "$OUT/pdf-reader-by-paker_${V}_amd64.deb"

# ── AppImage ──  (SKIP_APPIMAGE=1 pomija ten krok)
if [ "${SKIP_APPIMAGE:-0}" != "1" ]; then
A="$OUT/AppDir"
mkdir -p "$A/usr/bin" "$A/usr/share/applications" "$A/usr/share/icons/hicolor/256x256/apps"
cp -r "$OUT/app/." "$A/usr/bin/"
cp "$ROOT/packaging/linux/$APP.desktop" "$A/$APP.desktop"
cp "$ROOT/packaging/linux/$APP.desktop" "$A/usr/share/applications/"
sed -i 's|^Exec=pakerreader|Exec=PakerReader|' "$A/$APP.desktop" "$A/usr/share/applications/$APP.desktop"
cp "$ROOT/PakerReader/pakerreader.png" "$A/$APP.png"
cp "$ROOT/PakerReader/pakerreader.png" "$A/usr/share/icons/hicolor/256x256/apps/$APP.png"
cat > "$A/AppRun" <<'RUN'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
exec "$HERE/usr/bin/PakerReader" "$@"
RUN
chmod +x "$A/AppRun"
TOOL="${APPIMAGETOOL:-$OUT/appimagetool}"
if [ ! -x "$TOOL" ]; then
  curl -fsSL -o "$TOOL" https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage
  chmod +x "$TOOL"
fi
ARCH=x86_64 "$TOOL" --appimage-extract-and-run "$A" "$OUT/PDFReader-$V-x86_64.AppImage"
fi

ls -la "$OUT"
