// Most między przeglądarką PDF a programem-gospodarzem (Windows/Linux: Photino, Android: WebView).
// Wiadomości to JSON. Pliki binarne przesyłane są w kawałkach base64.
//
// strona → program:  {cmd:"ready"} {cmd:"open"} {cmd:"openRecent",path} {cmd:"removeRecent",path}
//                    {cmd:"save",name,path,saveAs,blob} {cmd:"print",name,blob} {cmd:"share",name,blob}
//                    {cmd:"merge",name,path,blob?} {cmd:"title",title} {cmd:"dirty",value}
//                    {cmd:"link",url} {cmd:"setDefault"} {cmd:"closeConfirmed"} {cmd:"settings",...}
//                    {cmd:"blobChunk",id,data} – kawałek pliku dla następnego polecenia z polem blob=id
// program → strona:  {event:"info",platform,version,merge,recent:[{name,path}],canSetDefault}
//                    {event:"load",name,path,url}  albo  {event:"loadBegin",id,name,path,size}
//                    {event:"loadChunk",id,data} {event:"loadEnd",id}
//                    {event:"saved",name,path} {event:"saveCancelled"} {event:"error",message}
//                    {event:"recent",recent:[…]} {event:"requestClose"}

const CHUNK = 2 * 1024 * 1024; // 2 MB binarnie ≈ 2,7 MB base64

function detect() {
  if (window.PakerHost && typeof window.PakerHost.postMessage === "function") {
    return { kind: "android", send: s => window.PakerHost.postMessage(s), listen: null };
  }
  if (window.external && typeof window.external.sendMessage === "function") {
    return {
      kind: "photino",
      send: s => window.external.sendMessage(s),
      listen: cb => window.external.receiveMessage(cb),
    };
  }
  if (window.chrome?.webview) {
    return {
      kind: "webview2",
      send: s => window.chrome.webview.postMessage(s),
      listen: cb => window.chrome.webview.addEventListener("message", e => cb(e.data)),
    };
  }
  return { kind: "browser", send: null, listen: null };
}

const transport = detect();
const handlers = new Map();
const incoming = new Map(); // id → {meta, parts}

export const host = {
  kind: transport.kind,
  get connected() { return !!transport.send; },

  on(event, fn) { handlers.set(event, fn); },

  send(msg) {
    if (!transport.send) return false;
    transport.send(JSON.stringify(msg));
    return true;
  },

  /** Wysyła plik (Uint8Array) w kawałkach i zwraca jego identyfikator. */
  async sendBlob(bytes) {
    const id = "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    for (let off = 0; off < bytes.length; off += CHUNK) {
      const data = await toBase64(bytes.subarray(off, Math.min(off + CHUNK, bytes.length)));
      this.send({ cmd: "blobChunk", id, data });
    }
    if (bytes.length === 0) this.send({ cmd: "blobChunk", id, data: "" });
    return id;
  },

  /** Wysyła plik w kawałkach, a potem polecenie z polem blob. */
  async sendWithBlob(msg, bytes) {
    const id = await this.sendBlob(bytes);
    return this.send({ ...msg, blob: id, size: bytes.length });
  },
};

function dispatch(raw) {
  let msg;
  try { msg = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return; }
  if (!msg || !msg.event) return;
  switch (msg.event) {
    case "loadBegin":
      incoming.set(msg.id, { meta: msg, parts: [] });
      return;
    case "loadChunk": {
      const e = incoming.get(msg.id);
      if (e) e.parts.push(msg.data);
      return;
    }
    case "loadEnd": {
      const e = incoming.get(msg.id);
      incoming.delete(msg.id);
      if (!e) return;
      Promise.all(e.parts.map(fromBase64)).then(chunks => {
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const data = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { data.set(c, off); off += c.length; }
        handlers.get("load")?.({ name: e.meta.name, path: e.meta.path, data });
      });
      return;
    }
  }
  handlers.get(msg.event)?.(msg);
}

// Program-gospodarz może też wywołać bezpośrednio: PakerReader.receive('{"event":…}')
window.PakerReader = { receive: dispatch };
transport.listen?.(dispatch);

async function toBase64(bytes) {
  const blob = new Blob([bytes]);
  const url = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(",") + 1);
}

async function fromBase64(b64) {
  if (!b64) return new Uint8Array(0);
  const res = await fetch("data:application/octet-stream;base64," + b64);
  return new Uint8Array(await res.arrayBuffer());
}

/* Folder zapisu w oknie ustawień (rysuje go paker-theme.js). */
if (transport.send && transport.kind !== "android") {
  const wait = new Map();
  let last = 0;
  handlers.set("pakerFolder", m => { const ok = wait.get(m.id); wait.delete(m.id); if (ok) ok(m); });
  window.pakerFolder = act => new Promise(ok => { wait.set(++last, ok); transport.send(JSON.stringify({ cmd: "pakerFolder", act, id: last })); });
}
