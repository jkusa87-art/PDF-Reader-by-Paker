// Podpis odręczny: rysowanie lub wpisanie, zapamiętane podpisy, wynik jako obraz PNG.
import { t } from "./i18n.js";

const KEY = "paker.signatures";
const COLORS = ["#111111", "#1a237e", "#0d47a1"];
const $ = id => document.getElementById(id);

let strokes = [];
let color = COLORS[0];
let drawing = null;

function loadSaved() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function storeSaved(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 6))); } catch {}
}

function setupCanvas() {
  const c = $("sigCanvas");
  const r = c.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr);
  c.height = Math.round(r.height * dpr);
  redraw();
}

function redraw() {
  const c = $("sigCanvas");
  const g = c.getContext("2d");
  g.clearRect(0, 0, c.width, c.height);
  const dpr = window.devicePixelRatio || 1;
  // linia podpisu
  g.strokeStyle = "#c9d1de";
  g.lineWidth = 1 * dpr;
  g.setLineDash([6 * dpr, 6 * dpr]);
  g.beginPath();
  g.moveTo(20 * dpr, c.height * 0.75);
  g.lineTo(c.width - 20 * dpr, c.height * 0.75);
  g.stroke();
  g.setLineDash([]);
  for (const s of strokes) paintStroke(g, s, dpr);
}

function paintStroke(g, s, scale) {
  g.strokeStyle = s.color;
  g.fillStyle = s.color;
  g.lineCap = "round";
  g.lineJoin = "round";
  const p = s.points;
  if (p.length === 1) {
    g.beginPath();
    g.arc(p[0][0] * scale, p[0][1] * scale, (s.width * scale) / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.lineWidth = s.width * scale;
  g.beginPath();
  g.moveTo(p[0][0] * scale, p[0][1] * scale);
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
    g.quadraticCurveTo(p[i][0] * scale, p[i][1] * scale, mx * scale, my * scale);
  }
  const last = p[p.length - 1];
  g.lineTo(last[0] * scale, last[1] * scale);
  g.stroke();
}

function bindCanvas() {
  const c = $("sigCanvas");
  const pos = e => {
    const r = c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  c.addEventListener("pointerdown", e => {
    c.setPointerCapture(e.pointerId);
    const w = +$("sigWidth").value;
    drawing = { color, width: e.pointerType === "pen" && e.pressure ? w * (0.6 + e.pressure) : w, points: [pos(e)] };
    strokes.push(drawing);
    redraw();
  });
  c.addEventListener("pointermove", e => {
    if (!drawing) return;
    for (const ev of e.getCoalescedEvents?.() || [e]) drawing.points.push(pos(ev));
    redraw();
  });
  const end = () => { drawing = null; };
  c.addEventListener("pointerup", end);
  c.addEventListener("pointercancel", end);
}

/** Przycina obraz do treści i zwraca PNG (data URL) albo null, gdy pusto. */
function renderDrawn() {
  if (!strokes.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, maxW = 1;
  for (const s of strokes) {
    maxW = Math.max(maxW, s.width);
    for (const [x, y] of s.points) {
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  const pad = maxW + 4, scale = 3;
  const w = Math.ceil(maxX - minX + pad * 2), h = Math.ceil(maxY - minY + pad * 2);
  const out = document.createElement("canvas");
  out.width = w * scale;
  out.height = h * scale;
  const g = out.getContext("2d");
  g.translate((-minX + pad) * scale, (-minY + pad) * scale);
  for (const s of strokes) paintStroke(g, s, scale);
  return out.toDataURL("image/png");
}

function renderTyped(text) {
  text = text.trim();
  if (!text) return null;
  const font = `120px "Segoe Script", "Brush Script MT", "URW Chancery L", "Z003", cursive`;
  const m = document.createElement("canvas").getContext("2d");
  m.font = font;
  const w = Math.ceil(m.measureText(text).width) + 60;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = 200;
  const g = out.getContext("2d");
  g.font = font;
  g.fillStyle = color;
  g.textBaseline = "middle";
  g.fillText(text, 30, 100);
  return out.toDataURL("image/png");
}

function renderSaved(onPick) {
  const box = $("savedSigs");
  box.textContent = "";
  const list = loadSaved();
  list.forEach((url, i) => {
    const b = document.createElement("div");
    b.className = "savedSig";
    b.innerHTML = `<img alt=""><button type="button" class="del"><svg><use href="#i-close"/></svg></button>`;
    b.querySelector("img").src = url;
    b.addEventListener("click", e => {
      if (e.target.closest(".del")) {
        e.stopPropagation();
        list.splice(i, 1);
        storeSaved(list);
        renderSaved(onPick);
        return;
      }
      onPick(url);
    });
    box.append(b);
  });
}

let bound = false;

/** Pokazuje okno podpisu. Zwraca obiecany obraz PNG (Blob) albo null. */
export function askSignature() {
  const dlg = $("dlgSign");
  if (!bound) {
    bound = true;
    bindCanvas();
    const sw = $("sigColors");
    for (const c of COLORS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch" + (c === color ? " sel" : "");
      b.style.background = c;
      b.addEventListener("click", () => {
        color = c;
        for (const x of sw.children) x.classList.toggle("sel", x === b);
        for (const s of strokes) s.color = c;
        redraw();
        $("sigPreview").style.color = c;
      });
      sw.append(b);
    }
    $("sigClear").addEventListener("click", () => { strokes = []; redraw(); });
    const tab = draw => {
      $("sigTabDraw").classList.toggle("active", draw);
      $("sigTabType").classList.toggle("active", !draw);
      $("sigDrawPane").hidden = !draw;
      $("sigTypePane").hidden = draw;
      if (draw) requestAnimationFrame(setupCanvas); else $("sigText").focus();
    };
    $("sigTabDraw").addEventListener("click", () => tab(true));
    $("sigTabType").addEventListener("click", () => tab(false));
    $("sigText").addEventListener("input", () => { $("sigPreview").textContent = $("sigText").value; });
    window.addEventListener("resize", () => { if (dlg.open) setupCanvas(); });
  }
  $("sigText").placeholder = t("sigTypePh");
  strokes = [];

  return new Promise(resolve => {
    let picked = null;
    const finish = url => {
      picked = url;
      dlg.close("picked");
    };
    renderSaved(finish);
    const onClose = async () => {
      dlg.removeEventListener("close", onClose);
      $("sigOk").removeEventListener("click", onOk);
      let url = picked;
      if (!url && dlg.returnValue === "ok") {
        url = $("sigTypePane").hidden ? renderDrawn() : renderTyped($("sigText").value);
        if (url && $("sigRemember").checked) {
          const list = loadSaved().filter(x => x !== url);
          list.unshift(url);
          storeSaved(list);
        }
      }
      if (!url) return resolve(null);
      const blob = await (await fetch(url)).blob();
      resolve(blob);
    };
    const onOk = e => {
      const empty = $("sigTypePane").hidden ? !strokes.length : !$("sigText").value.trim();
      if (empty) {
        e.preventDefault();
        const c = $("sigTypePane").hidden ? $("sigCanvas") : $("sigText");
        c.animate([{ transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "none" }], 220);
      }
    };
    dlg.addEventListener("close", onClose);
    $("sigOk").addEventListener("click", onOk);
    dlg.returnValue = "";
    dlg.showModal();
    requestAnimationFrame(setupCanvas);
  });
}
