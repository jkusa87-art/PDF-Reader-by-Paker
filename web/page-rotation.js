// Persistent rotation, separate from the viewer's temporary rotation.
// Never rewrite protected or signed documents with a library that cannot
// guarantee original encryption, permissions and signature validity.
let library;
async function pdfLib() {
  library ||= await import("./pdfjs/pdf-lib.esm.min.js");
  return library;
}
function protectedError() {
  const err = new Error("Protected PDF cannot be safely rotated");
  err.code = "PAKER_ROTATION_PROTECTED";
  return err;
}

export function parsePageSelection(value, count) {
  if (!Number.isSafeInteger(count) || count < 1 || typeof value !== "string" ||
      !value.trim() || value.length > 2000) throw new RangeError("Invalid page selection");
  const pages = new Set();
  for (const token of value.split(",")) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(token);
    if (!m) throw new RangeError("Invalid page selection");
    const start = Number(m[1]), end = Number(m[2] ?? m[1]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > count)
      throw new RangeError("Invalid page selection");
    for (let p = start; p <= end; p++) pages.add(p - 1);
  }
  return [...pages].sort((a, b) => a - b);
}

async function openEditable(bytes) {
  const { PDFDocument, PDFName, PDFDict, EncryptedPDFError } = await pdfLib();
  const N = PDFName.of;
  let pdf;
  try { pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true }); }
  catch (e) {
    if (e instanceof EncryptedPDFError) throw protectedError();
    // Encrypted object streams may fail strict parsing before the trailer is
    // examined. A non-strict read can classify that failure, but must never
    // provide a document for mutation or bypass the strict parse.
    let protectedFile = false;
    try {
      const probe = await PDFDocument.load(bytes, { updateMetadata: false });
      protectedFile = Boolean(probe.isEncrypted || probe.context.trailerInfo.Encrypt);
    } catch (probeError) {
      protectedFile = probeError instanceof EncryptedPDFError;
    }
    if (protectedFile) throw protectedError();
    throw e;
  }
  if (pdf.isEncrypted || pdf.context.trailerInfo.Encrypt || pdf.catalog.has(N("Perms"))) throw protectedError();
  const acro = pdf.catalog.lookupMaybe(N("AcroForm"), PDFDict);
  if (acro?.has(N("XFA"))) throw protectedError();
  // Refuse signature fields or signature dictionaries, including certification signatures.
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict &&
        (String(obj.get(N("FT"))) === "/Sig" || String(obj.get(N("Type"))) === "/Sig" ||
         obj.has(N("ByteRange")))) throw protectedError();
  }
  // Also inspect direct/nested form fields: signature fields may be direct objects.
  const seen = new Set();
  function inspect(value) {
    if (!value || seen.has(value)) return;
    seen.add(value);
    if (value instanceof PDFDict) {
      if (String(value.get(N("FT"))) === "/Sig" || value.has(N("ByteRange"))) throw protectedError();
      for (const [, v] of value.entries()) inspect(pdf.context.lookup(v));
    } else if (typeof value.asArray === "function") {
      for (const v of value.asArray()) inspect(pdf.context.lookup(v));
    }
  }
  inspect(acro);
  return pdf;
}

export async function assertRotationEditable(bytes) { await openEditable(bytes); }

export async function rotateDocumentPages(bytes, selected, delta) {
  if (delta !== 90 && delta !== -90) throw new RangeError("Invalid rotation");
  const pdf = await openEditable(bytes);
  const { degrees } = await pdfLib();
  const pages = pdf.getPages();
  if (!Array.isArray(selected) || !selected.length ||
      selected.some(i => !Number.isSafeInteger(i) || i < 0 || i >= pages.length))
    throw new RangeError("Invalid page selection");
  for (const i of new Set(selected)) {
    const page = pages[i];
    const old = page.getRotation().angle;
    if (!Number.isSafeInteger(old) || old % 90 !== 0) throw new Error("Invalid original rotation");
    page.setRotation(degrees(((old + delta) % 360 + 360) % 360));
  }
  // Mutate only existing page dictionaries. Do not copy pages, flatten
  // annotations/forms, update appearances, or remove passwords.
  return await pdf.save({ updateFieldAppearances: false });
}
