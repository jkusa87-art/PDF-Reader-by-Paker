// Aktualizacja otwartego programu na prawdziwym oknie: prośba o zamknięcie, zapis niezapisanych zmian i powrót do nich.
// node tests/wznowienie.mjs <folder z „dotnet publish”>   (Linux: przez xvfb-run)
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const NAME = "PakerReader", from = path.resolve(process.argv[2]), win = process.platform === "win32";
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "paker-wznow-"))), app = path.join(tmp, "app"), asks = path.join(tmp, "prosby"), home = win ? path.join(process.env.LOCALAPPDATA, "Paker", "PDFReader") : path.join(tmp, "dane"), exe = path.join(app, NAME + (win ? ".exe" : ""));
const sleep = n => new Promise(r => setTimeout(r, n));
async function wait(f, what, ms = 60000) { for (const end = Date.now() + ms; ;) { let r; try { r = await f(); } catch { r = null; } if (r) return r; if (Date.now() > end) throw new Error("czas minął: " + what); await sleep(100); } }
fs.cpSync(from, app, { recursive: true });
// strona dostaje pilota: wykonuje polecenia z pliku i odsyła wynik do ustawień programu
fs.appendFileSync(path.join(app, "web", "app.js"), `
{ const me = Math.random().toString(36).slice(2); let last = "", res = null; const send = () => { if (res) host.send({ cmd: "pref", key: "wynik-" + me, value: JSON.stringify(res) }); }, out = o => { res = o; send(); }; setTimeout(() => out({ n: 0 }), 1500);
  setInterval(send, 900); // Windows gubi zapis, gdy test akurat czyta plik albo pisze drugie okno
  setInterval(async () => { try { const s = await (await fetch("krok.json?" + Math.random())).json(); if (String(s.n) === last || (s.for && s.for !== me)) return; last = String(s.n);
    try { out({ n: s.n, v: await eval("(async()=>{" + s.js + "})()") }); } catch (e) { out({ n: s.n, e: String(e) }); } } catch {} }, 150); }`);
fs.mkdirSync(asks); fs.mkdirSync(home, { recursive: true });
const env = { ...process.env, PAKER_WZNOWIENIE: asks, XDG_CONFIG_HOME: home }, find = (d, n) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === n ? [path.join(d, n)] : e.isDirectory() && e.name !== "WebView" ? find(path.join(d, e.name), n) : []);
const prefs = () => { const f = find(home, "interface.json")[0]; return f ? JSON.parse(fs.readFileSync(f, "utf8")) : {}; }, kept = () => { const d = find(home, "Wznowienie")[0]; return d ? fs.readdirSync(d) : []; };
const known = new Set(Object.keys(prefs())), procs = []; let n = 0;
function run(...a) { const p = spawn(exe, a, { env, stdio: "ignore" }); p.done = new Promise(r => p.on("exit", r)); p.on("exit", () => { p.dead = true; }); procs.push(p); return p; }
/** Czeka na nowe okno i zwraca jego pilota. */
async function page() { const id = await wait(() => Object.keys(prefs()).find(k => k.startsWith("wynik-") && !known.has(k)), "nowe okno"); known.add(id); const me = id.slice(6);
  return async js => { const k = ++n, f = path.join(app, "web", "krok.json"); fs.writeFileSync(f + ".t", JSON.stringify({ n: k, for: me, js })); fs.renameSync(f + ".t", f); const r = await wait(() => { const v = JSON.parse(prefs()[id]); return v.n === k && v; }, js.slice(0, 80)); if (r.e) throw new Error(js.slice(0, 80) + " → " + r.e); return r.v; }; }
const until = (p, js, what) => wait(() => p("return !!(" + js + ")"), what);
const ask = () => { const f = path.join(asks, `${NAME}-${++n}.zamknij`); fs.writeFileSync(f, ""); return f; }, ready = () => fs.existsSync(path.join(asks, NAME + ".gotowy"));
const finish = async list => { const end = await Promise.race([Promise.all(list.map(p => p.done)), sleep(40000).then(() => null)]); assert.ok(end, "program się nie zamknął"); };
const guard = setTimeout(() => { console.error("za długo"); process.exit(9); }, 420000);
/** Mały PDF z podaną liczbą stron. */
function pdf(count) { const o = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${count}/Kids[${Array.from({ length: count }, (_, i) => i + 3 + " 0 R").join(" ")}]>>`, ...Array.from({ length: count }, () => "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>")]; let s = "%PDF-1.4\n"; const at = o.map((x, i) => { const p = s.length; s += `${i + 1} 0 obj${x}endobj\n`; return p; }); const x = s.length; return s + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + at.map(p => String(p).padStart(10, "0") + " 00000 n \n").join("") + `trailer<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`; }
const A = path.join(tmp, "umowa.pdf"), B = path.join(tmp, "faktura.pdf"), C = path.join(tmp, "nowy.pdf"); fs.writeFileSync(A, pdf(3)); fs.writeFileSync(B, pdf(2)); fs.writeFileSync(C, pdf(1));
try {
  const p1 = run(A), a = await page(); await until(a, "pdfDoc&&!switching", "umowa"); await wait(ready, "gotowość");
  await a("const r=await fetch(location.href); markups=[]; pdfDoc.annotationStorage.setValue('pdfjs_internal_editor_0',{annotationType:3,color:[255,0,0],fontSize:12,value:'Uwaga',pageIndex:0,rect:[50,300,150,330],rotation:0,structTreeParentId:null}); setDirty(true); return 1");
  run(B); await until(a, "tabs.length===2&&activeTab.name==='faktura.pdf'&&!switching", "druga karta"); assert.equal(await a("return tabs[0].dirty+'|'+dirty"), "true|false"); await a("pdfViewer.currentPageNumber=2; return 1");
  await a("document.getElementById('dlgPassword').showModal(); return 1"); let f = ask(); await wait(() => !fs.existsSync(f), "odmowa"); await sleep(2500); assert.ok(!p1.dead); assert.deepEqual(kept(), []); console.log("✓ odmowa");
  await a("document.getElementById('dlgPassword').close(); return 1"); f = ask(); await finish([p1]); assert.ok(!ready()); assert.equal(kept().length, 1); assert.equal(fs.readFileSync(A, "latin1"), pdf(3), "oryginał nietknięty"); console.log("✓ zapis i zamknięcie");
  // po aktualizacji ktoś otwiera od razu inny plik: karty wracają, a nowy plik jest na wierzchu
  run(C); const x = await page(); await until(x, "tabs.length===3&&activeTab.name==='nowy.pdf'&&!switching&&!restoring", "trzy karty");
  assert.deepEqual(JSON.parse(await x("return JSON.stringify(tabs.map(t=>[t.name,t.path,!!t.dirty,t.pos&&t.pos.page]))")).slice(0, 2), [["umowa.pdf", A, true, 1], ["faktura.pdf", B, false, 2]]);
  await x("await switchTab(tabs[0]); return 1"); assert.equal(await x("const l=await (await pdfDoc.getPage(1)).getAnnotations(); return l.length+'|'+l[0].contentsObj.str+'|'+dirty"), "1|Uwaga|true"); console.log("✓ karty wróciły z dopisaną uwagą");
  await wait(() => kept().length === 0, "kopie posprzątane");
  console.log("Wznowienie po aktualizacji: OK");
} catch (e) { console.error(e); process.exitCode = 1; }
finally { clearTimeout(guard); if (ready()) { ask(); await sleep(6000); } for (const p of procs) if (!p.dead) p.kill(); await sleep(800); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch {} process.exit(); }
