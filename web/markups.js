// PDF Reader by Paker – podkreślenia, przekreślenia i notatki zapisywane w pliku jako zwykłe adnotacje PDF
// (Underline, StrikeOut, Text), więc widzi je każdy czytnik PDF.
//
// Znacznik: { id, page (od 0), type: "underline" | "strike" | "note", color: "#rrggbb",
//            quads: [[x1,y1, x2,y2, x3,y3, x4,y4], …]  – w układzie strony PDF (lewy górny, prawy górny, lewy dolny, prawy dolny),
//            rect: [x0, y0, x1, y1], text }

let lib = null;
async function pdfLib() {
  lib ||= await import("./pdfjs/pdf-lib.esm.min.js");
  return lib;
}

const hexToRgb = hex => {
  const n = parseInt(String(hex).replace("#", ""), 16) || 0;
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const f = n => (Math.round(n * 1000) / 1000).toString();

function pdfDate(d = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

/** Linie podkreślenia / przekreślenia dla jednego czworokąta tekstu. */
function lineFor(q, type) {
  const [x1, y1, x2, y2, x3, y3, x4, y4] = q;
  // wysokość wiersza: od dolnej krawędzi do górnej
  const h = Math.hypot(x1 - x3, y1 - y3) || 10;
  const t = type === "strike" ? 0.45 : 0.08; // ułamek wysokości od dołu
  const ax = x3 + (x1 - x3) * t, ay = y3 + (y1 - y3) * t;
  const bx = x4 + (x2 - x4) * t, by = y4 + (y2 - y4) * t;
  return { ax, ay, bx, by, w: Math.max(0.6, h * 0.07) };
}

/** Prostokąt obejmujący wszystkie czworokąty (z małym marginesem). */
export function quadsRect(quads, pad = 1) {
  const xs = [], ys = [];
  for (const q of quads) for (let i = 0; i < 8; i += 2) { xs.push(q[i]); ys.push(q[i + 1]); }
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

/** Dopisuje znaczniki do pliku PDF i zwraca nowe bajty. */
export async function bakeMarkups(bytes, markups) {
  if (!markups?.length) return bytes;
  const { PDFDocument, PDFName, PDFString, PDFHexString, EncryptedPDFError } = await pdfLib();
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false }); }
  catch (e) {
    if (e instanceof EncryptedPDFError) {
      const error = new Error("Custom annotations in encrypted PDF are not supported");
      error.code = "PAKER_ENCRYPTED_MARKUPS"; throw error;
    }
    throw e;
  }
  const ctx = pdf.context;
  const pages = pdf.getPages();
  for (const m of markups) {
    const page = pages[m.page];
    if (!page) throw new Error("Annotation refers to a missing page");
    if (m.type === "note" ? (!Array.isArray(m.rect) || m.rect.length !== 4 || !m.rect.every(Number.isFinite)) :
      (!["underline", "strike"].includes(m.type) || !m.quads?.length || m.quads.some(q => q.length !== 8 || !q.every(Number.isFinite)))) {
      throw new Error("Invalid annotation geometry");
    }
    const [r, g, b] = hexToRgb(m.color);
    let dict;
    if (m.type === "note") {
      dict = ctx.obj({
        Type: "Annot",
        Subtype: "Text",
        Rect: m.rect,
        Contents: PDFHexString.fromText(m.text || ""),
        Name: "Comment",
        C: [r, g, b],
        F: 28, // drukuj, bez powiększania i obracania – jak ikonka notatki w Acrobacie
        Open: false,
        M: PDFString.of(pdfDate()),
        NM: PDFString.of(m.id),
        T: PDFHexString.fromText("PDF Reader by Paker"),
      });
    } else {
      const rect = quadsRect(m.quads, 2);
      let ops = `${f(r)} ${f(g)} ${f(b)} RG 0 J\n`;
      for (const q of m.quads) {
        const l = lineFor(q, m.type);
        ops += `${f(l.w)} w ${f(l.ax)} ${f(l.ay)} m ${f(l.bx)} ${f(l.by)} l S\n`;
      }
      const ap = ctx.stream(ops, { Type: "XObject", Subtype: "Form", BBox: rect, Resources: {} });
      dict = ctx.obj({
        Type: "Annot",
        Subtype: m.type === "strike" ? "StrikeOut" : "Underline",
        Rect: rect,
        QuadPoints: m.quads.flat(),
        C: [r, g, b],
        CA: 1,
        F: 4,
        M: PDFString.of(pdfDate()),
        NM: PDFString.of(m.id),
        T: PDFHexString.fromText("PDF Reader by Paker"),
        AP: { N: ctx.register(ap) },
      });
      if (m.text) dict.set(PDFName.of("Contents"), PDFHexString.fromText(m.text));
    }
    page.node.addAnnot(ctx.register(dict));
  }
  return await pdf.save({ updateFieldAppearances: false });
}

/** Położenie linii znacznika w ułamkach strony (do rysowania na ekranie). */
export function screenLines(m, viewport) {
  const out = [];
  for (const q of m.quads || []) {
    const l = lineFor(q, m.type);
    const [ax, ay] = viewport.convertToViewportPoint(l.ax, l.ay);
    const [bx, by] = viewport.convertToViewportPoint(l.bx, l.by);
    out.push({ ax: ax / viewport.width, ay: ay / viewport.height, bx: bx / viewport.width, by: by / viewport.height, w: l.w * viewport.scale });
  }
  return out;
}
