<p align="center"><img src="art/pakerreader-512.png" width="160" alt="PDF Reader by Paker"></p>

<h1 align="center">PDF Reader by Paker</h1>

<p align="center"><b>Darmowy czytnik PDF – na komputer i telefon.</b><br>
Z rodziny programów <a href="https://github.com/jkusa87-art/Paker">Paker</a>.<br>
<a href="README.en.md">English version</a></p>

<p align="center">
  <img src="docs/screenshots/formularz-podpis.png" width="74%" alt="Wypełnianie formularza, zakreślanie i podpis">
  <img src="docs/screenshots/telefon.png" width="22%" alt="Wersja na Androida">
</p>
<p align="center">
  <img src="docs/screenshots/ciemny-szukanie.png" width="49%" alt="Ciemny motyw i wyszukiwanie">
  <img src="docs/screenshots/podpis-okno.png" width="49%" alt="Podpis odręczny">
</p>

## Pobierz najnowszą wersję

| | Platforma | Plik |
|---|---|---|
| 💻 | **Windows** 10 / 11 | [PDFReader-Windows.exe](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest/download/PDFReader-Windows.exe) |
| 📱 | **Android** 8 i nowszy | [PDFReader-Android.apk](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest/download/PDFReader-Android.apk) |
| 🐧 | **Linux** (AppImage) | [PDFReader-Linux.AppImage](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest/download/PDFReader-Linux.AppImage) |

Windows także w [Microsoft Store](https://apps.microsoft.com/detail/9P5SSN0FFCNV) (automatyczne aktualizacje przez Sklep).

Wersja przenośna, paczka `.deb` i `tar.gz` – na stronie [wydań](https://github.com/jkusa87-art/PDF-Reader-by-Paker/releases/latest).

## Dlaczego?

W sklepach z aplikacjami jest mnóstwo „czytników PDF”, które zasypują reklamami, proszą o konto albo
o płatną subskrypcję, żeby podpisać dokument. **PDF Reader by Paker** robi to samo za darmo:

- **za darmo**, bez konta, bez wysyłania plików do internetu,
- **za darmo dla wszystkich** – także dla firm, szkół i urzędów,
- ten sam wygląd i te same funkcje na Windows, Androidzie i Linuxie.

## Co potrafi

- 📖 szybkie otwieranie nawet dużych plików PDF, miniatury stron i spis treści
- 🗂️ **karty** – kilka plików PDF w jednym oknie (kolejny otwierany dwuklikiem trafia do tego samego okna)
- 🔍 wyszukiwanie tekstu (Ctrl+F) z **listą wyników**, powiększanie (także dwoma palcami), obracanie
- 📚 **dwie strony obok siebie** (jak książka), przewijanie poziome, tryb nocny i **sepia**
- 🖥️ **pełny ekran** (F11) i **tryb prezentacji** (F5) – strzałki zmieniają strony, „.” wygasza ekran
- 🔖 własne **zakładki** na stronach (Ctrl+D), **załączniki** i **warstwy** dokumentu
- 🔊 **czytanie na głos** – od bieżącej strony albo zaznaczony fragment
- 📋 kopiowanie tekstu (prawy przycisk myszy) i **kopiowanie obszaru strony jako obraz**
- ⏭️ następny / poprzedni plik PDF w tym samym folderze
- 🖨️ drukowanie (z dopiskami i wypełnionymi polami)
- 📝 **wypełnianie formularzy PDF** (druki urzędowe, wnioski) i zapis
- 🖍️ zakreślacz, **podkreślenie, przekreślenie, notatki**, dopisywanie tekstu, rysowanie odręczne, wstawianie obrazów
  (zapisane jako zwykłe adnotacje PDF – widać je także w innych czytnikach)
- ✍️ **podpis odręczny** – narysowany palcem/myszą albo wpisany; zapamiętane podpisy
- 🔒 pliki chronione hasłem
- 🧩 **Połącz z innymi PDF** – na Windows jednym kliknięciem przekazuje dokument do
  [Print to PDF by Paker](https://github.com/jkusa87-art/Print-to-PDF-by-Paker)
- 🌗 jasny i ciemny motyw, 14 języków
- ⭐ może być domyślnym programem do PDF (dwuklik otwiera plik)

## Ważne ograniczenia edycji

Podkreślenia, przekreślenia i notatki dodawane własnymi narzędziami nie są jeszcze zapisywane do zaszyfrowanych PDF-ów. Program informuje o tym i nie zapisuje pliku z pominięciem zmian. W razie uprawnień użytkownik może zdjąć hasło w PDF Editor by Paker. Podpis odręczny nie jest podpisem cyfrowym.

## Testy regresji

Po pobraniu zależności (`bash scripts/fetch-pdfjs.sh`) uruchom `node --test tests/*.test.mjs`. Wydania wymagają przejścia tych testów.

## Opinie, błędy, pomysły

Program ma w menu **⋮ → Wyślij opinię / zgłoś błąd** – otwiera gotowy formularz na GitHubie:

- 💬 [Napisz opinię](https://github.com/jkusa87-art/PDF-Reader-by-Paker/issues/new?template=1-opinia.yml)
- 🐞 [Zgłoś błąd](https://github.com/jkusa87-art/PDF-Reader-by-Paker/issues/new?template=2-blad.yml)
- 💡 [Zaproponuj funkcję](https://github.com/jkusa87-art/PDF-Reader-by-Paker/issues/new?template=3-pomysl.yml)
- 🗨️ [Dyskusje i pytania](https://github.com/jkusa87-art/PDF-Reader-by-Paker/discussions)

Jeśli program Ci się przydał – zostaw ⭐ na GitHubie, to pomaga innym go znaleźć.

## Aktualizacje

Program raz na dobę sprawdza, czy jest nowa wersja, i proponuje aktualizację jednym kliknięciem
(można to wyłączyć w Ustawieniach; ręcznie: **⋮ → Sprawdź aktualizacje**):

- **Windows** – pobiera instalator, instaluje po cichu i uruchamia nową wersję,
- **Android** – pobiera nowy plik APK i otwiera instalator systemu (wersję ze Sklepu Play aktualizuje Sklep),
- **Linux** – AppImage podmienia się sam, paczka .deb otwiera się w instalatorze pakietów.

## Skróty klawiaturowe

| Skrót | Działanie |
|---|---|
| Ctrl+O | otwórz plik |
| Ctrl+S / Ctrl+Shift+S | zapisz / zapisz jako |
| Ctrl+P | drukuj |
| Ctrl+F, F3 | szukaj / następne wystąpienie |
| Ctrl + / Ctrl − / Ctrl 0 | powiększ / pomniejsz / automatycznie |
| Ctrl+Z / Ctrl+Y | cofnij / ponów |
| Ctrl+W | zamknij dokument (kartę) |
| Ctrl+Tab / Ctrl+PageDown, Ctrl+Shift+Tab / Ctrl+PageUp | następna / poprzednia karta |
| Ctrl+Shift+PageDown / Ctrl+Shift+PageUp | następny / poprzedni plik w folderze |
| Ctrl+D | dodaj / usuń zakładkę na stronie |
| F11 | pełny ekran |
| F5 (Ctrl+L) | prezentacja; w niej: strzałki, spacja, „.” – czarny ekran, „W” – biały, Esc – koniec |

## Jak to jest zbudowane

- `web/` – wspólny interfejs (HTML/JS) na silniku [pdf.js](https://github.com/mozilla/pdf.js) (Mozilla, Apache 2.0)
- `PakerReader/` – program na Windows i Linuxa (.NET 8 + [Photino](https://github.com/tryphotino/photino.NET): WebView2 / WebKitGTK)
- `PakerReaderAndroid/` – aplikacja na Androida (.NET 8 for Android + WebView)
- `installer/` – instalator Windows (NSIS), `packaging/linux/` – AppImage, .deb, tar.gz

Na Linuxie program korzysta z systemowej biblioteki WebKitGTK 4.1
(`sudo apt install libwebkit2gtk-4.1-0` – paczka `.deb` instaluje ją sama).

## Licencja

[GNU GPL v3](LICENSE.txt) – darmowy do każdego zastosowania, także w firmie, szkole i urzędzie. Nazwa i logo nie są objęte licencją – szczegóły w [NOTICE.md](NOTICE.md). Komponenty zewnętrzne: [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

## Standard

Program trzyma się [standardu programów Paker](https://jkusa87-art.github.io/STANDARD.md): instalator, ikona i animacja, 14 języków, motyw, pasek banerowy.

### Adnotacje (0.11.6)
Dodawanie, edycja i usuwanie nowych notatek, podkreślenia i przekreślenia przed zapisem korzystają ze wspólnej historii Cofnij/Ponów wraz z natywnymi adnotacjami. Zmiany są oznaczone jako niezapisane aż do potwierdzonego zapisu. Ponowne otwarcie lub zapis rozpoczynają nową historię. Własne znaczniki w zaszyfrowanych PDF, także z pustym hasłem użytkownika, nadal są blokowane, aby nie usuwać zabezpieczeń pliku.

### Kopie awaryjne (0.11.7)

Włącz kopie awaryjne w menu, aby zachować ostatnią ukończoną kopię PDF lokalnie. Kopie nie są dodatkowo szyfrowane, obowiązuje limit 8 kopii, 32 MiB na dokument i 96 MiB łącznie; chronione dokumenty są pomijane. Odzyskanie otwiera odrębny niezapisany dokument, nie nadpisuje oryginału. Na komputerze kopie przetrwają restart aplikacji; przeglądarka może usunąć własny magazyn. Niepotrzebne kopie usuń w menu odzyskiwania.
Menu zapisanych adnotacji pozwala edytować notatki Paker oraz usuwać notatki, podkreślenia i przekreślenia Paker. Zmiana zapisanych adnotacji rozpoczyna nową historię cofania. Nie jest to usuwanie treści strony.
