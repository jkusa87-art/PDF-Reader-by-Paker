// PDF Reader by Paker – teksty interfejsu (14 języków)
import { CODES, MORE } from "./i18n-more.js";

export const NAMES = { pl: "Polski", en: "English", de: "Deutsch", fr: "Français", es: "Español", it: "Italiano", pt: "Português", nl: "Nederlands", cs: "Čeština", sk: "Slovenčina", uk: "Українська", ru: "Русский", tr: "Türkçe", zh: "中文" };

const T = {
  pl: {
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
    rotate: "Obróć strony", nightPages: "Tryb nocny dla stron", properties: "Właściwości dokumentu", closeDoc: "Zamknij dokument",
    settings: "Ustawienia", about: "O programie",
    pwdTitle: "Dokument chroniony hasłem", pwdAsk: "Wpisz hasło, aby otworzyć ten plik PDF.", pwdWrong: "Nieprawidłowe hasło. Spróbuj ponownie.",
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
    github: "Strona programu", feedback: "Wyślij opinię / zgłoś błąd",
    ctxCopy: "Kopiuj", ctxCut: "Wytnij", ctxPaste: "Wklej", ctxSelectAll: "Zaznacz wszystko", ctxFind: "Szukaj zaznaczonego tekstu", copied: "Skopiowano do schowka",
  },
  en: {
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
    rotate: "Rotate pages", nightPages: "Night mode for pages", properties: "Document properties", closeDoc: "Close document",
    settings: "Settings", about: "About",
    pwdTitle: "Password-protected document", pwdAsk: "Enter the password to open this PDF file.", pwdWrong: "Wrong password. Please try again.",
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
    github: "Program website", feedback: "Send feedback / report a bug",
    ctxCopy: "Copy", ctxCut: "Cut", ctxPaste: "Paste", ctxSelectAll: "Select all", ctxFind: "Find selected text", copied: "Copied to clipboard",
  },
};

CODES.forEach((c, i) => { T[c] = Object.fromEntries(Object.entries(MORE).map(([k, v]) => [k, v[i]])); });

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
