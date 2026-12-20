// Paker: lokalne, opcjonalne kopie awaryjne. Nie zapisujemy ścieżek źródłowych.
const MAX_FILE = 32 * 1024 * 1024, MAX_TOTAL = 96 * 1024 * 1024, MAX_COUNT = 8;
const fail = code => Object.assign(new Error(code), { code });
export const newRecoveryId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, "0")).join("");
export function recoveryName(name, suffix) {
  return String(name || "document.pdf").split(/[\\/]/).pop().replace(/\.pdf$/i, "").slice(0, 180) + suffix + ".pdf";
}
export function validateRecovery(id, name, bytes, old = []) {
  if (typeof id !== "string" || !id || id.length > 128 || !(bytes instanceof Uint8Array) || bytes.length < 5) throw fail("recoveryInvalid");
  if (bytes.length > MAX_FILE) throw fail("recoveryTooLarge");
  const head = new TextDecoder().decode(bytes.subarray(0, 1024));
  if (!head.includes("%PDF-")) throw fail("recoveryInvalid");
  const others = old.filter(x => x.id !== id);
  if (others.length >= MAX_COUNT || others.reduce((sum, x) => sum + x.size, bytes.length) > MAX_TOTAL) throw fail("recoveryFull");
  return { id, name: String(name || "document.pdf").split(/[\\/]/).pop().slice(0, 200), size: bytes.length, time: Date.now() };
}
function result(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
function finish(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error || fail("recoveryUnavailable"));
  });
}
export function createRecoveryStore(scope, factory = globalThis.indexedDB) {
  let dbPromise;
  const open = () => {
    if (!factory) return Promise.reject(fail("recoveryUnavailable"));
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const req = factory.open("paker-pdf-recovery-" + scope, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("data", { keyPath: "id" });
        req.result.createObjectStore("meta", { keyPath: "id" });
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error || fail("recoveryUnavailable"));
      req.onblocked = () => reject(fail("recoveryUnavailable"));
    }).catch(e => { dbPromise = null; throw e; });
    return dbPromise;
  };
  return {
    async list() {
      const db = await open(), tx = db.transaction("meta");
      return (await result(tx.objectStore("meta").getAll())).sort((a, b) => b.time - a.time);
    },
    async get(id) {
      const db = await open(), tx = db.transaction("data");
      const rec = await result(tx.objectStore("data").get(id));
      return rec && { ...rec, bytes: new Uint8Array(rec.bytes) };
    },
    async put(id, name, bytes) {
      // Kopia metadanych i danych w JEDNEJ transakcji; przerwany zapis nie niszczy poprzedniej kopii.
      const db = await open(), tx = db.transaction(["meta", "data"], "readwrite");
      const done = finish(tx);
      try {
        const meta = tx.objectStore("meta"), records = await result(meta.getAll());
        const rec = validateRecovery(id, name, bytes, records);
        meta.put(rec); tx.objectStore("data").put({ ...rec, bytes: bytes.slice() });
        await done; return rec;
      } catch (e) {
        try { tx.abort(); } catch {}
        await done.catch(() => {}); throw e;
      }
    },
    async remove(id) {
      if (!id) return;
      const db = await open(), tx = db.transaction(["meta", "data"], "readwrite");
      const done = finish(tx);
      tx.objectStore("meta").delete(id); tx.objectStore("data").delete(id);
      await done;
    },
  };
}

/** Wspólny interfejs zarządzania kopiami. Każde odzyskanie otwiera nowy plik, nigdy oryginał. */
export function recoveryUI({ store, t, toast, enabled, toggle, backup, restore, confirmDelete }) {
  const dlg = document.getElementById("dlgRecovery");
  const list = document.getElementById("recoveryList");
  const checkbox = document.getElementById("setRecovery");
  const status = document.getElementById("recoveryStatus");
  const button = document.getElementById("recoveryNow");
  function error(e) { toast(t(e?.code || "recoveryUnavailable"), 6000); }
  async function refresh() {
    list.replaceChildren(); status.textContent = t("loading");
    try {
      const records = await store.list();
      status.textContent = records.length ? t("recoveryCount", { n: records.length }) : t("recoveryEmpty");
      for (const rec of records) {
        const row = document.createElement("div"); row.className = "recovery-row";
        const text = document.createElement("div"), name = document.createElement("b"), detail = document.createElement("small");
        name.textContent = rec.name; detail.textContent = new Date(rec.time).toLocaleString(document.documentElement.lang) + " · " + (rec.size / 1048576).toFixed(2) + " MB";
        text.append(name, detail); row.append(text);
        const open = document.createElement("button"), del = document.createElement("button");
        open.type = del.type = "button"; open.textContent = t("recoveryOpen"); del.textContent = t("recoveryDelete");
        open.onclick = async () => {
          try {
            const item = await store.get(rec.id);
            if (!item) throw fail("recoveryInvalid");
            dlg.close(); await restore(item);
          } catch (e) { error(e); }
        };
        del.onclick = async () => {
          try {
            if (!(await confirmDelete(rec.name))) return;
            await store.remove(rec.id); await refresh();
          } catch (e) { error(e); }
        };
        row.append(open, del); list.append(row);
      }
    } catch (e) { status.textContent = t(e?.code || "recoveryUnavailable"); }
  }
  checkbox.onchange = async () => {
    checkbox.disabled = button.disabled = true;
    try { await toggle(checkbox.checked); }
    catch (e) { error(e); }
    finally { checkbox.checked = enabled(); checkbox.disabled = false; button.disabled = !checkbox.checked; }
  };
  button.onclick = async () => {
    dlg.close();
    try { await backup(); } catch (e) { error(e); }
    await show();
  };
  async function show() {
    checkbox.checked = enabled(); button.disabled = !checkbox.checked;
    if (!dlg.open) dlg.showModal();
    await refresh();
  }
  return { show };
}

/** Desktop ma zmienny origin. Native host utrzymuje trwały magazyn użytkownika. */
export function createNativeRecoveryStore(host) {
  const waiting = new Map();
  host.on("recoveryChunk", m => {
    const req = waiting.get(m.request);
    if (req) req.chunks.push(m.data);
  });
  host.on("recoveryResult", m => {
    const req = waiting.get(m.request);
    if (!req) return;
    waiting.delete(m.request); clearTimeout(req.timer);
    if (m.error) { req.reject(fail(m.error)); return; }
    try {
      if (req.chunks.length) {
        const size = m.record?.size;
        if (!Number.isInteger(size) || size <= 0 || size > MAX_FILE) throw fail("recoveryInvalid");
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of req.chunks) {
          const raw = atob(chunk);
          for (let i = 0; i < raw.length; i++) bytes[offset++] = raw.charCodeAt(i);
        }
        if (offset !== size) throw fail("recoveryInvalid");
        m.record.bytes = bytes;
      }
      req.resolve(m);
    } catch (e) { req.reject(e); }
  });
  async function send(cmd, fields = {}, bytes) {
    const request = newRecoveryId();
    let blob;
    if (bytes) {
      // Limit przed wysłaniem do natywnego hosta, nie tylko po odbiorze.
      validateRecovery(fields.id, fields.name, bytes);
      blob = await host.sendBlob(bytes);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(request); reject(fail("recoveryUnavailable")); }, 20000);
      waiting.set(request, { resolve, reject, timer, chunks: [] });
      try {
        if (!host.send({ cmd, request, ...fields, ...(blob ? { blob } : {}) })) throw fail("recoveryUnavailable");
      } catch (e) { clearTimeout(timer); waiting.delete(request); reject(e); }
    });
  }
  return {
    enabled: async () => !!(await send("recoveryEnabled")).enabled,
    setEnabled: async value => !!(await send("recoverySetEnabled", { value })).enabled,
    list: async () => (await send("recoveryList")).records || [],
    get: async id => (await send("recoveryGet", { id })).record,
    put: async (id, name, bytes) => (await send("recoveryPut", { id, name }, bytes)).record,
    remove: async id => { if (id) await send("recoveryRemove", { id }); },
  };
}
