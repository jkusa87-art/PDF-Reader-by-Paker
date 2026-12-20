<p align="center"><img src="art/pakerreader-512.png" width="160" alt="PDF Reader by Paker"></p>

<h1 align="center">PDF Reader by Paker</h1>

<p align="center"><b>A free PDF reader – for computers and phones.</b><br>
Part of the <a href="https://github.com/jkusa87-art/Paker">Paker</a> family of programs.<br>
<a href="README.md">Wersja polska</a></p>

<p align="center">
  <img src="docs/screenshots/formularz-podpis.png" width="74%" alt="Filling in a form, highlighting and signing">
  <img src="docs/screenshots/telefon.png" width="22%" alt="Android version">
</p>
<p align="center">
  <img src="docs/screenshots/ciemny-szukanie.png" width="49%" alt="Dark theme and search">
  <img src="docs/screenshots/podpis-okno.png" width="49%" alt="Handwritten signature">
</p>

## Download the latest version

| | Platform | File |
|---|---|---|
| 💻 | **Windows** 10 / 11 | [PDFReader-Windows.exe](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest/download/PDFReader-Windows.exe) |
| 📱 | **Android** 8+ | [PDFReader-Android.apk](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest/download/PDFReader-Android.apk) |
| 🐧 | **Linux** (AppImage) | [PDFReader-Linux.AppImage](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest/download/PDFReader-Linux.AppImage) |

Windows also in the [Microsoft Store](https://apps.microsoft.com/detail/9P5SSN0FFCNV) (updates handled by the Store).

Portable version, `.deb` and `tar.gz`: see the [releases page](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest).

## Why?

App stores are full of “PDF readers” that bombard you with ads, ask for an account, or want a paid
subscription just to sign a document. **PDF Reader by Paker** does the same for free:

- **free**, no account, your files never leave your device,
- **free for everyone** – including companies, schools and public offices,
- the same look and features on Windows, Android and Linux.

## Features

- 📖 fast opening of large PDF files, page thumbnails and outline
- 🗂️ **tabs** – several PDF files in one window (a file opened with a double-click goes to the same window)
- 🔍 text search (Ctrl+F) with a **list of results**, zoom (also pinch-to-zoom), rotate
- 📚 **two pages side by side** (like a book), horizontal scrolling, night mode and **sepia**
- 🖥️ **full screen** (F11) and **presentation mode** (F5) – arrows change pages, “.” blanks the screen
- 🔖 your own page **bookmarks** (Ctrl+D), document **attachments** and **layers**
- 🔊 **read aloud** – from the current page or the selected text
- 📋 copy text (right mouse button) and **copy an area of the page as an image**
- ⏭️ next / previous PDF file in the same folder
- 🖨️ printing (including annotations and filled-in fields)
- 📝 **fill in PDF forms** and save them
- 🖍️ highlighter, **underline, strikethrough, sticky notes**, add text, freehand drawing, insert pictures
  (saved as standard PDF annotations – other readers show them too)
- ✍️ **handwritten signature** – drawn with a finger/mouse or typed; saved signatures
- 🔒 password-protected files
- 🧩 **Combine with other PDFs** – on Windows, one click hands the document over to
  [Print to PDF by Paker](https://github.com/jkusa87-art/Print-to-PDF-by-Paker)
- 🌗 light and dark theme, 14 languages
- ⭐ can be your default PDF program

## Feedback, bugs, ideas

Use **⋮ → Send feedback / report a bug** in the program, or:
[feedback](https://github.com/jkusa87-art/PDF-Reader-by-Paker/issues/new?template=1-opinia.yml) ·
[bug report](https://github.com/jkusa87-art/PDF-Reader-by-Paker/issues/new?template=2-blad.yml) ·
[feature request](https://github.com/jkusa87-art/PDF-Reader-by-Paker/issues/new?template=3-pomysl.yml) ·
[discussions](https://github.com/jkusa87-art/PDF-Reader-by-Paker/discussions).
If you find the program useful, please leave a ⭐ on GitHub.

## Updates

The program checks for a new version once a day and offers a one-click update: Windows installs it silently and
restarts, Android downloads the new APK and opens the system installer (Google Play builds are updated by the store),
Linux AppImage replaces itself and the .deb package opens in your package installer.

## Licence

[GNU GPL v3](LICENSE.txt) – free for any use, including companies, schools and public offices. The name and logo are not covered by the licence – see [NOTICE.md](NOTICE.md). Third-party components: [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

### Annotations (0.11.6)
New notes, underlines and strikeouts (including edits/deletions before saving) share the PDF.js undo/redo history with native annotations. Changes remain dirty until saving is confirmed. Saving or reopening resets the history. Custom annotations in encrypted PDFs (including an empty user password) remain blocked to preserve file protection.

### Recovery copies (0.11.7)

Enable recovery in the menu to keep the last completed PDF snapshot locally. Copies are not additionally encrypted, are limited to 8 snapshots, 32 MiB each and 96 MiB total, and are not created for protected documents. Recovery opens a separate unsaved document rather than overwriting the original. Desktop recovery survives app restarts; browser storage can be cleared by the browser. Delete unwanted copies in the recovery menu.
Saved Paker notes can be edited and Paker notes, underlines and strike-throughs removed through the saved annotations menu. Editing saved annotations starts a new undo history. This does not redact page content.
