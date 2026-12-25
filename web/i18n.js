// PDF Reader by Paker – teksty interfejsu (14 języków)
import { CODES, MORE } from "./i18n-more.js";

export const NAMES = { pl: "Polski", en: "English", de: "Deutsch", fr: "Français", es: "Español", it: "Italiano", pt: "Português", nl: "Nederlands", cs: "Čeština", sk: "Slovenčina", uk: "Українська", ru: "Русский", tr: "Türkçe", zh: "中文" };

const T = {
  pl: {
    savedMarksTitle: "Zapisane adnotacje Paker",
    savedMarksHint: "Edytuj zapisane wcześniej notatki albo usuń adnotacje Paker. Zmiana rozpocznie nową historię cofania, zachowując pozostałe niezapisane zmiany. Usunięcie adnotacji nie jest trwałym zamazaniem danych.",
    savedMarksEmpty: "Brak zapisanych adnotacji Paker w tym pliku.",
    savedMarksEdit: "Edytuj",
    savedMarksGo: "Przejdź do strony",
    savedMarksDeleteConfirm: "Usunąć tę adnotację z dokumentu?",
    savedMarksLocked: "Zablokowana",
    savedMarksChanged: "Zmieniono adnotację. Zapisz dokument.",

    recoveryTitle: "Kopie awaryjne",
    recoveryEnable: "Automatycznie twórz lokalne kopie niezapisanych zmian",
    recoveryPrivacy: "Kopie są przechowywane lokalnie przez przeglądarkę lub aplikację, bez dodatkowego szyfrowania. Współdzielony profil przeglądarki może mieć do nich dostęp. Dokumenty zabezpieczone hasłem są pomijane. Usunięcie danych aplikacji może usunąć kopie.",
    recoveryNow: "Utwórz kopię teraz",
    recoveryOpen: "Odzyskaj",
    recoveryDelete: "Usuń",
    recoveryCount: "Dostępne kopie: {n}",
    recoveryEmpty: "Brak lokalnych kopii awaryjnych.",
    recoveryUnavailable: "Nie można użyć lokalnego magazynu kopii awaryjnych.",
    recoveryInvalid: "Nieprawidłowa kopia awaryjna.",
    recoveryTooLarge: "Dokument przekracza limit kopii (32 MB).",
    recoveryFull: "Magazyn kopii jest pełny (8 kopii / 96 MB). Usuń niepotrzebne kopie.",
    recoverySaved: "Zapisano lokalną kopię awaryjną.",
    recoveryIgnored: "Brak niezapisanych zmian lub dokument zabezpieczony.",
    recoveryBusy: "Poczekaj na zakończenie bieżącej operacji.",
    recoverySuffix: "-odzyskany",
    recoveryDeleteConfirm: "Usunąć lokalną kopię „{n}”? Nie zmieni to oryginalnego pliku.",
    recoveryLoaded: "Odzyskano kopię. Zapisz ją jako nowy plik.",

    marksNotReady: "Poczekaj na załadowanie narzędzi adnotacji.",
    toolbarPos: "Położenie paska narzędzi",
    barTop: "U góry",
    barRight: "Z prawej strony",
    barToRight: "Przenieś pasek na prawą stronę",
    barToTop: "Przenieś pasek na górę",
    appName: "Czytnik PDF by Paker", appShort: "Czytnik PDF",
    sidebar: "Miniatury stron i spis treści", open: "Otwórz", save: "Zapisz", saveAs: "Zapisz jako…", print: "Drukuj", share: "Udostępnij",
    prevPage: "Poprzednia strona", nextPage: "Następna strona", zoomOut: "Pomniejsz", zoomIn: "Powiększ", zoom: "Powiększenie",
    zoomAuto: "Automatycznie", zoomWidth: "Do szerokości", zoomFit: "Cała strona", zoomActual: "Rzeczywisty rozmiar",
    find: "Szukaj w dokumencie (Ctrl+F)", findPrev: "Poprzednie wystąpienie", findNext: "Następne wystąpienie", close: "Zamknij",
    findPlaceholder: "Szukaj w dokumencie…", matchCase: "Wielkość liter", wholeWords: "Całe słowa", notFound: "Nie znaleziono",
    matchCount: "{c} z {t}", matchMany: "ponad {t}",
    merge: "Połącz z innymi PDF", mergeHint: "Otwiera „Drukuj do PDF by Paker”, w którym dołożysz kolejne pliki PDF i zdjęcia.",
    mergeMissing: "Do łączenia plików potrzebny jest darmowy program „Drukuj do PDF by Paker”. Otworzyć stronę pobierania?",
    more: "Więcej", toolSelect: "Zaznaczanie tekstu i wypełnianie formularzy", toolHand: "Przesuwanie strony (rączka)",
    toolHighlight: "Zakreślacz – zaznacz tekst, aby go podświetlić", toolText: "Dodaj tekst – kliknij w miejscu na stronie",
    toolDraw: "Rysowanie odręczne", toolImage: "Wstaw obraz", toolSign: "Podpis odręczny",
    toolSelectShort: "Zaznacz", toolHandShort: "Rączka", toolHighlightShort: "Zakreśl", toolTextShort: "Tekst", toolDrawShort: "Rysuj",
    toolImageShort: "Obraz", toolSignShort: "Podpis", undo: "Cofnij (Ctrl+Z)", redo: "Ponów (Ctrl+Y)",
    hintHighlight: "Zaznacz tekst, który chcesz podświetlić", hintText: "Kliknij na stronie, aby wpisać tekst", hintDraw: "Rysuj palcem, piórem lub myszą",
    size: "Rozmiar", thickness: "Grubość",
    pages: "Strony", outline: "Spis treści", noOutline: "Ten dokument nie ma spisu treści.",
    tagline: "czyta każdy PDF",
    openPdf: "Otwórz plik PDF", dropHint: "albo przeciągnij plik PDF w to okno", dropHere: "Upuść plik PDF, aby go otworzyć",
    recent: "Ostatnio otwierane", setDefault: "Ustaw jako domyślny program do PDF", loading: "Otwieranie…",
    showMore: "Pokaż więcej", showLess: "Pokaż mniej",
    defaultSet: "Czytnik PDF by Paker jest teraz domyślną aplikacją PDF.", defaultFailed: "Nie udało się ustawić domyślnej aplikacji PDF. Sprawdź ustawienia systemu.",
    rotateLeft: "Obróć widok w lewo", rotateRight: "Obróć widok w prawo",
    rotate: "Obróć strony", nightPages: "Tryb nocny dla stron", properties: "Właściwości dokumentu", closeDoc: "Zamknij dokument",
    settings: "Ustawienia", about: "O programie",
    pwdTitle: "Dokument chroniony hasłem", pwdAsk: "Wpisz hasło, aby otworzyć ten plik PDF.", pwdWrong: "Nieprawidłowe hasło. Spróbuj ponownie.",
    defHint: "Windows zapyta, czym otwierać pliki PDF.\n\n1. Wybierz „PDF Reader by Paker”.\n2. Zaznacz „Zawsze używaj tej aplikacji do otwierania plików .pdf” (Windows 11: przycisk „Zawsze”).\n3. Kliknij OK.",
    defMissed: "Prawie gotowe. Wybierz „PDF Reader by Paker” jeszcze raz i zaznacz „Zawsze używaj tej aplikacji do otwierania plików .pdf” (Windows 11: przycisk „Zawsze”). Bez tego Windows otworzy program tylko ten jeden raz.",
    defNext: "Dalej",
    cancel: "Anuluj", ok: "OK", yes: "Tak", no: "Nie",
    signTitle: "Podpis odręczny", sigDraw: "Narysuj", sigType: "Wpisz", clear: "Wyczyść", sigTypePh: "Imię i nazwisko",
    sigRemember: "Zapamiętaj podpis na tym urządzeniu", sigInsert: "Wstaw podpis", sigEmpty: "Najpierw złóż podpis w ramce.",
    sigPlaced: "Podpis wstawiony – przeciągnij go w odpowiednie miejsce, a rogami zmień rozmiar.",
    language: "Język", langAuto: "Jak w systemie", theme: "Motyw", themeAuto: "Jak w systemie", themeLight: "Jasny", themeDark: "Ciemny",
    defaultZoom: "Domyślne powiększenie", rememberPos: "Pamiętaj stronę i powiększenie dla otwieranych plików",
    aboutText: "Darmowy czytnik plików PDF z rodziny programów Paker. Czyta, wyszukuje, drukuje, wypełnia formularze, pozwala zakreślać, dopisywać tekst i podpisywać dokumenty. Za darmo.",
    aboutLicense: "Licencja GNU GPL v3. Silnik PDF: pdf.js (Mozilla, licencja Apache 2.0).",
    version: "Wersja {v}",
    saved: "Zapisano: {n}", saveFailed: "Nie udało się zapisać pliku: {e}",
    unsavedTitle: "Niezapisane zmiany", unsavedText: "Dokument „{n}” ma niezapisane zmiany (adnotacje, formularze lub podpis). Zapisać je?",
    saveBtn: "Zapisz", discard: "Nie zapisuj",
    openFailed: "Nie udało się otworzyć pliku. Plik może być uszkodzony albo nie jest to PDF.",
    printPreparing: "Przygotowywanie wydruku… {p}%", printNotAllowed: "Autor dokumentu nie pozwala go drukować.",
    propFile: "Plik", propSize: "Rozmiar", propTitle: "Tytuł", propAuthor: "Autor", propSubject: "Temat", propKeywords: "Słowa kluczowe",
    propCreated: "Utworzono", propModified: "Zmodyfikowano", propCreator: "Program", propProducer: "Wygenerowany przez", propVersion: "Wersja PDF",
    propPages: "Liczba stron", propPageSize: "Rozmiar strony", propPath: "Lokalizacja",
    imageAdded: "Obraz wstawiony – przeciągnij go w odpowiednie miejsce.",
    formHint: "Ten dokument zawiera formularz – kliknij w pole, aby je wypełnić.",
    page: "Strona",
    updateTitle: "Nowa wersja: {v}", updateText: "Masz wersję {c}. Nowa wersja jest gotowa do pobrania.", later: "Później", download: "Pobierz",
    updateNow: "Zaktualizuj", skipVersion: "Pomiń tę wersję", updDownloading: "Pobieranie… {p}%", updCancel: "Przerwij",
    updInstalling: "Instalowanie… Program uruchomi się ponownie.", updHanded: "Gotowe – dokończ instalację w oknie systemu.",
    updPermission: "Włącz „Zezwalaj z tego źródła” dla aplikacji „Czytnik PDF by Paker”, wróć i kliknij „Zaktualizuj” jeszcze raz.",
    updError: "Nie udało się pobrać aktualizacji: {e}", upToDate: "Masz najnowszą wersję ({v}).", upToDateStore: "Aktualizacje instaluje Sklep Google Play.",
    updFailed: "Nie udało się sprawdzić aktualizacji (brak internetu?).", updChecking: "Sprawdzanie aktualizacji…",
    checkUpdate: "Sprawdź aktualizacje", autoUpdate: "Automatycznie sprawdzaj aktualizacje",
    howTo: "Jak to działa", howToNet: "Do obejrzenia instrukcji potrzebny jest internet.",
    github: "Strona programu", feedback: "Wyślij opinię / zgłoś błąd",
    closeTab: "Zamknij kartę (Ctrl+W)",
    sepiaPages: "Sepia dla stron",
    spread: "Dwie strony obok siebie",
    hscroll: "Przewijanie poziome",
    fullscreen: "Pełny ekran",
    present: "Prezentacja",
    presentHint: "Prezentacja: strzałki zmieniają strony, „.” – czarny ekran, „W” – biały, Esc kończy.",
    readAloud: "Czytaj na głos",
    speaking: "Czytanie: strona {p}",
    speakingSel: "Czytanie zaznaczenia",
    pause: "Wstrzymaj",
    resume: "Wznów",
    stop: "Zatrzymaj",
    noVoices: "Brak głosów do czytania w systemie.",
    noText: "Ten dokument nie ma tekstu do przeczytania (to może być skan).",
    snapshot: "Kopiuj obszar jako obraz",
    snapHint: "Zaznacz obszar strony do skopiowania (Esc – anuluj)",
    snapCopied: "Obraz skopiowany do schowka",
    snapFailed: "Nie udało się skopiować obszaru.",
    bookmarkAdd: "Dodaj zakładkę",
    bookmarkRemove: "Usuń zakładkę",
    bookmarks: "Zakładki",
    noBookmarks: "Brak zakładek. Dodaj je klawiszami Ctrl+D albo z menu ⋮.",
    bmAdded: "Dodano zakładkę: strona {p}",
    bmRemoved: "Usunięto zakładkę: strona {p}",
    pageShort: "str. {p}",
    results: "Wyniki wyszukiwania",
    resultsList: "Lista wyników",
    resultsCount: "Znaleziono: {n}",
    noResults: "Nic nie znaleziono.",
    attachments: "Załączniki",
    saveAttachment: "Kliknij, aby zapisać załącznik",
    layers: "Warstwy",
    prevFile: "Poprzedni plik w folderze",
    nextFile: "Następny plik w folderze",
    noNextFile: "To ostatni plik PDF w tym folderze.",
    noPrevFile: "To pierwszy plik PDF w tym folderze.",
    toolUnderline: "Podkreślenie – zaznacz tekst, aby go podkreślić",
    toolUnderlineShort: "Podkreśl",
    toolStrike: "Przekreślenie – zaznacz tekst, aby go przekreślić",
    toolStrikeShort: "Przekreśl",
    toolNote: "Notatka – kliknij na stronie, aby przypiąć notatkę",
    toolNoteShort: "Notatka",
    hintUnderline: "Zaznacz tekst, który chcesz podkreślić",
    hintStrike: "Zaznacz tekst, który chcesz przekreślić",
    hintNote: "Kliknij na stronie, aby przypiąć notatkę",
    noteTitle: "Notatka",
    delete: "Usuń",
    ctxEditNote: "Edytuj notatkę",
    ctxDeleteMark: "Usuń adnotację",
    marksFailed: "Nie udało się zapisać podkreśleń i notatek w pliku.",
    encryptedMarks: "Podkreślenia, przekreślenia i notatki w zaszyfrowanym PDF nie są jeszcze obsługiwane. Zdejmij hasło w edytorze PDF, jeśli masz do tego uprawnienia.",
    ctxCopy: "Kopiuj", ctxCut: "Wytnij", ctxPaste: "Wklej", ctxSelectAll: "Zaznacz wszystko", ctxFind: "Szukaj zaznaczonego tekstu", copied: "Skopiowano do schowka",
  },
  en: {
    savedMarksTitle: "Saved Paker annotations",
    savedMarksHint: "Edit previously saved notes or remove Paker annotations. This starts a new undo history while keeping other unsaved changes. Removing an annotation is not permanent redaction.",
    savedMarksEmpty: "No saved Paker annotations in this file.",
    savedMarksEdit: "Edit",
    savedMarksGo: "Go to page",
    savedMarksDeleteConfirm: "Remove this annotation from the document?",
    savedMarksLocked: "Locked",
    savedMarksChanged: "Annotation changed. Save the document.",

    recoveryTitle: "Recovery copies",
    recoveryEnable: "Automatically create local recovery copies of unsaved changes",
    recoveryPrivacy: "Copies are stored locally by your browser or app without extra encryption. A shared browser profile may have access. Password-protected documents are skipped. Clearing app data may remove copies.",
    recoveryNow: "Create a copy now",
    recoveryOpen: "Recover",
    recoveryDelete: "Delete",
    recoveryCount: "Available copies: {n}",
    recoveryEmpty: "No local recovery copies.",
    recoveryUnavailable: "Local recovery storage is unavailable.",
    recoveryInvalid: "Invalid recovery copy.",
    recoveryTooLarge: "Document exceeds the recovery limit (32 MB).",
    recoveryFull: "Recovery storage is full (8 copies / 96 MB). Delete unused copies.",
    recoverySaved: "Local recovery copy saved.",
    recoveryIgnored: "No unsaved changes, or the document is protected.",
    recoveryBusy: "Wait for the current operation to finish.",
    recoverySuffix: "-recovered",
    recoveryDeleteConfirm: "Delete local copy “{n}”? The original file is unaffected.",
    recoveryLoaded: "Copy recovered. Save it as a new file.",

    marksNotReady: "Wait for the annotation tools to finish loading.",
    toolbarPos: "Toolbar position",
    barTop: "At the top",
    barRight: "On the right",
    barToRight: "Move the toolbar to the right",
    barToTop: "Move the toolbar to the top",
    appName: "PDF Reader by Paker", appShort: "PDF Reader",
    sidebar: "Page thumbnails and outline", open: "Open", save: "Save", saveAs: "Save as…", print: "Print", share: "Share",
    prevPage: "Previous page", nextPage: "Next page", zoomOut: "Zoom out", zoomIn: "Zoom in", zoom: "Zoom",
    zoomAuto: "Automatic", zoomWidth: "Page width", zoomFit: "Whole page", zoomActual: "Actual size",
    find: "Find in document (Ctrl+F)", findPrev: "Previous match", findNext: "Next match", close: "Close",
    findPlaceholder: "Find in document…", matchCase: "Match case", wholeWords: "Whole words", notFound: "Not found",
    matchCount: "{c} of {t}", matchMany: "more than {t}",
    merge: "Combine with other PDFs", mergeHint: "Opens “Print to PDF by Paker”, where you can add more PDF files and pictures.",
    mergeMissing: "Combining files needs the free “Print to PDF by Paker” program. Open the download page?",
    more: "More", toolSelect: "Select text and fill in forms", toolHand: "Pan the page (hand)",
    toolHighlight: "Highlighter – select text to highlight it", toolText: "Add text – click on the page",
    toolDraw: "Freehand drawing", toolImage: "Insert picture", toolSign: "Handwritten signature",
    toolSelectShort: "Select", toolHandShort: "Hand", toolHighlightShort: "Highlight", toolTextShort: "Text", toolDrawShort: "Draw",
    toolImageShort: "Picture", toolSignShort: "Sign", undo: "Undo (Ctrl+Z)", redo: "Redo (Ctrl+Y)",
    hintHighlight: "Select the text you want to highlight", hintText: "Click on the page to type text", hintDraw: "Draw with a finger, pen or mouse",
    size: "Size", thickness: "Thickness",
    pages: "Pages", outline: "Outline", noOutline: "This document has no outline.",
    tagline: "reads every PDF",
    openPdf: "Open a PDF file", dropHint: "or drag a PDF file into this window", dropHere: "Drop the PDF file to open it",
    recent: "Recent files", setDefault: "Set as the default PDF program", loading: "Opening…",
    showMore: "Show more", showLess: "Show less",
    defaultSet: "PDF Reader by Paker is now the default PDF application.", defaultFailed: "Could not set the default PDF application. Check the system settings.",
    rotateLeft: "Rotate view left", rotateRight: "Rotate view right",
    rotate: "Rotate pages", nightPages: "Night mode for pages", properties: "Document properties", closeDoc: "Close document",
    settings: "Settings", about: "About",
    pwdTitle: "Password-protected document", pwdAsk: "Enter the password to open this PDF file.", pwdWrong: "Wrong password. Please try again.",
    defHint: "Windows will ask which app should open PDF files.\n\n1. Choose “PDF Reader by Paker”.\n2. Tick “Always use this app to open .pdf files” (Windows 11: the “Always” button).\n3. Click OK.",
    defMissed: "Almost done. Choose “PDF Reader by Paker” once more and tick “Always use this app to open .pdf files” (Windows 11: the “Always” button). Otherwise Windows opens the program just this once.",
    defNext: "Next",
    cancel: "Cancel", ok: "OK", yes: "Yes", no: "No",
    signTitle: "Handwritten signature", sigDraw: "Draw", sigType: "Type", clear: "Clear", sigTypePh: "Full name",
    sigRemember: "Remember the signature on this device", sigInsert: "Insert signature", sigEmpty: "Sign inside the box first.",
    sigPlaced: "Signature inserted – drag it into place and resize it with the corners.",
    language: "Language", langAuto: "System default", theme: "Theme", themeAuto: "System default", themeLight: "Light", themeDark: "Dark",
    defaultZoom: "Default zoom", rememberPos: "Remember the page and zoom for opened files",
    aboutText: "A free PDF reader from the Paker family of programs. It reads, searches, prints, fills in forms, and lets you highlight, add text and sign documents. Free of charge.",
    aboutLicense: "GNU GPL v3 licence. PDF engine: pdf.js (Mozilla, Apache 2.0 licence).",
    version: "Version {v}",
    saved: "Saved: {n}", saveFailed: "Could not save the file: {e}",
    unsavedTitle: "Unsaved changes", unsavedText: "“{n}” has unsaved changes (annotations, forms or signature). Save them?",
    saveBtn: "Save", discard: "Don't save",
    openFailed: "Could not open the file. It may be damaged or it is not a PDF.",
    printPreparing: "Preparing to print… {p}%", printNotAllowed: "The author of this document does not allow printing.",
    propFile: "File", propSize: "Size", propTitle: "Title", propAuthor: "Author", propSubject: "Subject", propKeywords: "Keywords",
    propCreated: "Created", propModified: "Modified", propCreator: "Application", propProducer: "Produced by", propVersion: "PDF version",
    propPages: "Pages", propPageSize: "Page size", propPath: "Location",
    imageAdded: "Picture inserted – drag it into place.",
    formHint: "This document contains a form – click a field to fill it in.",
    page: "Page",
    updateTitle: "New version: {v}", updateText: "You have version {c}. The new version is ready to download.", later: "Later", download: "Download",
    updateNow: "Update", skipVersion: "Skip this version", updDownloading: "Downloading… {p}%", updCancel: "Cancel",
    updInstalling: "Installing… The program will restart.", updHanded: "Done – finish the installation in the system window.",
    updPermission: "Turn on “Allow from this source” for PDF Reader by Paker, come back and tap “Update” again.",
    updError: "Could not download the update: {e}", upToDate: "You have the latest version ({v}).", upToDateStore: "Updates are installed by Google Play.",
    updFailed: "Could not check for updates (no internet?).", updChecking: "Checking for updates…",
    checkUpdate: "Check for updates", autoUpdate: "Check for updates automatically",
    howTo: "How it works", howToNet: "You need an internet connection to view the guide.",
    github: "Program website", feedback: "Send feedback / report a bug",
    closeTab: "Close tab (Ctrl+W)",
    sepiaPages: "Sepia pages",
    spread: "Two pages side by side",
    hscroll: "Horizontal scrolling",
    fullscreen: "Full screen",
    present: "Presentation",
    presentHint: "Presentation: arrows change pages, “.” – black screen, “W” – white, Esc ends.",
    readAloud: "Read aloud",
    speaking: "Reading: page {p}",
    speakingSel: "Reading the selection",
    pause: "Pause",
    resume: "Resume",
    stop: "Stop",
    noVoices: "No reading voices are available on this system.",
    noText: "This document has no text to read (it may be a scan).",
    snapshot: "Copy area as image",
    snapHint: "Drag over the area to copy (Esc – cancel)",
    snapCopied: "Image copied to the clipboard",
    snapFailed: "Could not copy the area.",
    bookmarkAdd: "Add bookmark",
    bookmarkRemove: "Remove bookmark",
    bookmarks: "Bookmarks",
    noBookmarks: "No bookmarks yet. Add them with Ctrl+D or from the ⋮ menu.",
    bmAdded: "Bookmark added: page {p}",
    bmRemoved: "Bookmark removed: page {p}",
    pageShort: "p. {p}",
    results: "Search results",
    resultsList: "List of results",
    resultsCount: "Found: {n}",
    noResults: "Nothing found.",
    attachments: "Attachments",
    saveAttachment: "Click to save the attachment",
    layers: "Layers",
    prevFile: "Previous file in folder",
    nextFile: "Next file in folder",
    noNextFile: "This is the last PDF file in this folder.",
    noPrevFile: "This is the first PDF file in this folder.",
    toolUnderline: "Underline – select text to underline it",
    toolUnderlineShort: "Underline",
    toolStrike: "Strikethrough – select text to strike it out",
    toolStrikeShort: "Strike",
    toolNote: "Note – click on the page to pin a note",
    toolNoteShort: "Note",
    hintUnderline: "Select the text you want to underline",
    hintStrike: "Select the text you want to strike out",
    hintNote: "Click on the page to pin a note",
    noteTitle: "Note",
    delete: "Delete",
    ctxEditNote: "Edit note",
    ctxDeleteMark: "Delete annotation",
    marksFailed: "Could not save the underlines and notes in the file.",
    encryptedMarks: "Underlines, strikeouts and notes in encrypted PDFs are not yet supported. Remove the password in the PDF editor if you have permission.",
    ctxCopy: "Copy", ctxCut: "Cut", ctxPaste: "Paste", ctxSelectAll: "Select all", ctxFind: "Find selected text", copied: "Copied to clipboard",
  },
};

CODES.forEach((c, i) => { T[c] = Object.fromEntries(Object.entries(MORE).map(([k, v]) => [k, v[i]])); });

// Linux association feedback and explicit view rotation labels.
for (const [code, labels] of Object.entries({
  "de": [
    "PDF Reader by Paker ist jetzt die Standard-PDF-Anwendung.",
    "Die Standard-PDF-Anwendung konnte nicht festgelegt werden. Prüfe die Systemeinstellungen.",
    "Ansicht nach links drehen",
    "Ansicht nach rechts drehen"
  ],
  "fr": [
    "PDF Reader by Paker est désormais le lecteur PDF par défaut.",
    "Impossible de définir le lecteur PDF par défaut. Vérifiez les paramètres système.",
    "Pivoter la vue à gauche",
    "Pivoter la vue à droite"
  ],
  "es": [
    "PDF Reader by Paker es ahora la aplicación PDF predeterminada.",
    "No se pudo configurar la aplicación PDF predeterminada. Comprueba los ajustes del sistema.",
    "Girar vista a la izquierda",
    "Girar vista a la derecha"
  ],
  "it": [
    "PDF Reader by Paker è ora l’app PDF predefinita.",
    "Impossibile impostare l’app PDF predefinita. Controlla le impostazioni di sistema.",
    "Ruota vista a sinistra",
    "Ruota vista a destra"
  ],
  "pt": [
    "PDF Reader by Paker é agora a aplicação PDF predefinida.",
    "Não foi possível definir a aplicação PDF predefinida. Verifique as definições do sistema.",
    "Rodar vista à esquerda",
    "Rodar vista à direita"
  ],
  "nl": [
    "PDF Reader by Paker is nu de standaard PDF-app.",
    "Kan de standaard PDF-app niet instellen. Controleer de systeeminstellingen.",
    "Weergave linksom draaien",
    "Weergave rechtsom draaien"
  ],
  "cs": [
    "PDF Reader by Paker je nyní výchozí aplikací pro PDF.",
    "Výchozí aplikaci PDF nelze nastavit. Zkontrolujte nastavení systému.",
    "Otočit zobrazení doleva",
    "Otočit zobrazení doprava"
  ],
  "sk": [
    "PDF Reader by Paker je teraz predvolenou aplikáciou PDF.",
    "Predvolenú aplikáciu PDF sa nepodarilo nastaviť. Skontrolujte nastavenia systému.",
    "Otočiť zobrazenie doľava",
    "Otočiť zobrazenie doprava"
  ],
  "uk": [
    "PDF Reader by Paker тепер є типовою програмою для PDF.",
    "Не вдалося встановити типову програму PDF. Перевірте налаштування системи.",
    "Повернути вигляд ліворуч",
    "Повернути вигляд праворуч"
  ],
  "ru": [
    "PDF Reader by Paker теперь является приложением PDF по умолчанию.",
    "Не удалось установить приложение PDF по умолчанию. Проверьте настройки системы.",
    "Повернуть вид влево",
    "Повернуть вид вправо"
  ],
  "tr": [
    "PDF Reader by Paker artık varsayılan PDF uygulamasıdır.",
    "Varsayılan PDF uygulaması ayarlanamadı. Sistem ayarlarını kontrol edin.",
    "Görünümü sola döndür",
    "Görünümü sağa döndür"
  ],
  "zh": [
    "PDF Reader by Paker 现为默认 PDF 应用。",
    "无法设置默认 PDF 应用。请检查系统设置。",
    "向左旋转视图",
    "向右旋转视图"
  ]
})) {
  const [defaultSet, defaultFailed, rotateLeft, rotateRight] = labels;
  Object.assign(T[code], { defaultSet, defaultFailed, rotateLeft, rotateRight });
}

for (const [code, values] of Object.entries({
  "pl": [
    "Obróć strony dokumentu",
    "Podaj numery stron lub zakresy, np. 1, 3-5. Zmiana pozostaje niezapisana do czasu zapisania PDF.",
    "Kierunek",
    "W prawo (90°)",
    "W lewo (90°)",
    "Nieprawidłowy zakres stron.",
    "Obrócono strony. Zapisz dokument, aby zachować zmiany.",
    "Nie można bezpiecznie obrócić stron chronionego lub podpisanego PDF. Oryginał pozostaje bez zmian."
  ],
  "en": [
    "Rotate document pages",
    "Enter page numbers or ranges, e.g. 1, 3-5. Changes remain unsaved until you save the PDF.",
    "Direction",
    "Right (90°)",
    "Left (90°)",
    "Invalid page range.",
    "Pages rotated. Save the document to keep changes.",
    "Cannot safely rotate a protected or signed PDF. The original remains unchanged."
  ],
  "de": [
    "Dokumentseiten drehen",
    "Seiten oder Bereiche eingeben, z. B. 1, 3-5. Änderungen erst durch Speichern übernehmen.",
    "Richtung",
    "Rechts (90°)",
    "Links (90°)",
    "Ungültiger Seitenbereich.",
    "Seiten gedreht. Dokument speichern.",
    "Geschützte oder signierte PDFs können nicht sicher gedreht werden. Das Original bleibt unverändert."
  ],
  "fr": [
    "Pivoter les pages du document",
    "Indiquez les pages ou plages, par ex. 1, 3-5. Enregistrez le PDF pour conserver les modifications.",
    "Direction",
    "Droite (90°)",
    "Gauche (90°)",
    "Plage de pages invalide.",
    "Pages pivotées. Enregistrez le document.",
    "Impossible de pivoter un PDF protégé ou signé en toute sécurité. L’original est inchangé."
  ],
  "es": [
    "Girar páginas del documento",
    "Indique páginas o rangos, p. ej. 1, 3-5. Guarde el PDF para conservar los cambios.",
    "Dirección",
    "Derecha (90°)",
    "Izquierda (90°)",
    "Rango de páginas no válido.",
    "Páginas giradas. Guarde el documento.",
    "No se puede girar de forma segura un PDF protegido o firmado. El original no cambia."
  ],
  "it": [
    "Ruota pagine del documento",
    "Indica pagine o intervalli, es. 1, 3-5. Salva il PDF per mantenere le modifiche.",
    "Direzione",
    "Destra (90°)",
    "Sinistra (90°)",
    "Intervallo di pagine non valido.",
    "Pagine ruotate. Salva il documento.",
    "Impossibile ruotare in sicurezza un PDF protetto o firmato. L’originale non cambia."
  ],
  "pt": [
    "Rodar páginas do documento",
    "Indique páginas ou intervalos, ex. 1, 3-5. Guarde o PDF para manter as alterações.",
    "Direção",
    "Direita (90°)",
    "Esquerda (90°)",
    "Intervalo de páginas inválido.",
    "Páginas rodadas. Guarde o documento.",
    "Não é possível rodar com segurança um PDF protegido ou assinado. O original não é alterado."
  ],
  "nl": [
    "Documentpagina’s draaien",
    "Voer pagina’s of bereiken in, bijv. 1, 3-5. Sla de PDF op om wijzigingen te behouden.",
    "Richting",
    "Rechts (90°)",
    "Links (90°)",
    "Ongeldig paginabereik.",
    "Pagina’s gedraaid. Sla het document op.",
    "Een beveiligde of ondertekende PDF kan niet veilig worden gedraaid. Het origineel blijft ongewijzigd."
  ],
  "cs": [
    "Otočit stránky dokumentu",
    "Zadejte stránky nebo rozsahy, např. 1, 3-5. Změny uchová uložení PDF.",
    "Směr",
    "Doprava (90°)",
    "Doleva (90°)",
    "Neplatný rozsah stránek.",
    "Stránky otočeny. Uložte dokument.",
    "Chráněný nebo podepsaný PDF nelze bezpečně otočit. Originál zůstává beze změny."
  ],
  "sk": [
    "Otočiť strany dokumentu",
    "Zadajte strany alebo rozsahy, napr. 1, 3-5. Zmeny uchová uloženie PDF.",
    "Smer",
    "Doprava (90°)",
    "Doľava (90°)",
    "Neplatný rozsah strán.",
    "Strany otočené. Uložte dokument.",
    "Chránený alebo podpísaný PDF nemožno bezpečne otočiť. Originál zostáva nezmenený."
  ],
  "uk": [
    "Повернути сторінки документа",
    "Вкажіть сторінки або діапазони, напр. 1, 3-5. Збережіть PDF, щоб зберегти зміни.",
    "Напрямок",
    "Праворуч (90°)",
    "Ліворуч (90°)",
    "Неправильний діапазон сторінок.",
    "Сторінки повернуто. Збережіть документ.",
    "Неможливо безпечно повернути захищений або підписаний PDF. Оригінал не змінено."
  ],
  "ru": [
    "Повернуть страницы документа",
    "Укажите страницы или диапазоны, напр. 1, 3-5. Сохраните PDF для применения изменений.",
    "Направление",
    "Вправо (90°)",
    "Влево (90°)",
    "Недопустимый диапазон страниц.",
    "Страницы повернуты. Сохраните документ.",
    "Нельзя безопасно повернуть защищённый или подписанный PDF. Оригинал не изменён."
  ],
  "tr": [
    "Belge sayfalarını döndür",
    "Sayfa veya aralık girin, ör. 1, 3-5. Değişiklikler için PDF’yi kaydedin.",
    "Yön",
    "Sağa (90°)",
    "Sola (90°)",
    "Geçersiz sayfa aralığı.",
    "Sayfalar döndürüldü. Belgeyi kaydedin.",
    "Korumalı veya imzalı PDF güvenle döndürülemez. Orijinal değişmez."
  ],
  "zh": [
    "旋转文档页面",
    "输入页码或范围，例如 1, 3-5。保存 PDF 才能保留更改。",
    "方向",
    "向右 (90°)",
    "向左 (90°)",
    "页码范围无效。",
    "页面已旋转，请保存文档。",
    "无法安全旋转受保护或已签名的 PDF。原文件保持不变。"
  ]
})) {
  const [rotationTitle, rotationHint, rotationDirection, rotationRight, rotationLeft, rotationInvalid, rotationStaged, rotationProtected] = values;
  Object.assign(T[code], { rotationTitle, rotationHint, rotationDirection, rotationRight, rotationLeft, rotationInvalid, rotationStaged, rotationProtected });
}

for (const [code, [toolbarLabel, pageNavigation, annotationToolbar]] of Object.entries({
  "en": [
    "Document actions",
    "Page navigation and zoom",
    "Annotation tools"
  ],
  "pl": [
    "Operacje na dokumencie",
    "Nawigacja po stronach i powiększenie",
    "Narzędzia adnotacji"
  ],
  "de": [
    "Dokumentaktionen",
    "Seitennavigation und Zoom",
    "Anmerkungswerkzeuge"
  ],
  "fr": [
    "Actions du document",
    "Navigation des pages et zoom",
    "Outils d’annotation"
  ],
  "es": [
    "Acciones del documento",
    "Navegación por páginas y zoom",
    "Herramientas de anotación"
  ],
  "it": [
    "Azioni del documento",
    "Navigazione delle pagine e zoom",
    "Strumenti di annotazione"
  ],
  "pt": [
    "Ações do documento",
    "Navegação de páginas e zoom",
    "Ferramentas de anotação"
  ],
  "nl": [
    "Documentacties",
    "Paginanavigatie en zoom",
    "Annotatiegereedschap"
  ],
  "cs": [
    "Akce dokumentu",
    "Navigace stránek a přiblížení",
    "Nástroje poznámek"
  ],
  "sk": [
    "Akcie dokumentu",
    "Navigácia strán a priblíženie",
    "Nástroje poznámok"
  ],
  "uk": [
    "Дії з документом",
    "Навігація сторінками та масштаб",
    "Інструменти анотацій"
  ],
  "ru": [
    "Действия с документом",
    "Навигация по страницам и масштаб",
    "Инструменты аннотаций"
  ],
  "tr": [
    "Belge işlemleri",
    "Sayfa gezinme ve yakınlaştırma",
    "Açıklama araçları"
  ],
  "zh": [
    "文档操作",
    "页面导航和缩放",
    "批注工具"
  ]
})) {
  Object.assign(T[code], { toolbarLabel, pageNavigation, annotationToolbar });
}

let lang = "pl";

// Język: wybrany ręcznie, inaczej systemowy, a gdy go nie ma na liście – angielski.
export function detectLang(setting) {
  if (NAMES[setting]) return setting;
  const list = navigator.languages?.length ? navigator.languages : [navigator.language || "en"];
  for (const tag of list) {
    const c = String(tag).toLowerCase().split(/[-_]/)[0];
    if (NAMES[c]) return c;
  }
  return "en";
}

export function setLang(l) {
  lang = T[l] ? l : "en";
  document.documentElement.lang = lang;
}

export function getLang() { return lang; }

export function t(key, args) {
  let s = T[lang][key] ?? T.en[key] ?? key;
  if (args) for (const [k, v] of Object.entries(args)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export function translatePage(root = document) {
  for (const el of root.querySelectorAll("[data-l]")) el.textContent = t(el.dataset.l);
  for (const el of root.querySelectorAll("[data-t]")) {
    el.title = t(el.dataset.t);
    el.setAttribute("aria-label", t(el.dataset.t));
  }
}
