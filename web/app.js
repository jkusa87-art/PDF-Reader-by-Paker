// PDF Reader by Paker – główna logika przeglądarki (wspólna dla Windows, Linuxa i Androida)
import * as pdfjsLib from "./pdfjs/pdf.min.mjs";
import { t, setLang, detectLang, getLang, translatePage, NAMES } from "./i18n.js";
import { host } from "./bridge.js";
import { askSignature } from "./signature.js";
import { bakeMarkups, screenLines, quadsRect, listSavedMarkups, updateSavedMarkup } from "./markups.js";
import { parsePageSelection, assertRotationEditable, rotateDocumentPages } from "./page-rotation.js";
import { createRecoveryStore, createNativeRecoveryStore, newRecoveryId, recoveryName, recoveryUI } from "./recovery.js";

globalThis.pdfjsLib = pdfjsLib;
const { EventBus, PDFViewer, PDFLinkService, PDFFindController, GenericL10n } = await import("./pdfjs/pdf_viewer.mjs");
const { AnnotationEditorType: ED, AnnotationEditorParamsType: EP, AnnotationMode } = pdfjsLib;

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./pdfjs/pdf.worker.min.mjs", import.meta.url).href;
const BASE = new URL("./pdfjs/", import.meta.url).href;

const $ = id => document.getElementById(id);
const body = document.body;

// ───────── ustawienia ─────────
const settings = Object.assign(
  { lang: "auto", theme: "auto", zoom: "auto", remember: true, night: false, sepia: false, spread: false, hscroll: false, autoUpdate: true, barPos: "top", recovery: false },
  (() => { try { return JSON.parse(localStorage.getItem("paker.reader.settings")) || {}; } catch { return {}; } })()
);
function saveSettings() {
  try { localStorage.setItem("paker.reader.settings", JSON.stringify(settings)); } catch {}
}
function applyTheme() {
  const dark = settings.theme === "dark" || (settings.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
applyTheme();
setLang(detectLang(settings.lang));
translatePage();
for (const [code, name] of Object.entries(NAMES)) $("setLang").add(new Option(name, code));
$("setLang").value = settings.lang;
$("setTheme").value = settings.theme;
$("findInput").placeholder = t("findPlaceholder");
if (settings.night && settings.sepia) settings.sepia = false;
body.classList.toggle("night", !!settings.night);
body.classList.toggle("sepia", !!settings.sepia);
$("nightCheck").classList.toggle("on", !!settings.night);
$("sepiaCheck").classList.toggle("on", !!settings.sepia);
if (host.kind === "android") body.classList.add("android");
if (host.connected) body.classList.add("has-host");

// ───────── przeglądarka pdf.js ─────────
const container = $("viewerContainer");
const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus, externalLinkTarget: 2 /* nowe okno */ });
const findController = new PDFFindController({ eventBus, linkService });
const l10n = new GenericL10n(getLang() === "en" ? "en-us" : getLang());
const pdfViewer = new PDFViewer({
  container,
  viewer: $("viewer"),
  eventBus,
  linkService,
  findController,
  l10n,
  textLayerMode: 1,
  annotationMode: AnnotationMode.ENABLE_FORMS,
  annotationEditorMode: ED.NONE,
  enableHighlightFloatingButton: false,
  annotationEditorHighlightColors: "yellow=#FFFF98,green=#53FFBC,blue=#80EBFF,pink=#FFCBE6,red=#FF4F5F",
  imageResourcesPath: BASE + "images/",
  maxCanvasPixels: 2 ** 25,
});
linkService.setViewer(pdfViewer);

// linki zewnętrzne: przez program-gospodarza (otwiera domyślną przeglądarkę)
document.addEventListener("click", e => {
  const a = e.target.closest("a[href]");
  if (!a) return;
  const href = a.href;
  if (/^(https?|mailto):/i.test(href) && host.connected) {
    e.preventDefault();
    host.send({ cmd: "link", url: href });
  }
}, true);

// ───────── stan dokumentu ─────────
let pdfDoc = null;
let loadingTask = null;
let doc = { name: "", path: "", size: 0, data: null };
let dirty = false;
const desktopRecovery = host.connected && host.kind !== "android";
const recoveryStore = desktopRecovery ? createNativeRecoveryStore(host) : createRecoveryStore("reader");
if (desktopRecovery) {
  settings.recovery = false;
  void recoveryStore.enabled().then(v => { settings.recovery = v; }).catch(e => console.warn(e));
}
let recoveryRunning = false, recoveryLastInput = Date.now();
for (const type of ["pointerdown", "keydown", "input"]) window.addEventListener(type, () => { recoveryLastInput = Date.now(); }, true);
async function removeRecovery(tab) {
  try { if (tab?.recoveryStored) { await recoveryStore.remove(tab.recoveryId); tab.recoveryStored = false; } }
  catch (e) { console.warn(e); toast(t("recoveryUnavailable"), 6000); }
}
async function storeRecovery(tab, bytes, manual = false) {
  if (!settings.recovery || !tab?.recoveryAllowed || !bytes?.length) return false;
  tab.lastRecovery = Date.now();
  try {
    await recoveryStore.put(tab.recoveryId ||= newRecoveryId(), tab.name, bytes);
    tab.recoveryStored = true;
    if (manual) toast(t("recoverySaved"));
    return true;
  } catch (e) { console.warn(e); toast(t(e.code || "recoveryUnavailable"), 6000); return false; }
}
async function backupRecovery(manual = false) {
  if (!settings.recovery || !dirty || !pdfDoc || !activeTab?.recoveryAllowed) {
    if (manual) toast(t("recoveryIgnored")); return false;
  }
  if (saving || switching || recoveryRunning || document.querySelector("dialog[open]")) {
    if (manual) toast(t("recoveryBusy")); return false;
  }
  // Nie przerywaj pisania/rysowania na potrzeby kopii w tle.
  if (!manual && (Date.now() - recoveryLastInput < 5000 || Date.now() - (activeTab.lastRecovery || 0) < 30000 ||
    document.activeElement?.closest?.("input,textarea,[contenteditable=true]"))) return false;
  const owner = activeTab;
  owner.lastRecovery = Date.now();
  recoveryRunning = true; saving = true; body.inert = true;
  try {
    const bytes = await documentBytes();
    if (owner !== activeTab || !dirty) return false;
    return await storeRecovery(owner, bytes, manual);
  } finally { recoveryRunning = false; saving = false; body.inert = false; }
}
const recoveryPanel = recoveryUI({
  store: recoveryStore, t, toast, enabled: () => !!settings.recovery,
  toggle: async v => { settings.recovery = desktopRecovery ? await recoveryStore.setEnabled(v) : v; saveSettings(); },
  backup: () => backupRecovery(true),
  restore: async rec => {
    await openData({ name: recoveryName(rec.name, t("recoverySuffix")), data: rec.bytes, recovered: true });
    if (activeTab?.recovered) toast(t("recoveryLoaded"), 6000);
  },
  confirmDelete: async n => await confirmBox(t("recoveryTitle"), t("recoveryDeleteConfirm", { n }), [
    { value: "cancel", label: t("cancel") }, { value: "ok", label: t("recoveryDelete"), primary: true },
  ]) === "ok",
});
setInterval(() => { if (settings.recovery) void backupRecovery(); }, 15000);

// karty: kilka otwartych dokumentów w jednym oknie
let tabs = [];            // { id, name, path, data, dirty, pos, password }
let activeTab = null;
let tabSeq = 0;
let switching = false;
let restoring = 0;           // wracają karty sprzed aktualizacji
let customMarksAllowed = false;
let markups = [];         // podkreślenia, przekreślenia i notatki bieżącego dokumentu (jeszcze nie w pliku)
let pendingPos = null;    // położenie do odtworzenia po przełączeniu karty
let textCache = new Map();
let hostInfo = { platform: host.kind, version: "", merge: false, recent: [], canSetDefault: false, repo: "jkusa87-art/PDF-Reader-by-Paker" };

function openLink(url) {
  if (host.connected) host.send({ cmd: "link", url });
  else window.open(url, "_blank", "noopener");
}
const repoUrl = () => "https://github.com/" + hostInfo.repo;
// Uwagi trafiają na skrzynkę pakersoft@gmail.com przez Centrum zgłoszeń PakerSoft (nigdy publicznie na GitHuba).
function feedbackUrl() {
  const p = new URLSearchParams({ app: "pdf-reader", lang: getLang() });
  if (hostInfo.version) p.set("version", hostInfo.version);
  const platform = !host.connected ? "Web" : host.kind === "android" ? "Android" : "";
  if (platform) p.set("platform", platform);
  return "https://pakersoft.com/feedback/index.html#" + p;
}
function go(what) {
  if (what === "github") openLink("https://jkusa87-art.github.io/");
  else if (what === "feedback") openLink(feedbackUrl());
  else if (what === "checkUpdate") checkUpdate();
  else if (what === "guide") howTo();
}
/** Instrukcja „Jak to działa”: wspólna dla strony i programu (pakersoft.com/pomoc). */
function howTo() {
  if (!navigator.onLine) return toast(t("howToNet"), 5000);
  const g = pdfDoc ? 1 : 0;
  const url = `https://pakersoft.com/pomoc/?app=pdf-reader&embed=1&g=${g}&lang=${getLang()}&theme=${document.documentElement.dataset.theme}`;
  const dlg = document.createElement("dialog"), head = document.createElement("div"), h = document.createElement("h3"), x = document.createElement("button"), f = document.createElement("iframe");
  dlg.className = "dlg guide"; head.className = "guide-head"; h.textContent = f.title = t("howTo"); f.src = url;
  x.className = "icon"; x.title = t("close"); x.setAttribute("aria-label", t("close")); x.innerHTML = '<svg><use href="#i-close"/></svg>'; x.onclick = () => dlg.close();
  head.append(h, x); dlg.append(head, f); dlg.addEventListener("close", () => dlg.remove()); body.append(dlg); dlg.showModal();
}
window.PakerGuide = howTo; // pozycja w menu ustawień
document.addEventListener("click", e => {
  const b = e.target.closest("[data-go]");
  if (b) { e.preventDefault(); go(b.dataset.go); }
});

function anyDirty() { return dirty || tabs.some(x => x !== activeTab && x.dirty); }
function syncHostDirty() { host.send({ cmd: "dirty", value: anyDirty() }); }
function setDirty(v, force = false) {
  if (dirty === v && !force) return;
  dirty = v;
  $("dirtyDot").hidden = !v;
  syncHostDirty();
  updateTitle();
}
function updateTitle() {
  const name = doc.name || "";
  if (activeTab && name) { activeTab.name = name; activeTab.path = doc.path; }
  renderTabs();
  $("docTitle").textContent = name;
  const title = (dirty ? "• " : "") + (name ? name + " – " : "") + t("appName");
  document.title = title;
  host.send({ cmd: "title", title });
}

function toast(msg, ms = 3200) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, ms);
}

function confirmBox(title, text, buttons) {
  return new Promise(resolve => {
    const dlg = $("dlgConfirm");
    $("confirmTitle").textContent = title;
    $("confirmText").textContent = text;
    const box = $("confirmButtons");
    box.textContent = "";
    for (const b of buttons) {
      const el = document.createElement("button");
      el.value = b.value;
      el.textContent = b.label;
      if (b.primary) el.className = "primary";
      if (b.danger) el.className = "danger";
      box.append(el);
    }
    dlg.returnValue = "cancel";
    dlg.addEventListener("close", () => resolve(dlg.returnValue || "cancel"), { once: true });
    dlg.showModal();
  });
}

/** Pyta o niezapisane zmiany. Zwraca true, jeśli można kontynuować. */
async function confirmDiscard() {
  if (!pdfDoc || !dirty) return true;
  const r = await confirmBox(t("unsavedTitle"), t("unsavedText", { n: doc.name }), [
    { value: "cancel", label: t("cancel") },
    { value: "discard", label: t("discard") },
    { value: "save", label: t("saveBtn"), primary: true },
  ]);
  if (r === "discard") return true;
  if (r === "save") return await save(false);
  return false;
}

// ───────── otwieranie ─────────
const DOC_OPTS = {
  cMapUrl: BASE + "cmaps/",
  cMapPacked: true,
  standardFontDataUrl: BASE + "standard_fonts/",
  wasmUrl: BASE + "wasm/",
  iccUrl: BASE + "iccs/",
  isEvalSupported: false,
  enableXfa: true,
};

/** Otwiera plik: w nowej karcie (replace – w miejscu bieżącego dokumentu). */
async function openData({ name, path = "", data, replace = false, recovered = false }) {
  while (recoveryRunning || restoring) await new Promise(r => setTimeout(r, 50));
  if (saving) return;
  // kilka plików naraz – po kolei
  for (let i = 0; switching && i < 200; i++) await new Promise(r => setTimeout(r, 50));
  // ten sam plik jest już otwarty – przejdź do jego karty
  if (path) {
    const same = tabs.find(x => x.path === path);
    if (same) { if (same !== activeTab) await switchTab(same); return; }
  }
  const prev = activeTab;
  if (pdfDoc && prev) {
    if (replace) {
      if (!(await confirmDiscard())) return;
      if (dirty) await removeRecovery(prev);
      rememberPosition();
    } else if (!(await stashActive())) return;
  }
  const tab = { id: ++tabSeq, name: name || "dokument.pdf", path: recovered ? "" : path, data, dirty: recovered, recovered, recoveryId: newRecoveryId(), pos: null };
  if (replace && prev && tabs.includes(prev)) tabs[tabs.indexOf(prev)] = tab; else tabs.push(tab);
  activeTab = tab;
  const ok = await loadDoc(tab);
  if (!ok) {
    tabs.splice(tabs.indexOf(tab), 1);
    activeTab = null;
    const back = prev && tabs.includes(prev) ? prev : tabs[tabs.length - 1];
    if (back) { activeTab = back; await loadDoc(back); } else showNoDoc();
  }
  renderTabs();
}

/** Wczytuje kartę do przeglądarki. Zwraca false, gdy pliku nie da się otworzyć. */
async function loadDoc(tab) {
  switching = true;
  await unloadViewer();
  $("loading").hidden = false;
  doc = { name: tab.name, path: tab.path, size: tab.data.length, data: tab.data.slice() };
  pendingPos = tab.pos;
  try {
    loadingTask = pdfjsLib.getDocument({ data: tab.data.slice(), ...DOC_OPTS });
    loadingTask.onPassword = (update, reason) => {
      if (tab.password && reason === pdfjsLib.PasswordResponses.NEED_PASSWORD) return update(tab.password);
      askPassword(pw => { tab.password = pw; update(pw); }, reason);
    };
    const pdf = await loadingTask.promise;
    pdfDoc = pdf;
    // getPermissions() zwraca tablicę również przy szyfrowaniu bez pytania o hasło.
    // Przy błędzie odczytu uprawnień nie próbujemy przepisywać PDF przez pdf-lib.
    customMarksAllowed = !tab.password && await pdf.getPermissions().then(p => p === null, () => false);
    tab.recoveryAllowed = customMarksAllowed;
    pdf.annotationStorage.onSetModified = () => setDirty(true);
    // Serializacja może zresetować flagę PDF.js; tylko potwierdzony zapis czyści naszą flagę.
    pdf.annotationStorage.onResetModified = () => {};
    body.classList.remove("no-doc");
    pdfViewer.setDocument(pdf);
    linkService.setDocument(pdf);
    setDirty(!!tab.dirty, true);
    updateTitle();
    $("pageCount").textContent = "/ " + pdf.numPages;
    $("pageNumber").value = 1;
    buildThumbs();
    buildOutline();
    resetToolUI();
    container.focus();
    pdf.getFieldObjects?.().then(f => { if (f && Object.keys(f).length && !tab.formHinted) { tab.formHinted = true; toast(t("formHint"), 4500); } }).catch(() => {});
    return true;
  } catch (err) {
    if (err?.name !== "PasswordCancel") {
      console.error(err);
      toast(t("openFailed"), 5000);
    }
    await unloadViewer();
    return false;
  } finally {
    switching = false;
    $("loading").hidden = true;
    body.classList.remove("starting");
  }
}

/** Zapamiętuje stan bieżącej karty (z niezapisanymi zmianami) przed przejściem do innej. */
async function stashActive() {
  const tab = activeTab;
  if (!tab || !pdfDoc) return true;
  rememberPosition();
  tab.name = doc.name;
  tab.path = doc.path;
  tab.pos = currentPos();
  if (dirty) {
    const bytes = await documentBytes();
    if (!bytes) return false;
    tab.data = bytes;
    tab.dirty = true;
    if (settings.recovery) await storeRecovery(tab, bytes);
  } else {
    tab.data = doc.data || tab.data;
    tab.dirty = false;
  }
  return true;
}
function currentPos() {
  if (pendingPos) return pendingPos; // karta jeszcze nie zdążyła wrócić na swoje miejsce
  return { page: pdfViewer.currentPageNumber, scale: pdfViewer.currentScaleValue, rotation: pdfViewer.pagesRotation, top: container.scrollTop, left: container.scrollLeft };
}

async function switchTab(tab, skipStash = false) {
  if (!tab || tab === activeTab || switching || saving) return;
  if (!skipStash && !(await stashActive())) return;
  activeTab = tab;
  const ok = await loadDoc(tab);
  if (!ok) {
    tabs.splice(tabs.indexOf(tab), 1);
    activeTab = null;
    const next = tabs[tabs.length - 1];
    if (next) { activeTab = next; await loadDoc(next); } else showNoDoc();
  }
  renderTabs();
  syncHostDirty();
}

async function closeTab(tab) {
  if (tab !== activeTab) {
    if (!tab.dirty) { tabs.splice(tabs.indexOf(tab), 1); renderTabs(); syncHostDirty(); return; }
    await switchTab(tab);
    if (tab !== activeTab) return;
  }
  await closeDocument();
}

function cycleTab(step) {
  if (tabs.length < 2 || !activeTab) return;
  const i = (tabs.indexOf(activeTab) + step + tabs.length) % tabs.length;
  switchTab(tabs[i]);
}

function renderTabs() {
  const bar = $("tabbar");
  if (!bar) return;
  bar.hidden = tabs.length < 2;
  body.classList.toggle("has-tabs", tabs.length > 1);
  bar.textContent = "";
  if (tabs.length < 2) return;
  for (const tb of tabs) {
    const el = document.createElement("div");
    el.className = "doctab" + (tb === activeTab ? " active" : "");
    el.title = tb.path || tb.name;
    const isDirty = tb === activeTab ? dirty : tb.dirty;
    el.innerHTML = `<span class="nm"></span>${isDirty ? '<i class="dot"></i>' : ""}<button class="x"><svg><use href="#i-close"/></svg></button>`;
    el.querySelector(".nm").textContent = tb.name;
    el.querySelector(".x").title = t("closeTab");
    el.addEventListener("click", e => { if (!e.target.closest(".x")) switchTab(tb); });
    el.addEventListener("auxclick", e => { if (e.button === 1) { e.preventDefault(); closeTab(tb); } });
    el.querySelector(".x").addEventListener("click", e => { e.stopPropagation(); closeTab(tb); });
    bar.append(el);
  }
  bar.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** Przy zamykaniu okna: pyta o każdą kartę z niezapisanymi zmianami. */
async function confirmAll() {
  if (saving) return false;
  const discarded = [];
  for (const tb of [...tabs]) {
    const d = tb === activeTab ? dirty : tb.dirty;
    if (!d) continue;
    if (tb !== activeTab) await switchTab(tb);
    if (tb !== activeTab || !(await confirmDiscard())) return false;
    if (dirty) discarded.push(tb);
  }
  for (const tb of discarded) await removeRecovery(tb);
  return true;
}

function askPassword(update, reason) {
  const dlg = $("dlgPassword");
  $("pwdMsg").textContent = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD ? t("pwdWrong") : t("pwdAsk");
  $("pwdInput").value = "";
  $("loading").hidden = true;
  dlg.returnValue = "";
  dlg.addEventListener("close", () => {
    if (dlg.returnValue === "ok") {
      $("loading").hidden = false;
      update($("pwdInput").value);
    } else {
      const e = new Error("cancel");
      e.name = "PasswordCancel";
      loadingTask?.destroy();
    }
  }, { once: true });
  dlg.showModal();
}

async function closeDocument(silent = false) {
  if (saving) return false;
  if (!silent && !(await confirmDiscard())) return false;
  if (!silent && dirty) await removeRecovery(activeTab);
  rememberPosition();
  const idx = tabs.indexOf(activeTab);
  if (idx >= 0) tabs.splice(idx, 1);
  activeTab = null;
  await unloadViewer();
  const next = tabs[Math.min(Math.max(idx, 0), tabs.length - 1)];
  if (next) { activeTab = next; if (!(await loadDoc(next))) return closeDocument(true); }
  else showNoDoc();
  renderTabs();
  syncHostDirty();
  return true;
}

/** Czyści przeglądarkę (bez ruszania kart). */
async function unloadViewer() {
  stopSpeak();
  exitSnap();
  if (loadingTask) { try { await loadingTask.destroy(); } catch {} loadingTask = null; }
  pdfDoc = null;
  pdfViewer.setDocument(null);
  linkService.setDocument(null);
  markups = [];
  customMarksAllowed = false;
  uiManager = null;
  $("btnUndo").disabled = $("btnRedo").disabled = true;
  textCache = new Map();
  $("thumbs").textContent = "";
  $("outline").textContent = "";
  for (const id of ["bookmarks", "results", "attach", "layers"]) $(id).textContent = "";
  for (const id of ["results", "attach", "layers"]) sideTabVisible(id, false);
  doc = { name: "", path: "", size: 0, data: null };
  $("findbar").hidden = true;
  body.classList.remove("finding", "tool-opts", "tool-note");
  $("toolOptions").hidden = true;
}

function showNoDoc() {
  if (presenting) stopPresentation();
  body.classList.add("no-doc");
  setDirty(false, true);
  updateTitle();
}

function openFileDialog() {
  if (host.connected) host.send({ cmd: "open" });
  else $("fileInput").click();
}
$("fileInput").addEventListener("change", async e => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) openData({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
});

// przeciąganie pliku do okna
let dragDepth = 0;
window.addEventListener("dragenter", e => {
  if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
  e.preventDefault();
  dragDepth++;
  $("dropOverlay").hidden = false;
});
window.addEventListener("dragover", e => { if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); });
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("dropOverlay").hidden = true; } });
window.addEventListener("drop", async e => {
  dragDepth = 0;
  $("dropOverlay").hidden = true;
  const f = [...(e.dataTransfer?.files || [])].find(f => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
  if (!f) return;
  e.preventDefault();
  // w Photino/WebView2 program zna pełną ścieżkę – wtedy niech sam otworzy plik
  if (host.connected && f.path) return host.send({ cmd: "openRecent", path: f.path });
  openData({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
});

// ───────── zapis ─────────
/** Kończy rozpoczęte rysowanie/pisanie, żeby trafiło do zapisu i wydruku. */
function commitEdits() {
  if (!uiManager || !pdfDoc) return;
  try {
    uiManager.commitOrRemove();
    for (let i = 0; i < pdfDoc.numPages; i++) uiManager.getLayer(i)?.endDrawingSession(false);
  } catch (e) { console.warn(e); }
}

async function documentBytes() {
  commitEdits();
  const wasDirty = dirty || pdfDoc.annotationStorage.size > 0 || markups.length > 0;
  try {
    let bytes = doc.data ? doc.data.slice() : await pdfDoc.getData();
    if (dirty || pdfDoc.annotationStorage.size > 0) {
      bytes = await pdfDoc.saveDocument();
      if (!bytes?.length) throw new Error(t("saveFailed", { e: "PDF" }));
    }
    if (markups.length) bytes = await bakeMarkups(bytes, markups);
    return bytes;
  } catch (e) {
    console.error(e);
    toast(e.code === "PAKER_ENCRYPTED_MARKUPS" ? t("encryptedMarks") : t("saveFailed", { e: e.message || e }), 8000);
    return null;
  } finally {
    // pdf.js może wyczyścić flagę zmian podczas serializacji. Stan jest czysty
    // dopiero po potwierdzonym zapisie (lub odrzuceniu zmian przez użytkownika).
    if (wasDirty) setDirty(true, true);
  }
}

let saveResolve = null, saving = false;
async function save(saveAs) {
  if (!pdfDoc || saving || switching) return false;
  saving = true;
  body.inert = true;
  try {
    const bytes = await documentBytes();
    if (!bytes) return false;
    if (!host.connected) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      a.download = doc.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } else {
      const result = new Promise(r => { saveResolve = r; });
      await host.sendWithBlob({ cmd: "save", name: doc.name, path: doc.path, saveAs: !!saveAs || !doc.path }, bytes);
      if (!(await result)) return false;
    }
    if (host.connected) await removeRecovery(activeTab);
    await afterSaved(bytes);
    return true;
  } catch (e) {
    console.error(e);
    toast(t("saveFailed", { e: e.message || e }), 6000);
    return false;
  } finally { body.inert = false; saving = false; saveResolve = null; }
}
async function afterSaved(bytes) {
  doc.data = bytes.slice();
  const hadEdits = dirty || markups.length || pdfDoc?.annotationStorage.size;
  if (activeTab) {
    activeTab.data = bytes.slice();
    activeTab.dirty = false;
    activeTab.pos = currentPos();
  }
  markups = [];
  pdfDoc?.annotationStorage.resetModified();
  setDirty(false);
  // Kolejny zapis musi pochodzić z ostatniego zapisanego dokumentu.
  if (hadEdits && activeTab) await loadDoc(activeTab);
}
host.on("saved", m => {
  if (m.name) doc.name = m.name;
  if (m.path) doc.path = m.path;
  updateTitle();
  toast(t("saved", { n: doc.name }));
  saveResolve?.(true); saveResolve = null;
});
host.on("saveCancelled", () => { saveResolve?.(false); saveResolve = null; });
host.on("error", m => {
  toast(t("saveFailed", { e: m.message || "?" }), 6000);
  saveResolve?.(false); saveResolve = null;
});

// ───────── druk ─────────
async function print() {
  if (!pdfDoc) return;
  if (pdfViewer.printingAllowed === false) return toast(t("printNotAllowed"), 5000);
  if (host.kind === "android") {
    // Android WebView nie drukuje – drukuje system z pliku PDF (z adnotacjami)
    const bytes = await documentBytes();
    if (!bytes) return;
    return host.sendWithBlob({ cmd: "print", name: doc.name }, bytes);
  }
  commitEdits();
  const pc = $("printContainer");
  pc.textContent = "";
  const storage = pdfDoc.annotationStorage;
  const printStorage = storage.print ?? storage;
  $("loading").hidden = false;
  const label = $("loading").querySelector("span");
  // z podkreśleniami i notatkami drukujemy kopię pliku, w której już są
  let src = pdfDoc, tmp = null;
  if (markups.length) {
    const bytes = await documentBytes();
    if (!bytes) { $("loading").hidden = true; return; }
    try { tmp = await pdfjsLib.getDocument({ data: bytes, password: activeTab?.password, ...DOC_OPTS }).promise; src = tmp; }
    catch (e) { console.warn(e); $("loading").hidden = true; toast(t("saveFailed", { e: e.message || e }), 6000); return; }
  }
  try {
    for (let i = 1; i <= src.numPages; i++) {
      label.textContent = t("printPreparing", { p: Math.round((i - 1) / src.numPages * 100) });
      const page = await src.getPage(i);
      const vp = page.getViewport({ scale: 150 / 72, rotation: (page.rotate + pdfViewer.pagesRotation) % 360 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvas, canvasContext: ctx, viewport: vp, intent: "print",
        ...(tmp ? { annotationMode: AnnotationMode.ENABLE } : { annotationMode: AnnotationMode.ENABLE_STORAGE, printAnnotationStorage: printStorage }),
      }).promise;
      const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.92));
      const img = new Image();
      img.src = URL.createObjectURL(blob);
      await img.decode().catch(() => {});
      const wrap = document.createElement("div");
      wrap.append(img);
      pc.append(wrap);
    }
  } finally {
    tmp?.destroy();
    $("loading").hidden = true;
    label.textContent = t("loading");
  }
  window.print();
  setTimeout(() => {
    for (const img of pc.querySelectorAll("img")) URL.revokeObjectURL(img.src);
    pc.textContent = "";
  }, 1000);
}

// ───────── łączenie przez Print to PDF by Paker ─────────
async function merge() {
  if (!pdfDoc) return;
  if (!hostInfo.merge) {
    const r = await confirmBox(t("merge"), t("mergeMissing"), [{ value: "no", label: t("no") }, { value: "yes", label: t("yes"), primary: true }]);
    if (r === "yes") openLink("https://github.com/jkusa87-art/Print-to-PDF-by-Paker/releases/latest");
    return;
  }
  if (dirty || !doc.path) {
    const bytes = await documentBytes();
    if (!bytes) return;
    await host.sendWithBlob({ cmd: "merge", name: doc.name }, bytes);
  } else {
    host.send({ cmd: "merge", name: doc.name, path: doc.path });
  }
  toast(t("mergeHint"), 4500);
}

// ───────── nawigacja i powiększenie ─────────
eventBus.on("pagesinit", () => {
  const fromTab = pendingPos;
  pendingPos = null;
  const pos = fromTab || recallPosition();
  applyView();
  pdfViewer.currentScaleValue = pos?.scale || settings.zoom || "auto";
  if (pos?.rotation) pdfViewer.pagesRotation = pos.rotation;
  if (pos?.page > 1) pdfViewer.currentPageNumber = Math.min(pos.page, pdfDoc.numPages);
  if (fromTab?.top != null) requestAnimationFrame(() => { container.scrollTop = fromTab.top; container.scrollLeft = fromTab.left; });
  renderBookmarks();
  loadAttachments();
  loadLayers();
});
eventBus.on("pagechanging", ({ pageNumber }) => {
  $("pageNumber").value = pageNumber;
  $("btnPrev").disabled = pageNumber <= 1;
  $("btnNext").disabled = pageNumber >= (pdfDoc?.numPages || 1);
  markThumb(pageNumber);
  markBookmark(pageNumber);
});
eventBus.on("scalechanging", ({ scale, presetValue }) => {
  const sel = $("scaleSelect");
  const opt = [...sel.options].find(o => o.value === (presetValue || String(scale)));
  const custom = $("customScale");
  if (opt && opt !== custom) { custom.hidden = true; sel.value = opt.value; }
  else { custom.hidden = false; custom.textContent = Math.round(scale * 100) + "%"; sel.value = "custom"; }
});
$("pageNumber").addEventListener("change", e => {
  const n = parseInt(e.target.value, 10);
  if (n >= 1 && n <= pdfDoc.numPages) pdfViewer.currentPageNumber = n;
  else e.target.value = pdfViewer.currentPageNumber;
});
$("pageNumber").addEventListener("focus", e => e.target.select());
$("btnPrev").onclick = () => pdfViewer.previousPage();
$("btnNext").onclick = () => pdfViewer.nextPage();
$("btnZoomIn").onclick = () => pdfViewer.increaseScale();
$("btnZoomOut").onclick = () => pdfViewer.decreaseScale();
$("scaleSelect").addEventListener("change", e => { if (e.target.value !== "custom") pdfViewer.currentScaleValue = e.target.value; });

// Ctrl + kółko = powiększenie
container.addEventListener("wheel", e => {
  if (!pdfDoc || !(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  if (e.deltaY < 0) pdfViewer.increaseScale({ drawingDelay: 300 }); else pdfViewer.decreaseScale({ drawingDelay: 300 });
}, { passive: false });

// powiększanie dwoma palcami (telefon, ekran dotykowy)
const touches = new Map();
let pinch = null;
container.addEventListener("pointerdown", e => {
  if (e.pointerType !== "touch") return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2 && pdfDoc) {
    const [a, b] = [...touches.values()];
    pinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]), s0: pdfViewer.currentScale, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 };
  }
});
container.addEventListener("pointermove", e => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && touches.size === 2) {
    const [a, b] = [...touches.values()];
    const ratio = Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d0;
    $("viewer").style.transformOrigin = `${pinch.cx - container.getBoundingClientRect().left + container.scrollLeft}px ${pinch.cy - container.getBoundingClientRect().top + container.scrollTop}px`;
    $("viewer").style.transform = `scale(${ratio})`;
    pinch.ratio = ratio;
  }
});
const endTouch = e => {
  touches.delete(e.pointerId);
  if (pinch && touches.size < 2) {
    const ratio = pinch.ratio || 1;
    $("viewer").style.transform = "";
    if (Math.abs(ratio - 1) > 0.03) {
      const next = Math.min(10, Math.max(0.25, pinch.s0 * ratio));
      pdfViewer.currentScale = next;
    }
    pinch = null;
  }
};
container.addEventListener("pointerup", endTouch);
container.addEventListener("pointercancel", endTouch);
container.addEventListener("touchmove", e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

// pamiętanie strony i powiększenia
function posKey() { return pdfDoc?.fingerprints?.[0] ? "paker.pos." + pdfDoc.fingerprints[0] : null; }
function rememberPosition() {
  const k = posKey();
  if (!k || !settings.remember) return;
  try {
    localStorage.setItem(k, JSON.stringify({ page: pdfViewer.currentPageNumber, scale: pdfViewer.currentScaleValue, rotation: pdfViewer.pagesRotation }));
  } catch {}
}
function recallPosition() {
  const k = posKey();
  if (!k || !settings.remember) return null;
  try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
}
window.addEventListener("pagehide", rememberPosition);
document.addEventListener("visibilitychange", () => { if (document.hidden) rememberPosition(); });

// ───────── miniatury i spis treści ─────────
let thumbObserver = null;
function buildThumbs() {
  const box = $("thumbs");
  box.textContent = "";
  thumbObserver?.disconnect();
  thumbObserver = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) renderThumb(en.target);
  }, { root: box, rootMargin: "300px" });
  const pdf = pdfDoc;
  pdf.getPage(1).then(p1 => {
    const vp = p1.getViewport({ scale: 1 });
    const w = 140, h = Math.round(w * vp.height / vp.width);
    for (let i = 1; i <= pdf.numPages; i++) {
      const el = document.createElement("div");
      el.className = "thumb" + (i === 1 ? " cur" : "");
      el.dataset.page = i;
      el.innerHTML = `<div class="ph" style="width:${w}px;height:${h}px"></div><div>${i}</div>`;
      el.onclick = () => {
        pdfViewer.currentPageNumber = i;
        if (matchMedia("(max-width: 900px)").matches) $("sidebar").hidden = true;
      };
      box.append(el);
      thumbObserver.observe(el);
    }
  });
}
async function renderThumb(el) {
  if (el.dataset.done || !pdfDoc) return;
  el.dataset.done = "1";
  thumbObserver.unobserve(el);
  const page = await pdfDoc.getPage(+el.dataset.page);
  const vp0 = page.getViewport({ scale: 1, rotation: (page.rotate + pdfViewer.pagesRotation) % 360 });
  const scale = 140 / vp0.width * (window.devicePixelRatio || 1);
  const vp = page.getViewport({ scale, rotation: (page.rotate + pdfViewer.pagesRotation) % 360 });
  const c = document.createElement("canvas");
  c.width = Math.floor(vp.width);
  c.height = Math.floor(vp.height);
  c.style.width = "140px";
  await page.render({ canvas: c, canvasContext: c.getContext("2d"), viewport: vp }).promise.catch(() => {});
  el.querySelector(".ph")?.replaceWith(c);
}
function markThumb(n) {
  const box = $("thumbs");
  box.querySelector(".thumb.cur")?.classList.remove("cur");
  const el = box.querySelector(`.thumb[data-page="${n}"]`);
  if (!el) return;
  el.classList.add("cur");
  if (!$("sidebar").hidden) el.scrollIntoView({ block: "nearest" });
}
eventBus.on("rotationchanging", () => { if (pdfDoc) buildThumbs(); });

async function buildOutline() {
  const box = $("outline");
  box.textContent = "";
  const outline = await pdfDoc.getOutline().catch(() => null);
  if (!outline?.length) {
    box.innerHTML = `<div class="empty"></div>`;
    box.firstChild.textContent = t("noOutline");
    return;
  }
  const build = items => {
    const ul = document.createElement("ul");
    for (const it of items) {
      const li = document.createElement("li");
      const row = document.createElement("div");
      const tw = document.createElement("button");
      tw.className = "tw";
      const a = document.createElement("a");
      a.href = "#";
      a.textContent = it.title;
      if (it.bold) a.style.fontWeight = "700";
      if (it.italic) a.style.fontStyle = "italic";
      a.onclick = e => {
        e.preventDefault();
        if (it.dest) linkService.goToDestination(it.dest);
        else if (it.url) host.connected ? host.send({ cmd: "link", url: it.url }) : window.open(it.url);
        if (matchMedia("(max-width: 900px)").matches) $("sidebar").hidden = true;
      };
      row.append(tw, a);
      li.append(row);
      if (it.items?.length) {
        const sub = build(it.items);
        sub.hidden = true;
        tw.textContent = "▶";
        tw.onclick = () => { sub.hidden = !sub.hidden; tw.textContent = sub.hidden ? "▶" : "▼"; };
        li.append(sub);
      }
      ul.append(li);
    }
    return ul;
  };
  box.append(build(outline));
}

$("btnSidebar").onclick = () => { $("sidebar").hidden = !$("sidebar").hidden; $("btnSidebar").classList.toggle("on", !$("sidebar").hidden); };
const SIDE = { thumbs: "pages", outline: "outline", bookmarks: "bookmarks", results: "results", attach: "attachments", layers: "layers" };
function sideTab(name) {
  for (const b of document.querySelectorAll("#sidebar .tab[data-side]")) b.classList.toggle("active", b.dataset.side === name);
  for (const k of Object.keys(SIDE)) $(k).hidden = k !== name;
  $("sideTitle").textContent = t(SIDE[name]);
}
for (const b of document.querySelectorAll("#sidebar .tab[data-side]")) b.addEventListener("click", () => sideTab(b.dataset.side));
function showSidebar(name) {
  $("sidebar").hidden = false;
  $("btnSidebar").classList.add("on");
  if (name) sideTab(name);
}
function sideTabVisible(name, on) {
  const b = document.querySelector(`#sidebar .tab[data-side="${name}"]`);
  if (!b) return;
  b.hidden = !on;
  if (!on && b.classList.contains("active")) sideTab("thumbs");
}
sideTab("thumbs");

// ───────── szukanie ─────────
function openFind() {
  $("findbar").hidden = false;
  body.classList.add("finding");
  $("btnFind").classList.add("on");
  const sel = window.getSelection()?.toString().trim();
  if (sel && sel.length < 100) $("findInput").value = sel;
  $("findInput").focus();
  $("findInput").select();
  if ($("findInput").value) doFind("");
}
function closeFind() {
  $("findbar").hidden = true;
  body.classList.remove("finding");
  $("btnFind").classList.remove("on");
  eventBus.dispatch("findbarclose", { source: null });
  searchSeq++;
  $("results").textContent = "";
  sideTabVisible("results", false);
  container.focus();
}
function doFind(type, findPrevious = false) {
  if (type === "") { clearTimeout(doFind.timer); doFind.timer = setTimeout(() => buildResults($("findInput").value), 350); }
  eventBus.dispatch("find", {
    source: null, type, query: $("findInput").value,
    caseSensitive: $("findCase").checked, entireWord: $("findWhole").checked,
    highlightAll: true, findPrevious, matchDiacritics: false,
  });
}
$("btnFind").onclick = () => ($("findbar").hidden ? openFind() : closeFind());
$("findClose").onclick = closeFind;
$("findList").onclick = () => { buildResults($("findInput").value); showSidebar("results"); };
$("findInput").addEventListener("input", () => doFind(""));
$("findInput").addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); doFind("again", e.shiftKey); }
  if (e.key === "Escape") closeFind();
});
$("findNext").onclick = () => doFind("again", false);
$("findPrev").onclick = () => doFind("again", true);
$("findCase").onchange = $("findWhole").onchange = () => doFind("casesensitivitychange");
eventBus.on("updatefindmatchescount", ({ matchesCount }) => showMatches(matchesCount));
eventBus.on("updatefindcontrolstate", ({ state, matchesCount }) => {
  $("findInput").classList.toggle("notfound", state === 1 /* NOT_FOUND */ && !!$("findInput").value);
  showMatches(matchesCount, state);
});
function showMatches(m, state) {
  const msg = $("findMsg");
  if (!$("findInput").value) return void (msg.textContent = "");
  if (state === 1) return void (msg.textContent = t("notFound"));
  if (!m || !m.total) return void (msg.textContent = "");
  msg.textContent = m.total > 1000 ? t("matchMany", { t: 1000 }) : t("matchCount", { c: m.current, t: m.total });
}

// ───────── narzędzia: zakreślacz, tekst, rysunek, obraz, podpis ─────────
const TOOL_OPTS = {
  highlight: { mode: ED.HIGHLIGHT, colors: ["#FFFF98", "#53FFBC", "#80EBFF", "#FFCBE6", "#FF4F5F"], colorParam: EP.HIGHLIGHT_COLOR, hint: "hintHighlight" },
  text: { mode: ED.FREETEXT, colors: ["#000000", "#1a237e", "#c62828", "#2e7d32"], colorParam: EP.FREETEXT_COLOR, size: [EP.FREETEXT_SIZE, 6, 48, 12, "size"], hint: "hintText" },
  draw: { mode: ED.INK, colors: ["#000000", "#1a237e", "#c62828", "#2e7d32", "#f9a825"], colorParam: EP.INK_COLOR, size: [EP.INK_THICKNESS, 1, 20, 2, "thickness"], hint: "hintDraw" },
  // własne narzędzia (zapisywane jako adnotacje Underline / StrikeOut / Text)
  underline: { mode: ED.NONE, colors: ["#d32f2f", "#1565c0", "#2e7d32", "#000000"], hint: "hintUnderline" },
  strike: { mode: ED.NONE, colors: ["#d32f2f", "#000000", "#1565c0"], hint: "hintStrike" },
  note: { mode: ED.NONE, colors: ["#ffd54f", "#81d4fa", "#a5d6a7", "#f48fb1"], hint: "hintNote" },
};
const toolState = JSON.parse(localStorage.getItem("paker.tools") || "{}");
let currentTool = "select";

async function selectTool(name) {
  if (!pdfDoc) return;
  if (!customMarksAllowed && ["note", "underline", "strike"].includes(name)) {
    toast(t("encryptedMarks"), 8000);
    return;
  }
  if (["note", "underline", "strike"].includes(name) && !uiManager) {
    toast(t("marksNotReady"), 4000);
    return;
  }
  currentTool = name;
  for (const b of document.querySelectorAll("#tools .tool[data-tool]")) b.classList.toggle("active", b.dataset.tool === name);
  container.classList.toggle("hand", name === "hand");
  body.classList.toggle("tool-note", name === "note");
  const opt = TOOL_OPTS[name];
  const mode = opt?.mode ?? ED.NONE;
  try {
    if (pdfViewer.annotationEditorMode !== mode) pdfViewer.annotationEditorMode = { mode };
  } catch (e) { console.warn(e); }
  showToolOptions(name);
}
function resetToolUI() {
  currentTool = "select";
  body.classList.remove("tool-opts");
  for (const b of document.querySelectorAll("#tools .tool[data-tool]")) b.classList.toggle("active", b.dataset.tool === "select");
  container.classList.remove("hand");
  body.classList.remove("tool-note");
  $("toolOptions").hidden = true;
}

function showToolOptions(name) {
  const opt = TOOL_OPTS[name];
  const box = $("toolOptions");
  body.classList.toggle("tool-opts", !!opt);
  if (!opt) { box.hidden = true; return; }
  box.hidden = false;
  const st = (toolState[name] ||= {});
  const row = $("colorRow");
  row.textContent = "";
  const color = st.color || opt.colors[0];
  for (const c of opt.colors) {
    const b = document.createElement("button");
    b.className = "swatch" + (c === color ? " sel" : "");
    b.style.background = c;
    b.title = c;
    b.onclick = () => {
      st.color = c;
      for (const x of row.children) x.classList.toggle("sel", x === b);
      if (opt.colorParam) eventBus.dispatch("switchannotationeditorparams", { source: null, type: opt.colorParam, value: c });
      localStorage.setItem("paker.tools", JSON.stringify(toolState));
    };
    row.append(b);
  }
  if (opt.colorParam) eventBus.dispatch("switchannotationeditorparams", { source: null, type: opt.colorParam, value: color });
  if (opt.size) {
    const [param, min, max, def, label] = opt.size;
    $("sizeRow").hidden = false;
    $("sizeLabel").textContent = t(label);
    const inp = $("sizeInput");
    inp.min = min; inp.max = max; inp.value = st.size || def;
    inp.oninput = () => {
      st.size = +inp.value;
      eventBus.dispatch("switchannotationeditorparams", { source: null, type: param, value: +inp.value });
      localStorage.setItem("paker.tools", JSON.stringify(toolState));
    };
    eventBus.dispatch("switchannotationeditorparams", { source: null, type: param, value: +inp.value });
  } else {
    $("sizeRow").hidden = true;
  }
  $("toolHint").textContent = t(opt.hint);
}

let uiManager = null;
eventBus.on("annotationeditoruimanager", ({ uiManager: m }) => { uiManager = m; });
eventBus.on("editingstateschanged", ({ details }) => {
  if ("hasSomethingToUndo" in details) $("btnUndo").disabled = !details.hasSomethingToUndo;
  if ("hasSomethingToRedo" in details) $("btnRedo").disabled = !details.hasSomethingToRedo;
});

/** Wstawia obraz (podpis, zdjęcie) na bieżącej stronie jako adnotację do przesunięcia. */
async function insertImage(blob, name, widthFrac = 0) {
  if (!uiManager) return;
  const file = new File([blob], name, { type: blob.type || "image/png" });
  let aspect = 0;
  if (widthFrac) {
    try { const bmp = await createImageBitmap(blob); aspect = bmp.height / bmp.width; bmp.close(); } catch {}
  }
  if (pdfViewer.annotationEditorMode !== ED.STAMP) pdfViewer.annotationEditorMode = { mode: ED.STAMP };
  // poczekaj, aż warstwa edytora strony będzie gotowa
  for (let i = 0; i < 20 && !uiManager.currentLayer; i++) await new Promise(r => setTimeout(r, 50));
  const layer = uiManager.currentLayer;
  if (!layer) return;
  const pageIndex = pdfViewer.currentPageNumber - 1;
  const before = new Set([...uiManager.getEditors(pageIndex)].map(e => e.id));
  await layer.pasteEditor({ mode: ED.STAMP }, { bitmapFile: file });
  if (widthFrac && aspect) {
    // podpis: rozsądny rozmiar (ok. 30% szerokości strony) zamiast 3/4 strony
    const ed = [...uiManager.getEditors(pageIndex)].find(e => !before.has(e.id));
    if (ed) {
      const [pw, ph] = ed.pageDimensions;
      ed.width = widthFrac;
      ed.height = widthFrac * pw * aspect / ph;
    }
  }
  resetToolUI();
}

for (const b of document.querySelectorAll("#tools .tool[data-tool]")) {
  b.addEventListener("click", async () => {
    const tool = b.dataset.tool;
    if (tool === "image") return $("imageInput").click();
    if (tool === "sign") {
      const blob = await askSignature();
      if (blob) { await insertImage(blob, "podpis.png", 0.3); toast(t("sigPlaced"), 4500); }
      return;
    }
    selectTool(currentTool === tool && tool !== "select" ? "select" : tool);
  });
}
$("imageInput").addEventListener("change", async e => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) { await insertImage(f, f.name); toast(t("imageAdded")); }
});
$("btnUndo").onclick = () => runHistory(false);
$("btnRedo").onclick = () => runHistory(true);
function runHistory(redo) {
  if (!uiManager || saving || switching || $(redo ? "btnRedo" : "btnUndo").disabled) return;
  if (redo) uiManager.redo(); else uiManager.undo();
}
$("btnUndo").disabled = $("btnRedo").disabled = true;

// rączka: przesuwanie strony myszą
let grab = null;
container.addEventListener("mousedown", e => {
  if (currentTool !== "hand" || e.button !== 0) return;
  grab = { x: e.clientX, y: e.clientY, l: container.scrollLeft, t: container.scrollTop };
  container.classList.add("grabbing");
  e.preventDefault();
});
window.addEventListener("mousemove", e => {
  if (!grab) return;
  container.scrollLeft = grab.l - (e.clientX - grab.x);
  container.scrollTop = grab.t - (e.clientY - grab.y);
});
window.addEventListener("mouseup", () => { grab = null; container.classList.remove("grabbing"); });

// ───────── menu pod prawym przyciskiem (kopiowanie tekstu) ─────────
// Okno programu nie ma systemowego menu kontekstowego, więc dajemy własne.
const ctxMenu = $("ctxMenu");
let ctxField = null;
const isField = el => el?.matches?.("input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, [contenteditable=true]");
function pageTextSelection() {
  const sel = window.getSelection();
  return sel && !sel.isCollapsed ? sel.toString() : "";
}
function fieldSelection(f) {
  if (!f) return "";
  if ("selectionStart" in f && f.selectionStart != null) return f.value.slice(f.selectionStart, f.selectionEnd);
  return window.getSelection()?.toString() || "";
}
async function copyText(text) {
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  if (!ok && text) {
    try { await navigator.clipboard.writeText(text); ok = true; } catch {}
  }
  if (!ok && text) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.append(ta); ta.select();
    try { ok = document.execCommand("copy"); } catch {}
    ta.remove();
  }
  if (ok) toast(t("copied"), 1500);
  return ok;
}
function selectAllPageText(target) {
  const pageEl = target?.closest?.(".page") || pdfViewer.getPageView?.(pdfViewer.currentPageNumber - 1)?.div;
  const layer = pageEl?.querySelector(".textLayer");
  if (!layer) return;
  const r = document.createRange();
  r.selectNodeContents(layer);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}
function hideCtx() { ctxMenu.hidden = true; ctxField = null; }
function showCtx(e) {
  ctxField = isField(e.target) ? e.target : null;
  const text = ctxField ? fieldSelection(ctxField) : pageTextSelection();
  const editable = !!ctxField && !ctxField.readOnly && !ctxField.disabled;
  const inPage = !!e.target.closest?.("#viewerContainer");
  const show = (name, on) => { ctxMenu.querySelector(`[data-ctx="${name}"]`).hidden = !on; };
  show("cut", editable);
  show("paste", editable);
  show("copy", true);
  show("selectAll", !!ctxField || (inPage && !!pdfDoc));
  show("find", !ctxField && !!pdfDoc && !!text.trim() && text.length < 100);
  const mark = inPage ? markAt(e) : null;
  show("speakSel", !ctxField && !!pdfDoc && !!text.trim());
  show("editNote", mark?.type === "note");
  show("deleteMark", !!mark);
  show("snap", inPage && !!pdfDoc && !ctxField);
  const vis = n => !ctxMenu.querySelector(`[data-ctx="${n}"]`).hidden;
  ctxMenu.querySelector("[data-ctx-sep]").hidden = !vis("find") && !vis("speakSel");
  ctxMenu.querySelector("[data-ctx-sep2]").hidden = !vis("editNote") && !vis("deleteMark") && !vis("snap");
  ctxMenu._mark = mark;
  ctxMenu._text = text;
  ctxMenu.querySelector('[data-ctx="copy"]').disabled = !text;
  ctxMenu.querySelector('[data-ctx="cut"]').disabled = !text;
  ctxMenu._target = e.target;
  ctxMenu.hidden = false;
  const w = ctxMenu.offsetWidth, h = ctxMenu.offsetHeight;
  ctxMenu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - w - 4)) + "px";
  ctxMenu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - h - 4)) + "px";
  ctxMenu.style.right = "auto";
}
document.addEventListener("contextmenu", e => {
  if (host.kind === "android") return; // na telefonie działa systemowe „Kopiuj” po przytrzymaniu tekstu
  e.preventDefault();
  if (presenting) { pdfViewer.previousPage(); return; }
  toggleMenu(false);
  showCtx(e);
});
ctxMenu.addEventListener("mousedown", e => e.preventDefault()); // nie gubimy zaznaczenia
ctxMenu.addEventListener("click", async e => {
  const b = e.target.closest("button[data-ctx]");
  if (!b || b.disabled) return;
  const act = b.dataset.ctx, f = ctxField, target = ctxMenu._target, mark = ctxMenu._mark, selText = ctxMenu._text;
  hideCtx();
  if (f) f.focus();
  switch (act) {
    case "copy": await copyText(f ? fieldSelection(f) : window.getSelection()?.toString()); break;
    case "cut": {
      const txt = fieldSelection(f);
      if (await copyText(txt)) document.execCommand("delete");
      break;
    }
    case "paste": {
      let txt = "";
      try { txt = await navigator.clipboard.readText(); } catch {}
      if (txt) document.execCommand("insertText", false, txt);
      else { try { document.execCommand("paste"); } catch {} }
      break;
    }
    case "selectAll":
      if (f) { f.select?.() ?? document.execCommand("selectAll"); }
      else selectAllPageText(target);
      break;
    case "find": openFind(); break;
    case "speakSel": startSpeak(selText); break;
    case "editNote": if (mark) editNote(mark); break;
    case "deleteMark": if (mark) removeMark(mark); break;
    case "snap": startSnap(); break;
  }
});
document.addEventListener("mousedown", e => { if (!ctxMenu.hidden && !e.target.closest("#ctxMenu")) hideCtx(); }, true);
window.addEventListener("blur", hideCtx);
window.addEventListener("resize", hideCtx);
container.addEventListener("scroll", hideCtx, { passive: true });
window.addEventListener("keydown", e => { if (e.key === "Escape" && !ctxMenu.hidden) { hideCtx(); e.stopImmediatePropagation(); } }, true);

// ───────── widok: dwie strony obok siebie, przewijanie poziome ─────────
function applyView() {
  $("spreadCheck").classList.toggle("on", !!settings.spread);
  $("hscrollCheck").classList.toggle("on", !!settings.hscroll);
  if (!pdfDoc || presenting) return;
  try {
    pdfViewer.scrollMode = settings.hscroll ? 1 : 0;   // 0 pionowo, 1 poziomo
    pdfViewer.spreadMode = settings.spread ? 1 : 0;    // 0 pojedynczo, 1 parami (jak w książce)
  } catch (e) { console.warn(e); }
}
applyView();

// ───────── pełny ekran i prezentacja ─────────
let fullscreen = false;
let presenting = null;
function setFullscreen(on) {
  if (on === fullscreen) return;
  fullscreen = on;
  body.classList.toggle("fullscreen", on);
  if (host.connected && hostInfo.fullscreen) host.send({ cmd: "fullscreen", value: on });
  else if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  if (!on && presenting) stopPresentation();
}
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && fullscreen && !(host.connected && hostInfo.fullscreen)) {
    fullscreen = false;
    body.classList.remove("fullscreen");
    if (presenting) stopPresentation();
  }
});

function startPresentation() {
  if (!pdfDoc || presenting) return;
  presenting = {
    scroll: pdfViewer.scrollMode, spread: pdfViewer.spreadMode, scale: pdfViewer.currentScaleValue,
    page: pdfViewer.currentPageNumber, wasFull: fullscreen,
  };
  if (currentTool !== "select") selectTool("select");
  hideCtx?.();
  toggleMenu(false);
  body.classList.add("presenting"); document.documentElement.dataset.pilot = "off";
  setFullscreen(true);
  try { pdfViewer.scrollMode = 3; pdfViewer.spreadMode = 0; } catch {}
  const fit = () => { if (presenting) { pdfViewer.currentScaleValue = "page-fit"; pdfViewer.currentPageNumber = presenting.page; } };
  fit();
  setTimeout(fit, 250);
  setTimeout(fit, 700);
  toast(t("presentHint"), 3500);
  idleCursor();
}
function stopPresentation() {
  const p = presenting;
  if (!p) return;
  presenting = null;
  body.classList.remove("presenting", "blank-black", "blank-white", "idle"); delete document.documentElement.dataset.pilot;
  if (!p.wasFull) setFullscreen(false);
  const page = pdfViewer.currentPageNumber;
  try { pdfViewer.scrollMode = p.scroll; pdfViewer.spreadMode = p.spread; } catch {}
  pdfViewer.currentScaleValue = p.scale;
  pdfViewer.currentPageNumber = page;
}
window.addEventListener("resize", () => {
  if (!presenting) return;
  const page = pdfViewer.currentPageNumber;
  pdfViewer.currentScaleValue = "page-fit";
  pdfViewer.currentPageNumber = page;
});
window.addEventListener("keydown", e => {
  if (!presenting) return;
  const k = e.key;
  if (body.classList.contains("blank-black") || body.classList.contains("blank-white")) {
    body.classList.remove("blank-black", "blank-white");
  } else if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n", "N"].includes(k)) pdfViewer.nextPage();
  else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"].includes(k)) pdfViewer.previousPage();
  else if (k === "Home") pdfViewer.currentPageNumber = 1;
  else if (k === "End") pdfViewer.currentPageNumber = pdfDoc.numPages;
  else if (k === ".") body.classList.add("blank-black");
  else if (k === "w" || k === "W" || k === ",") body.classList.add("blank-white");
  else if (k === "Escape" || k === "F5") stopPresentation();
  else return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
container.addEventListener("click", e => {
  if (!presenting || e.button !== 0 || e.target.closest("a, .annotationLayer section")) return;
  if (body.classList.contains("blank-black") || body.classList.contains("blank-white")) { body.classList.remove("blank-black", "blank-white"); return; }
  pdfViewer.nextPage();
});
let wheelAt = 0;
container.addEventListener("wheel", e => {
  if (!presenting || e.ctrlKey) return;
  e.preventDefault();
  const now = Date.now();
  if (now - wheelAt < 280) return;
  wheelAt = now;
  if (e.deltaY > 0) pdfViewer.nextPage(); else if (e.deltaY < 0) pdfViewer.previousPage();
}, { passive: false });
let swipe = null;
container.addEventListener("pointerdown", e => { if (presenting && e.pointerType === "touch") swipe = { x: e.clientX, y: e.clientY }; });
container.addEventListener("pointerup", e => {
  if (!presenting || !swipe) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) dx < 0 ? pdfViewer.nextPage() : pdfViewer.previousPage();
});
let idleTimer = 0;
function idleCursor() {
  body.classList.remove("idle");
  clearTimeout(idleTimer);
  if (presenting) idleTimer = setTimeout(() => body.classList.add("idle"), 2000);
}
window.addEventListener("mousemove", () => { if (presenting) idleCursor(); });

// ───────── następny / poprzedni plik w folderze ─────────
function openSibling(step) {
  if (!pdfDoc || !hostInfo.siblings || !doc.path) return;
  host.send({ cmd: "openSibling", path: doc.path, step });
}

// ───────── tekst stron (zakładki, wyniki, czytanie) ─────────
async function pageText(n) {
  if (textCache.has(n)) return textCache.get(n);
  const pdf = pdfDoc;
  const page = await pdf.getPage(n);
  const tc = await page.getTextContent();
  let s = "";
  for (const it of tc.items) if ("str" in it) { s += it.str; if (it.hasEOL) s += "\n"; }
  if (pdf === pdfDoc) textCache.set(n, s);
  return s;
}

// ───────── zakładki na stronach ─────────
function bmKey() { return pdfDoc?.fingerprints?.[0] ? "paker.bm." + pdfDoc.fingerprints[0] : null; }
function getBookmarks() {
  const k = bmKey();
  if (!k) return [];
  try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; }
}
function setBookmarks(list) {
  const k = bmKey();
  if (!k) return;
  try { list.length ? localStorage.setItem(k, JSON.stringify(list)) : localStorage.removeItem(k); } catch {}
  renderBookmarks();
}
async function toggleBookmark() {
  if (!pdfDoc) return;
  const p = pdfViewer.currentPageNumber;
  const list = getBookmarks();
  const i = list.findIndex(b => b.page === p);
  if (i >= 0) {
    list.splice(i, 1);
    toast(t("bmRemoved", { p }));
  } else {
    let title = "";
    try { title = (await pageText(p)).replace(/\s+/g, " ").trim().slice(0, 90); } catch {}
    list.push({ page: p, title });
    list.sort((a, b) => a.page - b.page);
    toast(t("bmAdded", { p }));
  }
  setBookmarks(list);
}
function renderBookmarks() {
  const box = $("bookmarks");
  box.textContent = "";
  const list = getBookmarks();
  if (!list.length) {
    const e = document.createElement("div");
    e.className = "empty";
    e.textContent = t("noBookmarks");
    box.append(e);
  }
  for (const b of list) {
    const el = document.createElement("div");
    el.className = "item";
    el.dataset.page = b.page;
    el.innerHTML = `<span class="pg"></span><span class="tx"></span><button class="rm"><svg><use href="#i-close"/></svg></button>`;
    el.querySelector(".pg").textContent = t("pageShort", { p: b.page });
    el.querySelector(".tx").textContent = b.title || t("page") + " " + b.page;
    el.querySelector(".rm").title = t("delete");
    el.addEventListener("click", e => {
      if (e.target.closest(".rm")) return setBookmarks(getBookmarks().filter(x => x.page !== b.page));
      goPage(b.page);
    });
    box.append(el);
  }
  markBookmark(pdfViewer.currentPageNumber);
}
function markBookmark(n) {
  for (const el of $("bookmarks").querySelectorAll(".item")) el.classList.toggle("cur", +el.dataset.page === n);
  const on = getBookmarks().some(b => b.page === n);
  $("bookmarkLabel").textContent = t(on ? "bookmarkRemove" : "bookmarkAdd");
}
function goPage(n) {
  pdfViewer.currentPageNumber = n;
  if (matchMedia("(max-width: 900px)").matches) { $("sidebar").hidden = true; $("btnSidebar").classList.remove("on"); }
}

// ───────── lista wyników wyszukiwania ─────────
let searchSeq = 0;
const isWordChar = c => !!c && /[\p{L}\p{N}_]/u.test(c);
function foldText(s, caseSensitive, keepDiacritics) {
  let o = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    let c = caseSensitive ? ch : ch.toLowerCase();
    if (c.length !== 1) c = ch;
    if (!keepDiacritics) {
      if (c === "ł") c = "l"; else if (c === "Ł") c = "L";
      else { const d = c.normalize("NFD")[0]; if (d && d.length === 1) c = d; }
    }
    o += c;
  }
  return o;
}
async function buildResults(query) {
  const seq = ++searchSeq;
  const box = $("results");
  query = (query || "").trim();
  if (!query || !pdfDoc) { box.textContent = ""; sideTabVisible("results", false); return; }
  sideTabVisible("results", true);
  const cs = $("findCase").checked, whole = $("findWhole").checked;
  const keepDia = query.normalize("NFD") !== query || /[łŁ]/.test(query);
  const q = foldText(query, cs, keepDia);
  const head = document.createElement("div");
  head.className = "results-head";
  const list = document.createDocumentFragment();
  let total = 0;
  const LIMIT = 500;
  for (let n = 1; n <= pdfDoc.numPages && total < LIMIT; n++) {
    let raw;
    try { raw = await pageText(n); } catch { continue; }
    if (seq !== searchSeq) return;
    const txt = foldText(raw, cs, keepDia);
    let i = 0, k = 0;
    while (total < LIMIT && (i = txt.indexOf(q, i)) !== -1) {
      const end = i + q.length;
      if (whole && (isWordChar(txt[i - 1]) || isWordChar(txt[end]))) { i++; continue; }
      list.append(resultItem(n, k, raw, i, end));
      total++; k++;
      i = end;
    }
  }
  if (seq !== searchSeq) return;
  box.textContent = "";
  head.textContent = total ? t("resultsCount", { n: total >= LIMIT ? LIMIT + "+" : total }) : t("noResults");
  box.append(head, list);
}
function resultItem(page, idx, raw, a, b) {
  const el = document.createElement("div");
  el.className = "item";
  const pre = raw.slice(Math.max(0, a - 40), a).replace(/\s+/g, " ");
  const post = raw.slice(b, b + 70).replace(/\s+/g, " ");
  const tx = document.createElement("span");
  tx.className = "tx";
  const m = document.createElement("mark");
  m.textContent = raw.slice(a, b);
  tx.append((a > 40 ? "…" : "") + pre, m, post);
  const pg = document.createElement("span");
  pg.className = "pg";
  pg.textContent = t("pageShort", { p: page });
  el.append(pg, tx);
  el.addEventListener("click", () => {
    for (const x of $("results").querySelectorAll(".item.cur")) x.classList.remove("cur");
    el.classList.add("cur");
    goToMatch(page, idx);
  });
  return el;
}
async function goToMatch(page, idx) {
  if (matchMedia("(max-width: 900px)").matches) { $("sidebar").hidden = true; $("btnSidebar").classList.remove("on"); }
  pdfViewer.scrollPageIntoView({ pageNumber: page });
  for (let tries = 0; tries < 40; tries++) {
    const div = pdfViewer.getPageView(page - 1)?.div;
    const hs = [...(div?.querySelectorAll(".textLayer .highlight") || [])].filter(h => !h.classList.contains("middle") && !h.classList.contains("end"));
    if (hs.length) {
      for (const x of document.querySelectorAll(".pk-cur")) x.classList.remove("pk-cur");
      const h = hs[Math.min(idx, hs.length - 1)];
      h.classList.add("pk-cur");
      h.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }
    await new Promise(r => setTimeout(r, 100));
  }
}

// ───────── załączniki i warstwy ─────────
async function loadAttachments() {
  const box = $("attach");
  box.textContent = "";
  const pdf = pdfDoc;
  const att = await pdf?.getAttachments().catch(() => null);
  if (!pdf || pdf !== pdfDoc) return;
  const list = att ? Object.values(att) : [];
  sideTabVisible("attach", list.length > 0);
  for (const a of list) {
    const name = String(a.filename || "plik").split(/[\\/]/).pop();
    const el = document.createElement("div");
    el.className = "item";
    el.innerHTML = `<svg><use href="#i-clip"/></svg><span class="tx"></span>`;
    const size = a.content?.length || 0;
    el.querySelector(".tx").textContent = name + (size ? ` (${size > 1048576 ? (size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(size / 1024)) + " KB"})` : "");
    el.title = (a.description ? a.description + "\n" : "") + t("saveAttachment");
    el.addEventListener("click", () => saveBytes(name, a.content));
    box.append(el);
  }
}
async function saveBytes(name, bytes, mime = "application/octet-stream") {
  if (!bytes) return;
  if (host.connected && hostInfo.saveFile) return host.sendWithBlob({ cmd: "saveFile", name }, bytes);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

async function loadLayers() {
  const box = $("layers");
  box.textContent = "";
  const pdf = pdfDoc;
  let cfg = null;
  try { cfg = await pdfViewer.optionalContentConfigPromise; } catch {}
  if (!pdf || pdf !== pdfDoc) return;
  const groups = [];
  try { if (cfg) for (const [id, g] of cfg) groups.push([id, g]); } catch {}
  sideTabVisible("layers", groups.length > 0);
  for (const [id, g] of groups) {
    const el = document.createElement("label");
    el.className = "item";
    el.innerHTML = `<input type="checkbox"><span class="tx"></span>`;
    const cb = el.querySelector("input");
    cb.checked = g.visible !== false;
    el.querySelector(".tx").textContent = g.name || id;
    cb.addEventListener("change", () => {
      try {
        cfg.setVisibility(id, cb.checked);
        pdfViewer.optionalContentConfigPromise = Promise.resolve(cfg);
      } catch (e) { console.warn(e); }
    });
    box.append(el);
  }
}

// ───────── czytanie na głos ─────────
const speech = { active: false, paused: false, token: null, useHost: false, lang: "" };
let hostSpeakResolve = null;
if ("speechSynthesis" in window) { try { speechSynthesis.getVoices(); } catch {} }

function guessLang(text) {
  if (/[ąćęłńśźż]/i.test(text)) return "pl";
  if (/[іїєґ]/i.test(text)) return "uk";
  if (/[а-яё]/i.test(text)) return "ru";
  if (/[ěřůť]/i.test(text)) return "cs";
  if (/[ľĺŕô]/i.test(text)) return "sk";
  if (/[ğış]/i.test(text)) return "tr";
  if (/[ãõ]/i.test(text)) return "pt";
  if (/[ñ¿¡]/i.test(text)) return "es";
  if (/[äöüß]/i.test(text)) return "de";
  if (/[éèêàçœù]/i.test(text)) return "fr";
  if (/\p{Script=Han}/u.test(text)) return "zh";
  if (/[ìò]/i.test(text)) return "it";
  if (/\b(de|het|een|niet)\b/i.test(text)) return "nl";
  return "en";
}
function pickVoice(lang) {
  const vs = ("speechSynthesis" in window ? speechSynthesis.getVoices() : []).filter(v => v.lang?.toLowerCase().startsWith(lang));
  return vs.find(v => v.localService && v.default) || vs.find(v => v.localService) || vs[0] || null;
}
function splitChunks(text, max = 220) {
  const out = [];
  const parts = text.match(/[^.!?;:\n]+[.!?;:\n]*/g) || [text];
  let cur = "";
  for (let p of parts) {
    p = p.trim();
    if (!p) continue;
    while (p.length > max) {
      let cut = p.lastIndexOf(" ", max);
      if (cut < max / 2) cut = max;
      if (cur) { out.push(cur); cur = ""; }
      out.push(p.slice(0, cut));
      p = p.slice(cut).trim();
    }
    if ((cur + " " + p).length > max) { if (cur) out.push(cur); cur = p; }
    else cur = cur ? cur + " " + p : p;
  }
  if (cur) out.push(cur);
  return out;
}
function speakText(text) {
  const tok = speech.token;
  if (speech.useHost) {
    return new Promise(resolve => {
      hostSpeakResolve = resolve;
      host.send({ cmd: "speak", text, lang: speech.lang });
    });
  }
  return new Promise(resolve => {
    const chunks = splitChunks(text);
    const voice = pickVoice(speech.lang);
    let i = 0;
    const next = () => {
      if (!speech.active || speech.token !== tok || i >= chunks.length) return resolve();
      const u = new SpeechSynthesisUtterance(chunks[i++]);
      if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = speech.lang;
      u.onend = next;
      u.onerror = ev => { if (ev.error !== "interrupted" && ev.error !== "canceled") console.warn(ev.error); next(); };
      speechSynthesis.speak(u);
    };
    next();
  });
}
async function startSpeak(selText = "") {
  stopSpeak();
  if (!pdfDoc) return;
  const useHost = host.kind === "android" && !!hostInfo.tts;
  if (!useHost && !("speechSynthesis" in window)) return toast(t("noVoices"), 5000);
  if (!useHost && !speechSynthesis.getVoices().length) {
    await new Promise(r => { speechSynthesis.addEventListener("voiceschanged", r, { once: true }); setTimeout(r, 1200); });
    if (!speechSynthesis.getVoices().length) return toast(t("noVoices"), 5000);
  }
  const tok = {};
  Object.assign(speech, { active: true, paused: false, token: tok, useHost });
  $("speakBar").hidden = false;
  $("speakPause").hidden = useHost;
  setPauseIcon(false);
  if (selText) {
    speech.lang = guessLang(selText);
    $("speakMsg").textContent = t("speakingSel");
    await speakText(selText);
    if (speech.token === tok) stopSpeak();
    return;
  }
  let n = pdfViewer.currentPageNumber, any = false;
  while (speech.active && speech.token === tok && n <= pdfDoc.numPages) {
    let txt = "";
    try { txt = (await pageText(n)).replace(/(\p{L})-\n(?=\p{Ll})/gu, "$1").replace(/\s+/g, " ").trim(); } catch {}
    if (speech.token !== tok) return;
    if (txt) {
      any = true;
      speech.lang = guessLang(txt);
      $("speakMsg").textContent = t("speaking", { p: n });
      if (pdfViewer.currentPageNumber !== n) pdfViewer.currentPageNumber = n;
      await speakText(txt);
    }
    n++;
  }
  if (speech.token === tok) {
    stopSpeak();
    if (!any) toast(t("noText"), 4500);
  }
}
function stopSpeak() {
  if (!speech.active) return;
  speech.active = false;
  speech.token = null;
  if (speech.useHost) host.send({ cmd: "speakStop" });
  else try { speechSynthesis.cancel(); } catch {}
  const r = hostSpeakResolve;
  hostSpeakResolve = null;
  r?.();
  $("speakBar").hidden = true;
}
function setPauseIcon(paused) {
  $("speakPause").querySelector("use").setAttribute("href", paused ? "#i-play" : "#i-pause");
  const k = paused ? "resume" : "pause";
  $("speakPause").title = t(k);
  $("speakPause").setAttribute("aria-label", t(k));
}
$("speakPause").onclick = () => {
  if (!speech.active || speech.useHost) return;
  speech.paused = !speech.paused;
  if (speech.paused) speechSynthesis.pause(); else speechSynthesis.resume();
  setPauseIcon(speech.paused);
};
$("speakStop").onclick = stopSpeak;

// ───────── kopiowanie obszaru strony jako obraz ─────────
let snap = null;
function startSnap() {
  if (!pdfDoc) return;
  if (currentTool !== "select") selectTool("select");
  snap = {};
  $("snapRect").hidden = true;
  $("snapLayer").hidden = false;
}
function exitSnap() {
  snap = null;
  $("snapLayer").hidden = true;
}
const snapLayer = $("snapLayer");
snapLayer.addEventListener("pointerdown", e => {
  if (!snap) return;
  e.preventDefault();
  snapLayer.setPointerCapture(e.pointerId);
  snap = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, on: true };
  drawSnap();
  $("snapRect").hidden = false;
});
snapLayer.addEventListener("pointermove", e => {
  if (!snap?.on) return;
  snap.x1 = e.clientX; snap.y1 = e.clientY;
  drawSnap();
});
snapLayer.addEventListener("pointerup", e => {
  if (!snap?.on) return;
  const r = { left: Math.min(snap.x0, snap.x1), top: Math.min(snap.y0, snap.y1), right: Math.max(snap.x0, snap.x1), bottom: Math.max(snap.y0, snap.y1) };
  exitSnap();
  if (r.right - r.left > 6 && r.bottom - r.top > 6) captureArea(r);
});
window.addEventListener("keydown", e => { if (snap && e.key === "Escape") { exitSnap(); e.preventDefault(); e.stopImmediatePropagation(); } }, true);
function drawSnap() {
  const s = $("snapRect").style;
  s.left = Math.min(snap.x0, snap.x1) + "px";
  s.top = Math.min(snap.y0, snap.y1) + "px";
  s.width = Math.abs(snap.x1 - snap.x0) + "px";
  s.height = Math.abs(snap.y1 - snap.y0) + "px";
}
async function captureArea(r) {
  const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
  let pv = null;
  for (let i = 0; i < pdfDoc.numPages; i++) {
    const v = pdfViewer.getPageView(i);
    const b = v?.div?.getBoundingClientRect();
    if (b && cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) { pv = v; break; }
  }
  if (!pv) return;
  const b = pv.div.getBoundingClientRect();
  const fx0 = (Math.max(r.left, b.left) - b.left) / b.width, fy0 = (Math.max(r.top, b.top) - b.top) / b.height;
  const fx1 = (Math.min(r.right, b.right) - b.left) / b.width, fy1 = (Math.min(r.bottom, b.bottom) - b.top) / b.height;
  try {
    const page = await pdfDoc.getPage(pv.id);
    const rot = pdfViewer.pagesRotation;
    const base = page.getViewport({ scale: 1, rotation: rot });
    let s = Math.max(2, pdfViewer.currentScale * 2);
    s = Math.min(s, Math.sqrt(24e6 / (base.width * base.height)));
    const vp = page.getViewport({ scale: s, rotation: rot });
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((fx1 - fx0) * vp.width));
    c.height = Math.max(1, Math.round((fy1 - fy0) * vp.height));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({
      canvas: c, canvasContext: ctx, viewport: vp,
      transform: [1, 0, 0, 1, -fx0 * vp.width, -fy0 * vp.height],
      annotationMode: AnnotationMode.ENABLE_STORAGE,
    }).promise;
    const blob = await new Promise(res => c.toBlob(res, "image/png"));
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast(t("snapCopied"), 2500);
    } catch {
      const name = (doc.name || "dokument").replace(/\.pdf$/i, "") + "-" + t("pageShort", { p: pv.id }).replace(/[^\p{L}\p{N}]+/gu, "") + ".png";
      await saveBytes(name, new Uint8Array(await blob.arrayBuffer()), "image/png");
    }
  } catch (e) {
    console.error(e);
    toast(t("snapFailed"), 4000);
  }
}

// ───────── podkreślenia, przekreślenia, notatki ─────────
const markId = () => "pk-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function toolColor(name) { return toolState[name]?.color || TOOL_OPTS[name].colors[0]; }

// Jeden stos PDF.js dla adnotacji własnych i natywnych, w kolejności wykonania.
// Identyfikator dokumentu zabezpiecza przed zastosowaniem komendy do innej karty.
function changeMarkups(next) {
  if (!uiManager || !pdfDoc || !customMarksAllowed || saving || switching) return false;
  const owner = pdfDoc;
  const before = markups;
  function apply(state) {
    if (owner !== pdfDoc) return;
    const touched = new Set([...markups, ...state].map(m => m.page));
    markups = state;
    for (const page of touched) renderMarks(page);
    setDirty(true);
  }
  uiManager.addCommands({ cmd: () => apply(next), undo: () => apply(before), mustExec: true });
  return true;
}

/** Zamienia zaznaczony tekst na podkreślenie / przekreślenie. */
function markSelection(type) {
  const sel = window.getSelection();
  if (!pdfDoc || !customMarksAllowed || !uiManager || !sel || sel.isCollapsed || !sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  const anc = range.commonAncestorContainer;
  const nodes = [];
  if (anc.nodeType === 3) nodes.push(anc);
  else {
    const w = document.createTreeWalker(anc, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) if (range.intersectsNode(w.currentNode)) nodes.push(w.currentNode);
  }
  const perPage = new Map();
  for (const node of nodes) {
    const span = node.parentElement;
    const pageDiv = span?.closest(".textLayer") && span.closest(".page");
    if (!pageDiv) continue;
    const idx = +pageDiv.dataset.pageNumber - 1;
    const pv = pdfViewer.getPageView(idx);
    if (!pv) continue;
    const r = document.createRange();
    r.setStart(node, node === range.startContainer ? range.startOffset : 0);
    r.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
    if (r.collapsed) continue;
    const pb = pageDiv.getBoundingClientRect();
    const kx = pv.viewport.width / pb.width, ky = pv.viewport.height / pb.height;
    if (!perPage.has(idx)) perPage.set(idx, []);
    for (const cr of r.getClientRects()) {
      if (cr.width < 1 || cr.height < 1) continue;
      perPage.get(idx).push({ l: (cr.left - pb.left) * kx, t: (cr.top - pb.top) * ky, r: (cr.right - pb.left) * kx, b: (cr.bottom - pb.top) * ky });
    }
  }
  const added = [];
  for (const [idx, rects] of perPage) {
    if (!rects.length) continue;
    // sklejenie kawałków w wiersze
    rects.sort((a, b) => a.t - b.t || a.l - b.l);
    const lines = [];
    for (const rc of rects) {
      const h = rc.b - rc.t;
      const ln = lines.find(x => {
        const ov = Math.min(x.b, rc.b) - Math.max(x.t, rc.t);
        return ov > 0.5 * Math.min(h, x.b - x.t) && rc.l <= x.r + h * 0.8 && rc.r >= x.l - h * 0.8;
      });
      if (ln) { ln.l = Math.min(ln.l, rc.l); ln.r = Math.max(ln.r, rc.r); ln.t = Math.min(ln.t, rc.t); ln.b = Math.max(ln.b, rc.b); }
      else lines.push({ ...rc });
    }
    const vp = pdfViewer.getPageView(idx).viewport;
    const P = (x, y) => vp.convertToPdfPoint(x, y);
    const quads = lines.map(l => [...P(l.l, l.t), ...P(l.r, l.t), ...P(l.l, l.b), ...P(l.r, l.b)]);
    added.push({ id: markId(), page: idx, type, color: toolColor(type), quads });
  }
  if (added.length && changeMarkups([...markups, ...added])) { sel.removeAllRanges(); return true; }
  return false;
}
container.addEventListener("mouseup", e => {
  if (e.button !== 0 || (currentTool !== "underline" && currentTool !== "strike")) return;
  setTimeout(() => markSelection(currentTool), 10);
});
let selTimer = 0;
document.addEventListener("selectionchange", () => {
  if (host.kind !== "android" || (currentTool !== "underline" && currentTool !== "strike")) return;
  clearTimeout(selTimer);
  selTimer = setTimeout(() => markSelection(currentTool), 900);
});

// notatka: kliknięcie na stronie przy narzędziu „Notatka”
// (mouseup, nie click: po zakreślaniu pdf.js przestawia w trakcie kliknięcia warstwę zaznaczania i zdarzenie click nie przychodzi)
let noteDown = null;
container.addEventListener("mousedown", e => { noteDown = currentTool === "note" && e.button === 0 ? [e.clientX, e.clientY] : null; }, true);
container.addEventListener("mouseup", async e => {
  const from = noteDown; noteDown = null;
  if (!from || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 6) return;
  if (currentTool !== "note" || e.button !== 0 || e.target.closest(".pk-note")) return;
  const pageDiv = e.target.closest(".page");
  if (!pageDiv) return;
  const idx = +pageDiv.dataset.pageNumber - 1;
  const pv = pdfViewer.getPageView(idx);
  const b = pageDiv.getBoundingClientRect();
  const [x, y] = pv.viewport.convertToPdfPoint((e.clientX - b.left) * pv.viewport.width / b.width, (e.clientY - b.top) * pv.viewport.height / b.height);
  const owner = pdfDoc;
  const res = await noteDialog("", toolColor("note"), false);
  if (owner !== pdfDoc) return;
  selectTool("select");
  if (res.action !== "ok" || !res.text.trim()) return;
  const m = { id: markId(), page: idx, type: "note", color: res.color, rect: [x, y - 20, x + 20, y], text: res.text.trim() };
  changeMarkups([...markups, m]);
});

function noteDialog(text, color, canDelete) {
  return new Promise(resolve => {
    const dlg = $("dlgNote");
    $("noteText").value = text || "";
    $("noteDelete").hidden = !canDelete;
    let col = color;
    const row = $("noteColors");
    row.textContent = "";
    for (const c of TOOL_OPTS.note.colors) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch" + (c === col ? " sel" : "");
      b.style.background = c;
      b.onclick = () => { col = c; for (const x of row.children) x.classList.toggle("sel", x === b); };
      row.append(b);
    }
    dlg.returnValue = "cancel";
    dlg.addEventListener("close", () => resolve({ action: dlg.returnValue || "cancel", text: $("noteText").value, color: col }), { once: true });
    dlg.showModal();
    $("noteText").focus();
  });
}
async function editNote(m) {
  const owner = pdfDoc;
  const res = await noteDialog(m.text, m.color, true);
  if (owner !== pdfDoc || !markups.some(x => x.id === m.id)) return;
  if (res.action === "delete") return removeMark(m);
  if (res.action !== "ok") return;
  if (!res.text.trim()) return removeMark(m);
  if (m.text === res.text.trim() && m.color === res.color) return;
  changeMarkups(markups.map(x => x.id === m.id ? { ...x, text: res.text.trim(), color: res.color } : x));
}
function removeMark(m) {
  changeMarkups(markups.filter(x => x.id !== m.id));
}
/** Znacznik pod kursorem (do menu pod prawym przyciskiem). */
function markAt(e) {
  const note = e.target.closest?.(".pk-note");
  if (note) return markups.find(m => m.id === note.dataset.id) || null;
  const pageDiv = e.target.closest?.(".page");
  if (!pageDiv || !markups.length) return null;
  const idx = +pageDiv.dataset.pageNumber - 1;
  const pv = pdfViewer.getPageView(idx);
  const b = pageDiv.getBoundingClientRect();
  const [px, py] = pv.viewport.convertToPdfPoint((e.clientX - b.left) * pv.viewport.width / b.width, (e.clientY - b.top) * pv.viewport.height / b.height);
  for (const m of markups) {
    if (m.page !== idx || m.type === "note") continue;
    for (const q of m.quads) {
      const [x0, y0, x1, y1] = quadsRect([q], 1.5);
      if (px >= x0 && px <= x1 && py >= y0 && py <= y1) return m;
    }
  }
  return null;
}
function renderMarks(idx) {
  const pv = pdfViewer.getPageView(idx);
  const div = pv?.div;
  if (!div) return;
  let layer = div.querySelector(":scope > .pk-marks");
  const list = markups.filter(m => m.page === idx);
  if (!list.length) { layer?.remove(); return; }
  if (!layer) { layer = document.createElement("div"); layer.className = "pk-marks"; div.append(layer); }
  layer.textContent = "";
  const vp = pv.viewport;
  for (const m of list) {
    if (m.type === "note") {
      const [x, y] = vp.convertToViewportPoint(m.rect[0], m.rect[3]);
      const el = document.createElement("div");
      el.className = "pk-note";
      el.dataset.id = m.id;
      el.style.left = (x / vp.width * 100) + "%";
      el.style.top = (y / vp.height * 100) + "%";
      el.style.background = m.color;
      el.title = m.text;
      el.innerHTML = `<svg><use href="#i-note"/></svg>`;
      el.addEventListener("click", e => { e.stopPropagation(); editNote(m); });
      layer.append(el);
      continue;
    }
    for (const l of screenLines(m, vp)) {
      const dx = (l.bx - l.ax) * vp.width, dy = (l.by - l.ay) * vp.height;
      const th = Math.max(1.5, l.w);
      const el = document.createElement("div");
      el.className = "pk-line";
      el.style.left = (l.ax * 100) + "%";
      el.style.top = (l.ay * 100) + "%";
      el.style.width = (Math.hypot(dx, dy) / vp.width * 100) + "%";
      el.style.height = th + "px";
      el.style.marginTop = (-th / 2) + "px";
      el.style.background = m.color;
      el.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      layer.append(el);
    }
  }
}
eventBus.on("pagerendered", ({ pageNumber }) => { if (markups.length) renderMarks(pageNumber - 1); });

// Zarządzanie adnotacjami zapisanymi w PDF (nie tylko warstwą bieżącej sesji).
async function applySavedMark(item, change) {
  if (!pdfDoc || !customMarksAllowed || switching || saving) return false;
  const tab = activeTab;
  saving = true; body.inert = true;
  try {
    const old = await documentBytes();
    if (!old || activeTab !== tab) return false;
    const oldDirty = dirty;
    const next = await updateSavedMarkup(old, item, change);
    tab.pos = currentPos(); tab.dirty = true; tab.data = next;
    if (!(await loadDoc(tab))) {
      // Powrót do zserializowanego stanu sprzed operacji, włącznie z niezapisanymi formularzami.
      tab.data = old; tab.dirty = oldDirty; await loadDoc(tab);
      return false;
    }
    toast(t("savedMarksChanged"));
    return true;
  } catch (e) { console.error(e); toast(t("saveFailed", { e: e.message || e }), 6000); return false; }
  finally { saving = false; body.inert = false; }
}
async function showSavedMarks() {
  if (!pdfDoc || saving || switching) return;
  if (!customMarksAllowed) return toast(t("encryptedMarks"), 6000);
  const owner = activeTab, dlg = $("dlgSavedMarks"), list = $("savedMarksList");
  list.replaceChildren(); $("savedMarksStatus").textContent = t("loading");
  if (!dlg.open) dlg.showModal();
  try {
    const marks = await listSavedMarkups(doc.data);
    if (owner !== activeTab || !dlg.open) return;
    $("savedMarksStatus").textContent = marks.length ? String(marks.length) : t("savedMarksEmpty");
    for (const item of marks) {
      const row = document.createElement("div"); row.className = "recovery-row";
      const text = document.createElement("div"), name = document.createElement("b"), detail = document.createElement("small");
      name.textContent = t("pageShort", { p: item.page + 1 }) + " · " + t(item.type === "note" ? "toolNoteShort" : item.type === "underline" ? "toolUnderlineShort" : "toolStrikeShort");
      detail.textContent = item.locked ? t("savedMarksLocked") : item.text; text.append(name, detail); row.append(text);
      const addButton = (label, action) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t(label); b.onclick = action; row.append(b); };
      addButton("savedMarksGo", () => { dlg.close(); pdfViewer.currentPageNumber = item.page + 1; });
      if (!item.locked && item.type === "note") addButton("savedMarksEdit", async () => {
        dlg.close(); const res = await noteDialog(item.text, item.color, false);
        if (owner === activeTab && res.action === "ok" && res.text.trim()) await applySavedMark(item, { text: res.text, color: res.color });
        if (owner === activeTab) await showSavedMarks();
      });
      if (!item.locked) addButton("recoveryDelete", async () => {
        dlg.close();
        const ok = await confirmBox(t("savedMarksTitle"), t("savedMarksDeleteConfirm"), [
          { value: "cancel", label: t("cancel") }, { value: "ok", label: t("recoveryDelete"), primary: true },
        ]);
        if (owner === activeTab && ok === "ok") await applySavedMark(item, { delete: true });
        if (owner === activeTab) await showSavedMarks();
      });
      list.append(row);
    }
  } catch (e) { console.error(e); $("savedMarksStatus").textContent = t("saveFailed", { e: e.message || e }); }
}

// Persistent page rotation is staged as an unsaved document edit.
async function showPageRotation() {
  if (!pdfDoc || saving || switching) return;
  if (!customMarksAllowed) return toast(t("rotationProtected"), 7000);
  const owner = activeTab, dlg = $("dlgRotatePages");
  $("rotationPages").value = String(pdfViewer.currentPageNumber);
  $("rotationDirection").value = "90";
  $("rotationError").textContent = "";
  dlg.returnValue = "cancel";
  const form = dlg.querySelector("form");
  form.onsubmit = e => {
    if (e.submitter?.value !== "apply") return;
    try { parsePageSelection($("rotationPages").value, pdfDoc.numPages); }
    catch { e.preventDefault(); $("rotationError").textContent = t("rotationInvalid"); }
  };
  dlg.addEventListener("close", async () => {
    if (dlg.returnValue !== "apply" || owner !== activeTab || !pdfDoc || saving || switching) return;
    let selected;
    try { selected = parsePageSelection($("rotationPages").value, pdfDoc.numPages); }
    catch { return toast(t("rotationInvalid")); }
    const delta = Number($("rotationDirection").value);
    const priorPos = currentPos();
    saving = true; body.inert = true;
    try {
      await assertRotationEditable(doc.data);
      const old = await documentBytes();
      if (!old || activeTab !== owner) return;
      const oldDirty = dirty;
      const next = await rotateDocumentPages(old, selected, delta);
      owner.pos = { ...priorPos, rotation: 0 };
      owner.data = next; owner.dirty = true;
      if (!(await loadDoc(owner))) {
        owner.pos = priorPos; owner.data = old; owner.dirty = oldDirty;
        await loadDoc(owner);
        return;
      }
      if (settings.recovery) await storeRecovery(owner, next);
      toast(t("rotationStaged"), 5000);
    } catch (e) {
      console.error(e);
      toast(e.code === "PAKER_ROTATION_PROTECTED" ? t("rotationProtected") : t("saveFailed", { e: e.message || e }), 7000);
    } finally { saving = false; body.inert = false; }
  }, { once: true });
  dlg.showModal();
}

// ───────── menu i okna ─────────
// Jedna instancja nawigacji, jeden stan i listenery także po obrocie ekranu.
const compactHeader = matchMedia("(max-width: 900px)");
function placeNavigation() {
  const nav = $("navGroup");
  const focus = nav.contains(document.activeElement) ? document.activeElement : null;
  if (compactHeader.matches) $("compactNav").append(nav);
  else $("docTitle").after(nav);
  focus?.focus({ preventScroll: true });
}
compactHeader.addEventListener("change", placeNavigation);
placeNavigation();
// Above the compact breakpoint, translated action labels are optional; icons
// and SDK buttons are never allowed to extend outside the actual header.
// The annotation tools live in the header right after open/save/print. When the
// window is too narrow they lose their captions first, then get their own low row.
// On Android the file name has no window title bar, so tools always use the row.
const toolsHome = $("tools").previousElementSibling;
function placeTools(where) {
  const tools = $("tools"), before = where === "inline" ? $("docTitle") : where === "row" ? $("toolbar") : toolsHome;
  if (before.nextElementSibling !== tools) {
    const focus = tools.contains(document.activeElement) ? document.activeElement : null;
    before.after(tools);
    focus?.focus({ preventScroll: true });
  }
  body.classList.toggle("tools-inline", where === "inline");
  body.classList.toggle("tools-row", where === "row");
}
const fullWidth = el => { const s = getComputedStyle(el); return s.display === "none" ? 0 : el.offsetWidth + parseFloat(s.marginLeft) + parseFloat(s.marginRight); };
const toolsWidth = () => [...$("tools").children].reduce((sum, el) => sum + (fullWidth(el) ? fullWidth(el) + 2 : 0), 12);
const toolsTooTall = () => [...document.querySelectorAll("#tools button.tool")].some(b => b.scrollHeight > b.clientHeight + 1);
function headerRoom() {
  const bar = $("toolbar"), s = getComputedStyle(bar), gap = parseFloat(s.columnGap) || 0;
  let room = bar.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  for (const el of bar.children) if (el.id !== "docTitle" && el.id !== "tools" && fullWidth(el)) room -= fullWidth(el) + gap;
  return room;
}
function fitHeader() {
  const toolbar = $("toolbar");
  toolbar.classList.remove("hide-labels");
  body.classList.remove("tools-icons");
  if (compactHeader.matches || settings.barPos === "right" || body.classList.contains("no-doc")) placeTools("dock");
  else {
    // sizes of the buttons are the same in the header and in the row, so measure without moving them back and forth
    if (!body.classList.contains("tools-inline") && !body.classList.contains("tools-row")) placeTools("row");
    const fits = () => !toolsTooTall() && toolsWidth() <= headerRoom();
    let inline = !body.classList.contains("android");
    if (inline && !fits()) {
      toolbar.classList.add("hide-labels");
      if (!fits()) { body.classList.add("tools-icons"); inline = fits(); }
    }
    if (!inline) {
      toolbar.classList.remove("hide-labels");
      body.classList.remove("tools-icons");
      placeTools("row");
      body.classList.toggle("tools-icons", toolsTooTall() || $("tools").scrollWidth > $("tools").clientWidth + 1 || !body.classList.contains("android"));
    } else placeTools("inline");
  }
  if (toolbar.scrollWidth > toolbar.clientWidth + 1) toolbar.classList.add("hide-labels");
}
const headerObserver = new ResizeObserver(fitHeader);
headerObserver.observe($("toolbar"));
for (const item of $("toolbar").children) if (item.id !== "docTitle" && item.id !== "tools") headerObserver.observe(item);
for (const item of document.querySelectorAll("#tools button.tool span")) headerObserver.observe(item);
fitHeader();


function positionMenu() {
  const m = $("moreMenu"), b = $("btnMore");
  const r = b.getBoundingClientRect();
  const top = r.bottom + 6;
  m.style.top = top + "px";
  m.style.right = (compactHeader.matches ? 8 : Math.max(8, innerWidth - r.right)) + "px";
  m.style.maxWidth = Math.max(0, innerWidth - parseFloat(m.style.right) - 8) + "px";
  m.style.maxHeight = Math.max(0, innerHeight - top - 8) + "px";
  // A long translation or landscape orientation must not move the menu off screen.
  if (m.getBoundingClientRect().left < 8) {
    m.style.right = "8px";
    m.style.maxWidth = Math.max(0, innerWidth - 16) + "px";
  }
}
function toggleMenu(show, restoreFocus = false) {
  const m = $("moreMenu"), b = $("btnMore");
  const open = show ?? m.hidden;
  m.hidden = !open;
  b.setAttribute("aria-expanded", String(open));
  if (!open) {
    if (restoreFocus) b.focus({ preventScroll: true });
    return;
  }
  positionMenu();
  m.scrollTop = 0;
  [...m.querySelectorAll("button")].find(el => el.offsetWidth && !el.disabled)?.focus({ preventScroll: true });
}
$("btnMore").onclick = e => { e.stopPropagation(); toggleMenu(undefined, true); };
document.addEventListener("click", e => {
  if (!e.target.closest("#moreMenu") && !e.target.closest("#btnMore")) {
    toggleMenu(false);
  }
});
function closePakerOverlay() {
  for (const [popup, button] of [["paker-set", "paker-settings"], ["paker-lang-pop", "paker-lang"], ["paker-fav-tip", "paker-fav"]]) {
    if ($(popup)) { $(button).click(); $(button).focus({ preventScroll: true }); return true; }
  }
  return false;
}
window.addEventListener("resize", () => {
  // WebView can report a late resize when handling touch or system chrome.
  // Preserve the open menu; recompute its bounds without moving focus.
  if (!$("moreMenu").hidden) positionMenu();
  closePakerOverlay();
});
// Escape works even on the welcome screen; do not also change the selected PDF tool.
window.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!$("moreMenu").hidden) { toggleMenu(false, true); e.preventDefault(); e.stopImmediatePropagation(); }
  else if (closePakerOverlay()) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
$("moreMenu").addEventListener("keydown", e => {
  const buttons = [...$("moreMenu").querySelectorAll("button")].filter(el => el.offsetWidth && !el.disabled);
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || !buttons.length) return;
  const i = buttons.indexOf(document.activeElement);
  const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 :
    (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus();
  e.preventDefault(); e.stopPropagation();
});
$("moreMenu").addEventListener("click", async e => {
  const button = e.target.closest("button");
  const act = button?.dataset.act, proxy = button?.dataset.proxy;
  if (!act && !proxy) return;
  toggleMenu(false, true);
  // Wywołaj dokładnie tę samą akcję co na pasku, bez kopiowania logiki zapisu/drukowania.
  if (proxy) { $(proxy).click(); return; }
  switch (act) {
    case "rotate": pdfViewer.pagesRotation = (pdfViewer.pagesRotation + 90) % 360; break;
    case "rotateLeft": pdfViewer.pagesRotation = (pdfViewer.pagesRotation + 270) % 360; break;
    case "rotateDocument": await showPageRotation(); break;
    case "night": case "sepia": {
      const on = !settings[act];
      settings.night = act === "night" && on;
      settings.sepia = act === "sepia" && on;
      saveSettings();
      body.classList.toggle("night", settings.night);
      body.classList.toggle("sepia", settings.sepia);
      $("nightCheck").classList.toggle("on", settings.night);
      $("sepiaCheck").classList.toggle("on", settings.sepia);
      break;
    }
    case "spread": case "hscroll":
      settings[act] = !settings[act]; saveSettings();
      applyView();
      break;
    case "fullscreen": setFullscreen(!fullscreen); break;
    case "present": startPresentation(); break;
    case "speak": startSpeak(window.getSelection()?.toString().trim() || ""); break;
    case "snap": startSnap(); break;
    case "bookmark": toggleBookmark(); break;
    case "prevFile": openSibling(-1); break;
    case "nextFile": openSibling(1); break;
    case "saveAs": save(true); break;
    case "props": showProperties(); break;
    case "close": closeDocument(); break;
    case "savedMarks": await showSavedMarks(); break;
    case "recovery": await recoveryPanel.show(); break;
    case "settings": showSettings(); break;
    case "guide": howTo(); break;
    case "github": case "feedback": case "checkUpdate": go(act); break;
    case "about":
      $("aboutVersion").textContent = hostInfo.version ? t("version", { v: hostInfo.version }) : "";
      $("dlgAbout").showModal();
      break;
  }
});

async function showProperties() {
  const { info } = await pdfDoc.getMetadata().catch(() => ({ info: {} }));
  const page = await pdfDoc.getPage(pdfViewer.currentPageNumber);
  const [x0, y0, x1, y1] = page.view;
  const mm = v => Math.round(Math.abs(v) / 72 * 25.4);
  const date = s => { const d = pdfjsLib.PDFDateString.toDateObject(s); return d ? d.toLocaleString(getLang()) : (s || ""); };
  const size = doc.size > 1048576 ? (doc.size / 1048576).toFixed(2) + " MB" : Math.round(doc.size / 1024) + " KB";
  const rows = [
    ["propFile", doc.name], ["propPath", doc.path], ["propSize", size],
    ["propTitle", info.Title], ["propAuthor", info.Author], ["propSubject", info.Subject], ["propKeywords", info.Keywords],
    ["propCreated", date(info.CreationDate)], ["propModified", date(info.ModDate)],
    ["propCreator", info.Creator], ["propProducer", info.Producer], ["propVersion", info.PDFFormatVersion],
    ["propPages", pdfDoc.numPages], ["propPageSize", `${mm(x1 - x0)} × ${mm(y1 - y0)} mm`],
  ];
  const tb = $("propsTable");
  tb.textContent = "";
  for (const [k, v] of rows) {
    if (v === undefined || v === null || v === "") continue;
    const tr = tb.insertRow();
    tr.insertCell().textContent = t(k);
    tr.insertCell().textContent = String(v);
  }
  $("dlgProps").showModal();
}

function showSettings() {
  $("setLang").value = settings.lang;
  $("setTheme").value = settings.theme;
  $("setZoom").value = settings.zoom;
  $("setRemember").checked = settings.remember;
  $("setAutoUpdate").checked = settings.autoUpdate;
  $("setBarPos").value = settings.barPos === "right" ? "right" : "top";
  $("setDefaultBtn").hidden = !hostInfo.canSetDefault;
  $("dlgSettings").showModal();
}
window.PakerMoreSettings = showSettings; // „Ustawienia programu” w menu pod kołem zębatym
$("setTheme").onchange = e => { settings.theme = e.target.value; saveSettings(); applyTheme(); };
$("setZoom").onchange = e => { settings.zoom = e.target.value; saveSettings(); };
$("setRemember").onchange = e => { settings.remember = e.target.checked; saveSettings(); };
$("setAutoUpdate").onchange = e => { settings.autoUpdate = e.target.checked; saveSettings(); };
$("setLang").onchange = e => {
  settings.lang = e.target.value; saveSettings();
  setLang(detectLang(settings.lang));
  translatePage();
  fitHeader();
  $("findInput").placeholder = t("findPlaceholder");
  renderRecent();
  host.send({ cmd: "settings", lang: getLang() });
  // silnik pdf.js wczytuje swoje teksty przy starcie – nowy język pokaże się w nim po ponownym otwarciu programu
};
$("btnDefault").onclick = () => setDefaultApp();
$("setDefaultBtn").onclick = () => { $("dlgSettings").close(); setDefaultApp(); };

// ───────── przyciski paska ─────────
$("btnOpen").onclick = $("btnOpenBig").onclick = openFileDialog;
$("btnSave").onclick = () => save(false);
$("btnPrint").onclick = print;
$("btnMerge").onclick = merge;
$("btnShare").onclick = async () => {
  const bytes = await documentBytes();
  if (!bytes) return;
  host.sendWithBlob({ cmd: "share", name: doc.name }, bytes);
};

// skróty klawiaturowe
window.addEventListener("keydown", e => {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const inField = e.target.closest?.("input, textarea, select, [contenteditable=true]");
  if (mod && k === "o") { e.preventDefault(); openFileDialog(); return; }
  if (!pdfDoc) return;
  if (mod && k === "s") { e.preventDefault(); save(e.shiftKey); return; }
  if (mod && k === "p") { e.preventDefault(); print(); return; }
  if (mod && k === "f") { e.preventDefault(); openFind(); return; }
  if (e.key === "F3") { e.preventDefault(); if ($("findbar").hidden) openFind(); else doFind("again", e.shiftKey); return; }
  if (mod && (k === "+" || k === "=")) { e.preventDefault(); pdfViewer.increaseScale(); return; }
  if (mod && k === "-") { e.preventDefault(); pdfViewer.decreaseScale(); return; }
  if (mod && k === "0") { e.preventDefault(); pdfViewer.currentScaleValue = "auto"; return; }
  if (mod && k === "w") { e.preventDefault(); closeDocument(); return; }
  if (e.key === "F11") { e.preventDefault(); setFullscreen(!fullscreen); return; }
  if (e.key === "F5" || (mod && k === "l")) { e.preventDefault(); startPresentation(); return; }
  if (mod && k === "d") { e.preventDefault(); toggleBookmark(); return; }
  if (mod && e.key === "Tab") { e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); return; }
  if (mod && (e.key === "PageDown" || e.key === "PageUp")) {
    e.preventDefault();
    const step = e.key === "PageDown" ? 1 : -1;
    if (e.shiftKey) openSibling(step); else cycleTab(step);
    return;
  }
  if (inField || e.target.closest?.("dialog, #moreMenu, button, #paker-set, #paker-lang-pop")) return;
  if (!e.defaultPrevented && mod && (k === "z" || k === "y") && pdfViewer.annotationEditorMode === ED.NONE) {
    e.preventDefault(); runHistory(k === "y" || e.shiftKey); return;
  }
  if (mod && k === "a") { e.preventDefault(); selectAllPageText(window.getSelection()?.anchorNode?.parentElement); return; }
  if (e.key === "Escape") {
    if (fullscreen) setFullscreen(false);
    else if (!$("findbar").hidden) closeFind();
    else if (currentTool !== "select") selectTool("select");
    return;
  }
  if (e.key === "Home" && !mod) { pdfViewer.currentPageNumber = 1; e.preventDefault(); }
  if (e.key === "End" && !mod) { pdfViewer.currentPageNumber = pdfDoc.numPages; e.preventDefault(); }
  if (e.key === "ArrowRight" && container.scrollWidth <= container.clientWidth) { pdfViewer.nextPage(); e.preventDefault(); }
  if (e.key === "ArrowLeft" && container.scrollWidth <= container.clientWidth) { pdfViewer.previousPage(); e.preventDefault(); }
});

// ───────── program-gospodarz ─────────
/** Windows pyta sam, czym otwierać PDF; najpierw mówimy krótko, co w tym okienku kliknąć. */
async function setDefaultApp(missed) {
  if (hostInfo.askDefault) {
    const go = await confirmBox(t("setDefault"), t(missed === true ? "defMissed" : "defHint"), [{ value: "cancel", label: t("cancel") }, { value: "ok", label: t("defNext"), primary: true }]);
    if (go !== "ok") return;
  }
  host.send({ cmd: "setDefault" });
}
host.on("askDefault", () => setDefaultApp());
host.on("defaultMissed", () => setDefaultApp(true));
host.on("defaultResult", m => {
  if (m.ok && hostInfo.platform === "windows") { hostInfo.canSetDefault = false; $("setDefaultBtn").hidden = $("btnDefault").hidden = true; }
  toast(t(m.ok ? "defaultSet" : "defaultFailed"), 5000);
});
host.on("uiScale", m => {
  const scale = Number(m.value);
  if (Number.isFinite(scale) && scale >= 0.5 && scale <= 3) {
    document.documentElement.style.setProperty("--ui-scale", String(scale));
    fitHeader();
  }
});
host.on("info", m => {
  hostInfo = { ...hostInfo, ...m };
  body.classList.toggle("store", !!m.store);
  body.classList.toggle("merge", !!m.merge || m.platform === "windows");
  body.classList.toggle("siblings", !!m.siblings);
  $("btnDefault").hidden = !m.canSetDefault;
  if (m.recent) { hostInfo.recent = m.recent; renderRecent(); }
});
// ───────── aktualizacje ─────────
let updState = null;
function checkUpdate() {
  toast(t("updChecking"), 2000);
  host.send({ cmd: "checkUpdate" });
}
host.on("upToDate", m => toast(m.store ? t("upToDateStore") : t("upToDate", { v: m.version }), 4000));
host.on("updateFailed", () => toast(t("updFailed"), 5000));
host.on("update", m => {
  if (!m.manual && localStorage.getItem("paker.skipVersion") === m.version) return;
  updState = m;
  const dlg = $("dlgUpdate");
  $("updTitle").textContent = t("updateTitle", { v: m.version });
  $("updText").textContent = t("updateText", { c: m.current || hostInfo.version });
  $("updNotes").textContent = m.notes || "";
  $("updProgress").hidden = true;
  $("updSkip").hidden = !!m.manual;
  $("updLater").hidden = false;
  $("updLater").textContent = t("later");
  $("updGo").hidden = false;
  $("updGo").textContent = m.canInstall ? t("updateNow") : t("download");
  dlg.returnValue = "";
  if (!dlg.open) dlg.showModal();
});
$("dlgUpdate").addEventListener("cancel", e => { if (!$("updProgress").hidden) e.preventDefault(); });
$("updGo").addEventListener("click", async e => {
  e.preventDefault();
  const m = updState;
  if (!m) return;
  if (!m.canInstall) { openLink(m.url); $("dlgUpdate").close(); return; }
  // na komputerze program zamknie się po pobraniu – najpierw zapytaj o niezapisane zmiany
  if (host.kind !== "android" && !(await confirmDiscard())) return;
  $("updProgress").hidden = false;
  setUpdProgress(0);
  $("updGo").hidden = true;
  $("updSkip").hidden = true;
  $("updLater").textContent = t("updCancel");
  host.send({ cmd: "updateInstall" });
});
$("updLater").addEventListener("click", () => { if (!$("updProgress").hidden) host.send({ cmd: "updateCancel" }); });
$("updSkip").addEventListener("click", () => { if (updState) localStorage.setItem("paker.skipVersion", updState.version); });
function setUpdProgress(p) {
  $("updProgress").querySelector("i").style.width = p + "%";
  $("updProgress").querySelector("span").textContent = p >= 100 ? t("updInstalling") : t("updDownloading", { p });
}
host.on("updateProgress", m => setUpdProgress(m.percent));
host.on("updateError", m => { $("dlgUpdate").close(); toast(t("updError", { e: m.message }), 6000); });
host.on("updateCancelled", () => { $("dlgUpdate").close(); });
host.on("updateHandedOff", () => { $("dlgUpdate").close(); toast(t("updHanded"), 6000); });
host.on("updateNeedsPermission", () => { $("dlgUpdate").close(); toast(t("updPermission"), 8000); });
host.on("recent", m => { hostInfo.recent = m.recent || []; renderRecent(); });
host.on("load", async m => {
  if (m.data) return openData(m);
  if (m.url) {
    $("loading").hidden = false;
    try {
      const res = await fetch(m.url);
      if (!res.ok) throw new Error(res.status);
      await openData({ name: m.name, path: m.path, data: new Uint8Array(await res.arrayBuffer()), replace: !!m.replace });
    } catch (e) {
      console.error(e);
      $("loading").hidden = true;
      toast(t("openFailed"), 5000);
    }
  }
});
/* Aktualizacja otwartego programu (Wznowienie.cs): oddaj karty z niezapisanymi zmianami (null = teraz nie można zamknąć) i otwórz je ponownie po uruchomieniu. */
async function keepWork() {
  if (saving || switching || restoring || recoveryRunning || document.querySelector("dialog[open]")) return null;
  const docs = [];
  let active = 0;
  if (!tabs.length) return { docs, active };
  if (pdfDoc) commitEdits();
  saving = true; body.inert = true;
  try {
    for (const tb of tabs) {
      const on = tb === activeTab, d = on ? dirty : !!tb.dirty;
      const o = { name: on ? doc.name : tb.name, path: on ? doc.path : tb.path, dirty: d, pos: on ? currentPos() : tb.pos, recoveryId: tb.recoveryId, recoveryStored: !!tb.recoveryStored, recovered: !!tb.recovered };
      if (d || !o.path) {
        const bytes = on && d ? await documentBytes() : on ? doc.data : tb.data;
        if (!bytes?.length) return null;
        o.blob = await host.sendBlob(bytes);
      }
      if (on) active = docs.length;
      docs.push(o);
    }
    rememberPosition();
    return { docs, active };
  } finally { saving = false; body.inert = false; }
}
host.on("wznowZapisz", async () => {
  let state = null;
  try { state = await keepWork(); } catch (e) { console.error(e); }
  host.send({ cmd: "wznowStan", state });
});
let restoreQueue = Promise.resolve();
host.on("wznow", m => {
  restoring++;
  restoreQueue = restoreQueue.then(() => restoreWork(m)).catch(e => { console.error(e); toast(t("openFailed"), 5000); }).finally(() => { restoring--; body.classList.remove("starting"); });
});
async function restoreWork(m) {
  const done = i => host.send({ cmd: "wznowGotowe", n: m.n, doc: i });
  const fresh = [];
  for (const [i, d] of m.docs.entries()) {
    if (!d.url || (!d.dirty && d.path && tabs.some(x => x.path === d.path))) { done(i); continue; } // pliku już nie ma albo jest otwarty
    const res = await fetch(d.url);
    if (!res.ok) throw new Error(res.status);
    fresh.push({ i, tab: { id: ++tabSeq, name: d.name, path: d.path || "", data: new Uint8Array(await res.arrayBuffer()), dirty: !!d.dirty, recovered: !!d.recovered, recoveryId: d.recoveryId || newRecoveryId(), recoveryStored: !!d.recoveryStored, pos: d.pos || null } });
  }
  if (!fresh.length) return;
  const prev = activeTab;
  if (pdfDoc && prev && !(await stashActive())) throw new Error("stash");
  tabs.push(...fresh.map(x => x.tab));
  const order = [...fresh].sort((a, b) => (b.i === m.active) - (a.i === m.active));
  let ok = false;
  for (const x of order) {
    activeTab = x.tab;
    if ((ok = await loadDoc(x.tab))) break;
    tabs.splice(tabs.indexOf(x.tab), 1); // np. bez hasła: kopia czeka na następne uruchomienie
  }
  if (!ok) { activeTab = prev; if (prev) await loadDoc(prev); else showNoDoc(); }
  for (const x of fresh) if (tabs.includes(x.tab)) done(x.i);
  renderTabs();
  syncHostDirty();
}
host.on("requestClose", async () => {
  if (await confirmAll()) { rememberPosition(); host.send({ cmd: "closeConfirmed" }); }
});
host.on("noSibling", m => toast(t(m.step > 0 ? "noNextFile" : "noPrevFile"), 3500));
host.on("fileSaved", m => toast(t("saved", { n: m.name })));
host.on("speakDone", () => { const r = hostSpeakResolve; hostSpeakResolve = null; r?.(); });
host.on("speakError", () => { const r = hostSpeakResolve; hostSpeakResolve = null; stopSpeak(); r?.(); toast(t("noVoices"), 5000); });
let handlingBack = false;
host.on("menu", async m => {
  if (m.action !== "back") return;
  if (closePakerOverlay()) return;
  const dlg = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (dlg) {
    // Uruchom tę samą ścieżkę anulowania co Escape, również dla modalnych okien PDF.js.
    if (dlg.dispatchEvent(new Event("cancel", { cancelable: true }))) dlg.close("cancel");
    return;
  }
  if (!$("moreMenu").hidden) { toggleMenu(false, true); return; }
  if (!ctxMenu.hidden) { hideCtx(); return; }
  if (presenting) { stopPresentation(); return; }
  if (fullscreen) { setFullscreen(false); return; }
  if (snap) { exitSnap(); return; }
  if (!$("findbar").hidden) { closeFind(); return; }
  if (!$("sidebar").hidden && pdfDoc) { $("btnSidebar").click(); return; }
  if (pdfDoc && currentTool !== "select") { selectTool("select"); return; }
  if (switching || saving || handlingBack) return;
  handlingBack = true;
  try {
    if (pdfDoc) await closeDocument();
    else if (await confirmAll()) host.send({ cmd: "closeConfirmed" });
  } finally { handlingBack = false; }
});

const RECENT_SHOWN = 3;   // standard Paker: domyślnie 3 pozycje, reszta po rozwinięciu
let recentExpanded = false;
function renderRecent() {
  const list = (hostInfo.recent || []).slice(0, 8);
  $("recentWrap").hidden = !list.length;
  const ul = $("recentList");
  ul.textContent = "";
  const more = $("recentMore");
  more.hidden = list.length <= RECENT_SHOWN;
  if (list.length <= RECENT_SHOWN) recentExpanded = false;
  more.dataset.l = recentExpanded ? "showLess" : "showMore";
  more.textContent = t(more.dataset.l);
  more.onclick = () => { recentExpanded = !recentExpanded; renderRecent(); };
  for (const r of (recentExpanded ? list : list.slice(0, RECENT_SHOWN))) {
    const li = document.createElement("li");
    li.innerHTML = `<button class="open"><span class="pdfbadge">PDF</span><span style="min-width:0"><span class="nm"></span><span class="pt"></span></span></button><button class="rm"><svg><use href="#i-close"/></svg></button>`;
    li.querySelector(".nm").textContent = r.name;
    li.querySelector(".pt").textContent = /^content:/.test(r.path) ? "" : r.path; // adres techniczny Androida nic nie mówi
    li.querySelector(".open").onclick = () => host.send({ cmd: "openRecent", path: r.path });
    li.querySelector(".rm").onclick = () => host.send({ cmd: "removeRecent", path: r.path });
    ul.append(li);
  }
}

// przeglądarka bez programu (podgląd/testy): ?file=adres.pdf
if (!host.connected) {
  const f = new URLSearchParams(location.search).get("file");
  if (f) fetch(f).then(r => r.arrayBuffer()).then(b => openData({ name: decodeURIComponent(f.split("/").pop()), data: new Uint8Array(b) }));
}
window.addEventListener("beforeunload", e => { if (anyDirty() && !host.connected) { e.preventDefault(); e.returnValue = ""; } });

updateTitle();
host.send({ cmd: "settings", lang: getLang() });
host.send({ cmd: "settings", lang: getLang() });
host.send({ cmd: "ready", autoUpdate: settings.autoUpdate });

// do testów automatycznych
window.__reader = { pdfViewer, eventBus, get pdfDoc() { return pdfDoc; }, openData, save, selectTool, insertImage, get dirty() { return dirty; } };

// Ikona na ekranie startowym: animacja (kartki się przewracają) po najechaniu kursorem
(() => {
  const im = document.querySelector("#welcome .logo[data-anim]");
  if (!im) return;
  const still = im.getAttribute("src"), anim = im.dataset.anim;
  new Image().src = anim;
  im.addEventListener("mouseenter", () => { im.src = anim; });
  im.addEventListener("mouseleave", () => { im.src = still; });
})();

// ───────── położenie paska narzędzi (u góry / z prawej) ─────────
function applyBarPos() {
  const right = settings.barPos === "right";
  body.classList.toggle("vbar", right);
  const b = $("btnBarPos");
  b.dataset.t = right ? "barToTop" : "barToRight";
  b.title = t(b.dataset.t);
  b.setAttribute("aria-label", b.title);
  b.querySelector("use").setAttribute("href", right ? "#i-dock-top" : "#i-dock-right");
  fitHeader();
  dispatchEvent(new Event("resize"));
  try {
    const v = pdfViewer?.pagesCount ? pdfViewer.currentScaleValue : null;
    if (v && isNaN(+v)) pdfViewer.currentScaleValue = v;
  } catch {}
}
function setBarPos(pos) {
  settings.barPos = pos === "right" ? "right" : "top";
  saveSettings();
  applyBarPos();
}
$("btnBarPos").onclick = () => setBarPos(settings.barPos === "right" ? "top" : "right");
$("setBarPos").onchange = e => setBarPos(e.target.value);
applyBarPos();
/* Okno programu: menu pod prawym przyciskiem (Wklej) tylko w polach tekstowych. */
if (window.external && window.external.sendMessage) window.addEventListener('contextmenu', (e) => { const t = e.target; if (!(t && t.closest && t.closest('input,textarea,[contenteditable="true"]'))) e.preventDefault(); });
