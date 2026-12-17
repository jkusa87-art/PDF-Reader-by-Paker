// PDF Reader by Paker – główna logika przeglądarki (wspólna dla Windows, Linuxa i Androida)
import * as pdfjsLib from "./pdfjs/pdf.min.mjs";
import { t, setLang, detectLang, getLang, translatePage, NAMES } from "./i18n.js";
import { host } from "./bridge.js";
import { askSignature } from "./signature.js";

globalThis.pdfjsLib = pdfjsLib;
const { EventBus, PDFViewer, PDFLinkService, PDFFindController, GenericL10n } = await import("./pdfjs/pdf_viewer.mjs");
const { AnnotationEditorType: ED, AnnotationEditorParamsType: EP, AnnotationMode } = pdfjsLib;

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./pdfjs/pdf.worker.min.mjs", import.meta.url).href;
const BASE = new URL("./pdfjs/", import.meta.url).href;

const $ = id => document.getElementById(id);
const body = document.body;

// ───────── ustawienia ─────────
const settings = Object.assign(
  { lang: "auto", theme: "auto", zoom: "auto", remember: true, night: false, autoUpdate: true },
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
$("findInput").placeholder = t("findPlaceholder");
body.classList.toggle("night", !!settings.night);
$("nightCheck").classList.toggle("on", !!settings.night);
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
let hostInfo = { platform: host.kind, version: "", merge: false, recent: [], canSetDefault: false, repo: "jkusa87-art/PDF-Reader-by-Paker" };

function openLink(url) {
  if (host.connected) host.send({ cmd: "link", url });
  else window.open(url, "_blank", "noopener");
}
const repoUrl = () => "https://github.com/" + hostInfo.repo;
function go(what) {
  if (what === "github") openLink("https://jkusa87-art.github.io/");
  else if (what === "feedback") openLink(repoUrl() + "/issues/new/choose");
  else if (what === "checkUpdate") checkUpdate();
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-go]");
  if (b) { e.preventDefault(); go(b.dataset.go); }
});

function setDirty(v) {
  if (dirty === v) return;
  dirty = v;
  $("dirtyDot").hidden = !v;
  host.send({ cmd: "dirty", value: v });
  updateTitle();
}
function updateTitle() {
  const name = doc.name || "";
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
async function openData({ name, path = "", data }) {
  if (!(await confirmDiscard())) return;
  await closeDocument(true);
  $("loading").hidden = false;
  doc = { name: name || "dokument.pdf", path, size: data.length, data: data.slice() };
  try {
    loadingTask = pdfjsLib.getDocument({
      data,
      cMapUrl: BASE + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: BASE + "standard_fonts/",
      wasmUrl: BASE + "wasm/",
      iccUrl: BASE + "iccs/",
      isEvalSupported: false,
      enableXfa: true,
    });
    loadingTask.onPassword = (update, reason) => askPassword(update, reason);
    const pdf = await loadingTask.promise;
    pdfDoc = pdf;
    pdf.annotationStorage.onSetModified = () => setDirty(true);
    pdf.annotationStorage.onResetModified = () => setDirty(false);
    body.classList.remove("no-doc");
    pdfViewer.setDocument(pdf);
    linkService.setDocument(pdf);
    setDirty(false);
    updateTitle();
    $("pageCount").textContent = "/ " + pdf.numPages;
    $("pageNumber").value = 1;
    buildThumbs();
    buildOutline();
    resetToolUI();
    container.focus();
    pdf.getFieldObjects?.().then(f => { if (f && Object.keys(f).length) toast(t("formHint"), 4500); }).catch(() => {});
  } catch (err) {
    if (err?.name !== "PasswordCancel") {
      console.error(err);
      toast(t("openFailed"), 5000);
    }
    await closeDocument(true);
  } finally {
    $("loading").hidden = true;
  }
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
  if (!silent && !(await confirmDiscard())) return false;
  rememberPosition();
  if (loadingTask) { try { await loadingTask.destroy(); } catch {} loadingTask = null; }
  pdfDoc = null;
  pdfViewer.setDocument(null);
  linkService.setDocument(null);
  $("thumbs").textContent = "";
  $("outline").textContent = "";
  doc = { name: "", path: "", size: 0, data: null };
  body.classList.add("no-doc");
  $("findbar").hidden = true;
  body.classList.remove("finding", "tool-opts");
  $("toolOptions").hidden = true;
  setDirty(false);
  updateTitle();
  return true;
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
  if (dirty || pdfDoc.annotationStorage.size > 0) {
    try { return await pdfDoc.saveDocument(); } catch (e) { console.error(e); }
  }
  return doc.data ? doc.data.slice() : await pdfDoc.getData();
}

let saveResolve = null;
async function save(saveAs) {
  if (!pdfDoc) return false;
  const bytes = await documentBytes();
  if (!host.connected) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    a.download = doc.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    afterSaved(bytes);
    return true;
  }
  const result = new Promise(r => { saveResolve = r; });
  await host.sendWithBlob({ cmd: "save", name: doc.name, path: doc.path, saveAs: !!saveAs || !doc.path }, bytes);
  const ok = await result;
  if (ok) afterSaved(bytes);
  return ok;
}
function afterSaved(bytes) {
  doc.data = bytes.slice();
  pdfDoc?.annotationStorage.resetModified();
  setDirty(false);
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
    return host.sendWithBlob({ cmd: "print", name: doc.name }, bytes);
  }
  commitEdits();
  const pc = $("printContainer");
  pc.textContent = "";
  const storage = pdfDoc.annotationStorage;
  const printStorage = storage.print ?? storage;
  $("loading").hidden = false;
  const label = $("loading").querySelector("span");
  try {
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      label.textContent = t("printPreparing", { p: Math.round((i - 1) / pdfDoc.numPages * 100) });
      const page = await pdfDoc.getPage(i);
      const vp = page.getViewport({ scale: 150 / 72, rotation: pdfViewer.pagesRotation });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvas, canvasContext: ctx, viewport: vp, intent: "print",
        annotationMode: AnnotationMode.ENABLE_STORAGE, printAnnotationStorage: printStorage,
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
    await host.sendWithBlob({ cmd: "merge", name: doc.name }, bytes);
  } else {
    host.send({ cmd: "merge", name: doc.name, path: doc.path });
  }
  toast(t("mergeHint"), 4500);
}

// ───────── nawigacja i powiększenie ─────────
eventBus.on("pagesinit", () => {
  const pos = recallPosition();
  pdfViewer.currentScaleValue = pos?.scale || settings.zoom || "auto";
  if (pos?.page > 1) pdfViewer.currentPageNumber = Math.min(pos.page, pdfDoc.numPages);
  if (pos?.rotation) pdfViewer.pagesRotation = pos.rotation;
});
eventBus.on("pagechanging", ({ pageNumber }) => {
  $("pageNumber").value = pageNumber;
  $("btnPrev").disabled = pageNumber <= 1;
  $("btnNext").disabled = pageNumber >= (pdfDoc?.numPages || 1);
  markThumb(pageNumber);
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
        if (matchMedia("(max-width: 760px)").matches) $("sidebar").hidden = true;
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
  const vp0 = page.getViewport({ scale: 1, rotation: pdfViewer.pagesRotation });
  const scale = 140 / vp0.width * (window.devicePixelRatio || 1);
  const vp = page.getViewport({ scale, rotation: pdfViewer.pagesRotation });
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
        if (matchMedia("(max-width: 760px)").matches) $("sidebar").hidden = true;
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
$("tabThumbs").onclick = () => sideTab(true);
$("tabOutline").onclick = () => sideTab(false);
function sideTab(thumbs) {
  $("tabThumbs").classList.toggle("active", thumbs);
  $("tabOutline").classList.toggle("active", !thumbs);
  $("thumbs").hidden = !thumbs;
  $("outline").hidden = thumbs;
}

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
  container.focus();
}
function doFind(type, findPrevious = false) {
  eventBus.dispatch("find", {
    source: null, type, query: $("findInput").value,
    caseSensitive: $("findCase").checked, entireWord: $("findWhole").checked,
    highlightAll: true, findPrevious, matchDiacritics: false,
  });
}
$("btnFind").onclick = () => ($("findbar").hidden ? openFind() : closeFind());
$("findClose").onclick = closeFind;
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
};
const toolState = JSON.parse(localStorage.getItem("paker.tools") || "{}");
let currentTool = "select";

async function selectTool(name) {
  if (!pdfDoc) return;
  currentTool = name;
  for (const b of document.querySelectorAll("#tools .tool[data-tool]")) b.classList.toggle("active", b.dataset.tool === name);
  container.classList.toggle("hand", name === "hand");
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
      eventBus.dispatch("switchannotationeditorparams", { source: null, type: opt.colorParam, value: c });
      localStorage.setItem("paker.tools", JSON.stringify(toolState));
    };
    row.append(b);
  }
  eventBus.dispatch("switchannotationeditorparams", { source: null, type: opt.colorParam, value: color });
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
$("btnUndo").onclick = () => eventBus.dispatch("editingaction", { source: null, name: "undo" });
$("btnRedo").onclick = () => eventBus.dispatch("editingaction", { source: null, name: "redo" });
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
  ctxMenu.querySelector("[data-ctx-sep]").hidden = ctxMenu.querySelector('[data-ctx="find"]').hidden;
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
  toggleMenu(false);
  showCtx(e);
});
ctxMenu.addEventListener("mousedown", e => e.preventDefault()); // nie gubimy zaznaczenia
ctxMenu.addEventListener("click", async e => {
  const b = e.target.closest("button[data-ctx]");
  if (!b || b.disabled) return;
  const act = b.dataset.ctx, f = ctxField, target = ctxMenu._target;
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
  }
});
document.addEventListener("mousedown", e => { if (!ctxMenu.hidden && !e.target.closest("#ctxMenu")) hideCtx(); }, true);
window.addEventListener("blur", hideCtx);
window.addEventListener("resize", hideCtx);
container.addEventListener("scroll", hideCtx, { passive: true });
window.addEventListener("keydown", e => { if (e.key === "Escape" && !ctxMenu.hidden) { hideCtx(); e.stopImmediatePropagation(); } }, true);

// ───────── menu i okna ─────────
function toggleMenu(show) {
  const m = $("moreMenu");
  const open = show ?? m.hidden;
  if (!open) return void (m.hidden = true);
  m.hidden = false;
  const r = $("btnMore").getBoundingClientRect();
  m.style.top = r.bottom + 6 + "px";
  m.style.right = Math.max(8, innerWidth - r.right) + "px";
}
$("btnMore").onclick = e => { e.stopPropagation(); toggleMenu(); };
document.addEventListener("click", e => { if (!e.target.closest("#moreMenu")) toggleMenu(false); });
$("moreMenu").addEventListener("click", async e => {
  const act = e.target.closest("button")?.dataset.act;
  if (!act) return;
  toggleMenu(false);
  switch (act) {
    case "rotate": pdfViewer.pagesRotation = (pdfViewer.pagesRotation + 90) % 360; break;
    case "night":
      settings.night = !settings.night; saveSettings();
      body.classList.toggle("night", settings.night);
      $("nightCheck").classList.toggle("on", settings.night);
      break;
    case "saveAs": save(true); break;
    case "props": showProperties(); break;
    case "close": closeDocument(); break;
    case "settings": showSettings(); break;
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
  $("setDefaultBtn").hidden = !hostInfo.canSetDefault;
  $("dlgSettings").showModal();
}
$("setTheme").onchange = e => { settings.theme = e.target.value; saveSettings(); applyTheme(); };
$("setZoom").onchange = e => { settings.zoom = e.target.value; saveSettings(); };
$("setRemember").onchange = e => { settings.remember = e.target.checked; saveSettings(); };
$("setAutoUpdate").onchange = e => { settings.autoUpdate = e.target.checked; saveSettings(); };
$("setLang").onchange = e => {
  settings.lang = e.target.value; saveSettings();
  setLang(detectLang(settings.lang));
  translatePage();
  $("findInput").placeholder = t("findPlaceholder");
  renderRecent();
  host.send({ cmd: "settings", lang: getLang() });
  // silnik pdf.js wczytuje swoje teksty przy starcie – nowy język pokaże się w nim po ponownym otwarciu programu
};
$("setDefaultBtn").onclick = $("btnDefault").onclick = () => host.send({ cmd: "setDefault" });

// ───────── przyciski paska ─────────
$("btnOpen").onclick = $("btnOpenBig").onclick = openFileDialog;
$("btnSave").onclick = () => save(false);
$("btnPrint").onclick = print;
$("btnMerge").onclick = merge;
$("btnShare").onclick = async () => {
  const bytes = await documentBytes();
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
  if (inField) return;
  if (mod && k === "a") { e.preventDefault(); selectAllPageText(window.getSelection()?.anchorNode?.parentElement); return; }
  if (e.key === "Escape") {
    if (!$("findbar").hidden) closeFind();
    else if (currentTool !== "select") selectTool("select");
    return;
  }
  if (e.key === "Home" && !mod) { pdfViewer.currentPageNumber = 1; e.preventDefault(); }
  if (e.key === "End" && !mod) { pdfViewer.currentPageNumber = pdfDoc.numPages; e.preventDefault(); }
  if (e.key === "ArrowRight" && container.scrollWidth <= container.clientWidth) { pdfViewer.nextPage(); e.preventDefault(); }
  if (e.key === "ArrowLeft" && container.scrollWidth <= container.clientWidth) { pdfViewer.previousPage(); e.preventDefault(); }
});

// ───────── program-gospodarz ─────────
host.on("info", m => {
  hostInfo = { ...hostInfo, ...m };
  body.classList.toggle("store", !!m.store);
  body.classList.toggle("merge", !!m.merge || m.platform === "windows");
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
      await openData({ name: m.name, path: m.path, data: new Uint8Array(await res.arrayBuffer()) });
    } catch (e) {
      console.error(e);
      $("loading").hidden = true;
      toast(t("openFailed"), 5000);
    }
  }
});
host.on("requestClose", async () => {
  if (await confirmDiscard()) { rememberPosition(); host.send({ cmd: "closeConfirmed" }); }
});
host.on("menu", m => { if (m.action === "back" && !$("findbar").hidden) closeFind(); });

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
    li.querySelector(".pt").textContent = r.path;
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
window.addEventListener("beforeunload", e => { if (dirty && !host.connected) { e.preventDefault(); e.returnValue = ""; } });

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
