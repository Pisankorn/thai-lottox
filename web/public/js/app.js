import { getDocument, listDraws, onUser, signIn, signOutUser, writeDraws, LOCAL } from "./data.js";

/* ============================ helpers ============================ */
const $app = document.getElementById("app");
const WD = ["", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
const SCOPES = ["all", 1, 2, 3, 4, 5, 6, 7].map((x) => (x === "all" ? "all" : `wd${x}`));
const scopeLabel = (s) => (s === "all" ? "ทุกวัน" : `วัน${WD[+s.slice(2)]}`);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (x, d = 2) => (x == null || Number.isNaN(x) ? "-" : (x * 100).toFixed(d) + "%");
const fixed = (x, d = 2) => (x == null || Number.isNaN(+x) ? "-" : Number(x).toFixed(d));
const thDate = (iso) => (iso ? new Date(iso + "T00:00:00+07:00").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" }) : "-");
const thYear = (iso) => (iso ? new Date(iso + "T00:00:00+07:00").getFullYear() + 543 : "-");
const wilson = (k, n, z = 1.96) => {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));

const I = {
  home: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
  cal: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/>',
  cmp: '<path d="M4 20V10M10 20V4M16 20v-7M22 20V8"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z"/>',
  flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A2 2 0 006.2 21h11.6a2 2 0 001.7-2.5L14 9V3"/><path d="M7.5 15h9"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  dl: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  moon: '<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>',
};
const svg = (k, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;

const NAV = [
  ["", "ภาพรวม", "home"], ["weekday", "ตามวัน", "cal"], ["compare", "เปรียบเทียบ", "cmp"],
  ["predict", "เชิงทดลอง", "spark"], ["sources", "เลขหลายสำนัก", "list"], ["backtest", "Backtest", "chart"], ["history", "ผลย้อนหลัง", "list"], ["admin", "ผู้ดูแล", "shield"],
];
document.getElementById("nav").innerHTML = NAV.map(([p, t, i]) => `<a href="#/${p}" data-p="${p}">${svg(i)}<span>${t}</span></a>`).join("");

/* ---------- แอปบนมือถือ: แถบเมนูล่าง + แผ่นเมนูเพิ่มเติม ---------- */
const TITLES = { "": "Thai LottoX", weekday: "สถิติตามวัน", compare: "เปรียบเทียบเลข", predict: "อันดับเชิงทดลอง", backtest: "Backtest", history: "ผลย้อนหลัง", sources: "เลขเด่นหลายสำนัก", sourcehistory: "เลขหลายสำนักย้อนหลัง", admin: "ผู้ดูแลระบบ" };
const TABS = [["", "หน้าแรก", "home"], ["weekday", "ตามวัน", "cal"], ["predict", "ทดลอง", "spark"], ["history", "ย้อนหลัง", "list"]];
const MORE = ["sources", "sourcehistory", "compare", "backtest", "admin"];
const $tab = document.getElementById("tabbar"), $sheet = document.getElementById("sheet"), $sheetBg = document.getElementById("sheetBg");
if ($tab) $tab.innerHTML = TABS.map(([p, t, i]) => `<a href="#/${p}" data-p="${p}">${svg(i)}<span>${t}</span></a>`).join("") +
  `<button type="button" id="moreBtn" aria-haspopup="dialog">${svg("more")}<span>เพิ่มเติม</span></button>`;

let deferredInstall = null;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
function openSheet() {
  if (!$sheet) return;
  const item = (href, icon, t, meta) => `<a href="${href}"><span class="ic">${svg(icon)}</span><span>${t}<span class="meta">${meta}</span></span></a>`;
  const canInstall = !isStandalone() && (deferredInstall || isIOS);
  $sheet.innerHTML = `<div class="grab"></div><h3>เมนู</h3>
    ${item("#/sources", "list", "เลขเด่นหลายสำนัก", "รวบรวมเลขจากหลายสำนัก พร้อมลิงก์ต้นทาง")}
    ${item("#/sourcehistory", "list", "เลขหลายสำนักย้อนหลัง", "ดูเลขที่เก็บไว้ของงวดก่อน ๆ")}
    ${item("#/compare", "cmp", "เปรียบเทียบเลข", "ดูเลขที่สนใจเทียบกับการสุ่ม")}
    ${item("#/backtest", "chart", "ผลทดสอบย้อนหลัง", "วิธีต่าง ๆ ดีกว่าการสุ่มไหม")}
    ${item("#/admin", "shield", "ผู้ดูแลระบบ", "สำหรับผู้ดูแลเท่านั้น")}
    <h3>การตั้งค่า</h3>
    <button type="button" class="row" id="sheetTheme"><span class="ic">${svg("moon")}</span><span>สลับโหมดสว่าง/มืด</span></button>
    ${canInstall ? `<button type="button" class="row" id="sheetInstall"><span class="ic">${svg("dl")}</span><span>ติดตั้งแอปลงหน้าโฮม<span class="meta">${deferredInstall ? "เปิดได้จากไอคอนเหมือนแอปทั่วไป" : "แตะปุ่มแชร์ แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”"}</span></span></button>` : ""}`;
  $sheet.hidden = false; $sheetBg.hidden = false;
  document.body.style.overflow = "hidden";
}
function closeSheet() {
  if (!$sheet || $sheet.hidden) return;
  $sheet.hidden = true; $sheetBg.hidden = true; document.body.style.overflow = "";
}
document.getElementById("moreBtn")?.addEventListener("click", openSheet);
$sheetBg?.addEventListener("click", closeSheet);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });
$sheet?.addEventListener("click", async (e) => {
  if (e.target.closest("a")) { closeSheet(); return; }
  const b = e.target.closest("button");
  if (!b) return;
  if (b.id === "sheetTheme") { toggleTheme(); closeSheet(); }
  if (b.id === "sheetInstall") { closeSheet(); await doInstall(); }
});

/* ---------- ติดตั้งลงหน้าโฮม (PWA) ---------- */
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; showInstallCard(); });
window.addEventListener("appinstalled", () => { deferredInstall = null; hideInstallCard(); });
async function doInstall() {
  if (deferredInstall) {
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch (e) { /* ignore */ }
    deferredInstall = null; hideInstallCard();
  } else if (isIOS) {
    alert("บน iPhone/iPad: เปิดด้วย Safari แล้วแตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรขึ้น) จากนั้นเลือก “เพิ่มไปยังหน้าจอโฮม”");
  }
}
function installDismissed() { try { return localStorage.getItem("installDismissed") === "1"; } catch (e) { return false; } }
function hideInstallCard() { const el = document.getElementById("install"); if (el) { el.hidden = true; el.innerHTML = ""; } }
function showInstallCard() {
  const el = document.getElementById("install");
  if (!el || isStandalone() || installDismissed() || currentPath() !== "") return hideInstallCard();
  if (!deferredInstall && !isIOS) return hideInstallCard();
  el.innerHTML = `<div class="install-card"><img src="icons/icon-192.png" alt="">
    <div class="t"><b>ติดตั้ง LottoX บนหน้าโฮม</b>${deferredInstall ? "เปิดได้เร็วเหมือนแอป เต็มจอ ไม่มีแถบเบราว์เซอร์" : "แตะปุ่มแชร์ใน Safari แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”"}</div>
    ${deferredInstall ? '<button type="button" class="btn" id="installBtn" style="width:auto;min-height:40px;padding:8px 14px">ติดตั้ง</button>' : ""}
    <button type="button" class="x" id="installX" aria-label="ปิด">×</button></div>`;
  el.hidden = false;
  document.getElementById("installBtn")?.addEventListener("click", doInstall);
  document.getElementById("installX")?.addEventListener("click", () => { try { localStorage.setItem("installDismissed", "1"); } catch (e) {} hideInstallCard(); });
}
if ("serviceWorker" in navigator && !LOCAL) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW", e)));
}

const skeleton = '<div class="skel" style="height:220px"></div><div class="skel"></div><div class="skel"></div>';
const missing = (what) => `<div class="card"><h3>ยังไม่มีข้อมูล</h3><p class="muted">ไม่พบข้อมูล “${esc(what)}” ใน Firestore — รัน pipeline แล้ว publish ก่อน (ดู README)</p></div>`;
const head = (title, sub, right = "") => `<div class="page-head"><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${right}</div>`;
const mDate = (iso) => {
  const d = new Date(iso + "T00:00:00+07:00");
  return `<span class="date"><b>${d.getDate()}</b><small>${d.toLocaleDateString("th-TH", { month: "short" })} ${String(d.getFullYear() + 543).slice(2)}</small></span>`;
};
const mRow = (iso, wd, first, b2, f3, l3) => `<li>${mDate(iso)}<div class="body"><div class="first">${esc(first)}</div>
  <div class="sub3">หน้า ${esc((f3 || []).join(" ") || "-")} · ท้าย ${esc((l3 || []).join(" ") || "-")}${wd ? ` · วัน${WD[wd] ?? ""}` : ""}</div></div>
  <div class="b2"><small>ท้าย 2</small><span class="pill-num">${esc(b2)}</span></div></li>`;
const metricsMap = async () => (await getDocument("analyses", "overview"))?.metrics ?? {};
const metricSelect = (metrics, sel, only) =>
  `<label class="field">ชนิดเลข<select id="m">${Object.entries(metrics).filter(([k]) => !only || only(k)).map(([k, v]) => `<option value="${esc(k)}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;

const sampleNotice = (a) =>
  a?.flags?.lowSample ? `<div class="alert">ตัวอย่างน้อย (${a.nDraws} งวด) ข้อสรุปไม่น่าเชื่อถือ</div>`
    : a?.flags?.sparseCells ? `<div class="alert info">ค่าคาดหวังต่อเลข ≈ ${fixed(a.expected)} ครั้ง (น้อยกว่า 5) — ความต่างของความถี่ส่วนใหญ่เป็นความผันผวนแบบสุ่ม</div>` : "";

// แถบช่วงความเชื่อมั่น: จุด = ค่าที่สังเกต, แถบ = CI 95%, เส้นประทอง = ค่าคาดหวังถ้าสุ่ม
function ciPlot(lo, hi, val, base, max, sig = false) {
  const p = (x) => (clamp01(x / max) * 100).toFixed(2);
  return `<div class="ci" role="img" aria-label="ค่า ${pct(val)} ช่วง ${pct(lo)}–${pct(hi)} ค่าคาดหวังถ้าสุ่ม ${pct(base)}"><div class="track"></div>
    <div class="range" style="left:${p(lo)}%;width:${(p(hi) - p(lo)).toFixed(2)}%"></div>
    <div class="base" style="left:${p(base)}%"></div><div class="dot${sig ? " sig" : ""}" style="left:${p(val)}%"></div></div>`;
}

/* ============================ pages ============================ */
async function pageOverview() {
  const [o, p] = await Promise.all([getDocument("analyses", "overview"), getDocument("predictions", "latest")]);
  if (!o) return missing("ภาพรวม");
  const upd = document.getElementById("updated");
  if (upd) upd.textContent = o.generatedAt ? new Date(o.generatedAt).toLocaleString("th-TH") : "-";
  const r = o.recent?.[0];
  const noEvidence = p?.backtestConclusion === "no_evidence_better_than_random";

  const hero = r ? `<section class="hero"><div class="hero-grid">
    <div>
      <div class="eyebrow">ผลล่าสุด</div>
      <h1>สลากกินแบ่งรัฐบาล งวด ${thDate(r.dateStr)} <span class="sub">· วัน${WD[r.weekday] ?? ""}</span></h1>
      <div class="sub">รางวัลที่ 1</div>
      <div class="digits" aria-label="รางวัลที่ 1 ${esc(r.first)}">${String(r.first).split("").map((d) => `<div class="digit">${esc(d)}</div>`).join("")}</div>
      <div class="prize-row">
        <div class="prize"><small>เลขหน้า 3 ตัว</small><b>${esc((r.front3 || []).join("  "))}</b></div>
        <div class="prize"><small>เลขท้าย 3 ตัว</small><b>${esc((r.last3 || []).join("  "))}</b></div>
        <div class="prize"><small>เลขท้าย 2 ตัว</small><b>${esc(r.bottom2)}</b></div>
      </div>
    </div>
    <aside class="hero-side">
      <div class="eyebrow">งวดถัดไป</div>
      ${p ? `<div class="big">${thDate(p.targetDate)}</div>
      <p>${p.targetDateEstimated === false ? '<span class="badge gold">กำหนดวันแล้ว</span>' : '<span class="badge">วันโดยประมาณ</span>'}</p>
      <p>อันดับเชิงทดลองสำหรับงวดนี้พร้อมดูแล้ว</p>
      <p><a href="#/predict" style="color:#f3d48a;font-weight:600">ดูหน้าเชิงทดลอง →</a></p>` : '<p>ยังไม่มีข้อมูลงวดถัดไป</p>'}
    </aside></div></section>` : "";

  const kpis = `<div class="kpis">
    <div class="card kpi"><div class="eyebrow">งวดในฐานข้อมูล</div><div class="v">${o.nDraws}<small>งวด</small></div></div>
    <div class="card kpi"><div class="eyebrow">ช่วงข้อมูล</div><div class="v">${thYear(o.dateFrom)}–${thYear(o.dateTo)}<small>พ.ศ.</small></div></div>
    <div class="card kpi"><div class="eyebrow">สรุป Backtest ล่าสุด</div><div class="v" style="margin-top:8px">${noEvidence ? '<span class="badge warn" style="font-size:.9rem;padding:4px 14px">ไม่ต่างจากการสุ่ม</span>' : p ? '<span class="badge info" style="font-size:.9rem;padding:4px 14px">ดูรายละเอียด</span>' : "-"}</div>
    <a class="faint" href="#/backtest" style="display:inline-block;margin-top:6px">ดูผลทดสอบ →</a></div></div>`;

  const rows = (o.recent || []).map((x) => `<tr><td>${thDate(x.dateStr)}</td><td>${WD[x.weekday] ?? ""}</td><td><span class="pill-num gold">${esc(x.first)}</span></td><td><span class="pill-num">${esc(x.bottom2)}</span></td><td class="mono">${esc((x.front3 || []).join(" "))}</td><td class="mono">${esc((x.last3 || []).join(" "))}</td></tr>`).join("");
  const wdv = Object.entries(o.weekdayDraws || {}).map(([d, n]) => [+d, n]);
  const maxN = Math.max(1, ...wdv.map(([, n]) => n));
  const bars = wdv.map(([d, n]) => `<div class="vbar"><b>${n}</b><div class="col${n ? "" : " zero"}" style="height:${Math.max(3, Math.round((n / maxN) * 104))}px"></div><span>${WD[d]}</span></div>`).join("");

  return `${hero}${kpis}
  <div class="grid-2 wide" style="margin-top:16px;align-items:start">
    <div class="card"><div class="card-head"><h3>5 งวดล่าสุด</h3><a class="faint" href="#/history">ดูทั้งหมด →</a></div>
      <div class="table-wrap d-only"><table><thead><tr><th>งวด</th><th>วัน</th><th>รางวัลที่ 1</th><th>ท้าย 2</th><th>หน้า 3</th><th>ท้าย 3</th></tr></thead><tbody>${rows}</tbody></table></div>
      <ul class="m-list m-only">${(o.recent || []).map((x) => mRow(x.dateStr, x.weekday, x.first, x.bottom2, x.front3, x.last3)).join("")}</ul></div>
    <div class="card"><div class="card-head"><h3>จำนวนงวดแยกตามวันในสัปดาห์</h3></div><div class="vbars">${bars}</div>
      <p class="muted" style="margin-top:10px">สลากออกวันที่ 1 และ 16 (มีข้อยกเว้นบางงวด) จึงมีงวดต่อวันในสัปดาห์น้อย ระวังการตีความสถิติรายวัน</p></div>
  </div>`;
}

function heatHtml(a) {
  const keys = Object.keys(a.counts);
  if (a.type === "digits") {
    return `<div class="tiles">${keys.sort().map((k) => `<div class="tile"><b>${esc(k)}</b><span>${a.counts[k]} งวด</span></div>`).join("")}</div>`;
  }
  if (keys.length !== 100) return `<p class="muted">เลข ${keys.length.toLocaleString("th-TH")} แบบ มีตัวอย่างน้อยเกินกว่าจะแสดงเป็นตาราง — ดูอันดับด้านล่าง</p>`;
  const max = Math.max(1, ...Object.values(a.counts));
  const cells = Object.entries(a.counts).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([k, c]) => {
    const t = c / max;
    return c === 0 ? `<div class="cell zero" title="${k}: ไม่เคยออก"><b>${k}</b><i>0</i></div>`
      : `<div class="cell${t > 0.55 ? " hi" : ""}" style="background:rgba(var(--heat),${(0.14 + 0.82 * t).toFixed(2)})" title="${k}: ${c} ครั้ง"><b>${k}</b><i>${c}</i></div>`;
  }).join("");
  return `<div class="heat" role="img" aria-label="ตารางความถี่เลข 00 ถึง 99">${cells}</div>
    <div class="legend"><span>น้อย</span><span class="ramp"></span><span>มาก (สูงสุด ${max} ครั้ง)</span></div>`;
}

const rankList = (title, arr, valFn, barFn, gold = false) => {
  const max = Math.max(1, ...arr.map(barFn));
  return `<div class="card flat"><h3 style="margin-bottom:8px">${title}</h3><ul class="rank">${arr.map((x) =>
    `<li><span class="k">${esc(x.key)}</span><span class="bar${gold ? " gold" : ""}"><i style="width:${Math.max(2, (barFn(x) / max) * 100)}%"></i></span><span class="v">${valFn(x)}</span></li>`).join("")}</ul></div>`;
};

async function pageWeekday(q) {
  const metrics = await metricsMap();
  const metric = q.get("m") || "bottom2", scope = q.get("s") || "all";
  const a = await getDocument("analyses", `${metric}__${scope}`);
  const chips = `<div class="chips scroll" role="group" aria-label="เลือกวัน">${SCOPES.map((s) => `<button type="button" class="chip${s === scope ? " on" : ""}" data-s="${s}" aria-pressed="${s === scope}">${scopeLabel(s)}</button>`).join("")}</div>`;
  const controls = `<div class="card"><div class="controls">${metricSelect(metrics, metric)}<div class="field">วันออกรางวัล${chips}</div></div></div>`;
  if (!a) return head("สถิติตามวัน", "ความถี่ของเลขแยกตามวันในสัปดาห์") + controls + missing(`${metric}/${scope}`);
  const gapVal = (x) => (x.gap >= a.nDraws ? "ไม่เคยออก" : `${x.gap} งวด`);
  const stats = `<div class="chips" style="margin-bottom:12px"><span class="badge info">${esc(scopeLabel(scope))}</span><span class="badge">${a.nDraws} งวด</span><span class="badge">${thDate(a.dateFrom)} – ${thDate(a.dateTo)}</span><span class="badge gold">คาดถ้าสุ่ม ≈ ${fixed(a.expected)} ครั้ง/เลข</span>${a.chi2 ? `<span class="badge${a.chi2.valid ? "" : " warn"}" title="ทดสอบความสม่ำเสมอของการกระจาย">χ² p ≈ ${fixed(a.chi2.p, 3)}${a.chi2.valid ? "" : " (ใช้ไม่ได้: ค่าคาดหวังต่ำ)"}</span>` : ""}</div>`;
  return head("สถิติตามวัน", "ความถี่ของเลขแยกตามวันในสัปดาห์ — เชิงพรรณนา ไม่ใช่การพยากรณ์") + controls +
    `<div class="stack" style="margin-top:16px">${sampleNotice(a)}
    <div class="card"><div class="card-head"><h3>${esc(a.label)}</h3></div>${stats}${heatHtml(a)}</div>
    <div class="grid-3">${rankList("ออกบ่อยสุด (เลขเด่น)", a.topFreq, (x) => `${x.count} ครั้ง`, (x) => x.count)}
      ${rankList("ออกน้อยสุด", a.bottomFreq, (x) => `${x.count} ครั้ง`, (x) => x.count)}
      ${rankList("ไม่ออกนานสุด (เลขดับ)", a.longestGap, gapVal, (x) => x.gap, true)}</div>
    <p class="muted">เป็นสถิติเชิงพรรณนา ไม่ได้บอกว่างวดหน้าจะออกเลขอะไร · ถ้าเลขหลายตัวมีค่าเท่ากัน ลำดับที่แสดงเรียงตามตัวเลข</p></div>`;
}

async function pageCompare(q) {
  const metrics = await metricsMap();
  const metric = q.get("m") || "bottom2";
  const nums = (q.get("n") || "").split(/[\s,]+/).filter(Boolean).slice(0, 5);
  const controls = `<div class="card"><div class="controls">${metricSelect(metrics, metric)}
    <label class="field" style="flex:1 1 240px">เลข (คั่นด้วยเว้นวรรคหรือคอมมา สูงสุด 5 ตัว)<input id="n" value="${esc(nums.join(" "))}" placeholder="เช่น 07 48 91" inputmode="numeric" autocomplete="off"></label>
    <button type="button" class="btn" id="go">เปรียบเทียบ</button></div></div>`;
  if (!nums.length) return head("เปรียบเทียบเลข", "ดูสัดส่วนที่เคยออก เทียบกับค่าที่คาดถ้าสุ่ม") + controls + `<div class="card" style="margin-top:16px"><p class="muted">ใส่เลขที่ต้องการเปรียบเทียบ แล้วกด “เปรียบเทียบ”</p></div>`;
  const docs = await Promise.all(SCOPES.map((s) => getDocument("analyses", `${metric}__${s}`)));
  const cards = nums.map((n) => {
    const rows = docs.map((a, i) => {
      if (!a) return null;
      if (a.counts[n] === undefined) return { s: SCOPES[i], bad: true };
      const k = a.counts[n], tot = a.type === "digits" ? a.nDraws : a.nObservations, [lo, hi] = wilson(k, tot);
      return { s: SCOPES[i], k, n: a.nDraws, val: k / tot, lo, hi, base: a.expected / tot };
    }).filter(Boolean);
    const max = Math.max(0.0001, ...rows.filter((r) => !r.bad).map((r) => Math.max(r.hi, r.base))) * 1.05;
    const body = rows.map((r) => r.bad ? `<tr><td>${scopeLabel(r.s)}</td><td colspan="5" class="muted">รูปแบบเลขไม่ตรงกับชนิดที่เลือก</td></tr>`
      : `<tr><td>${scopeLabel(r.s)}</td><td class="num">${r.k}/${r.n}</td><td class="num"><b>${pct(r.val)}</b></td><td>${ciPlot(r.lo, r.hi, r.val, r.base, max)}</td><td class="num">${pct(r.base)}</td></tr>`).join("");
    return `<div class="card"><div class="card-head"><h3><span class="pill-num gold" style="font-size:1.1rem">${esc(n)}</span></h3></div>
      <div class="table-wrap"><table><thead><tr><th>ขอบเขต</th><th class="num">ออก/งวด</th><th class="num">สัดส่วน</th><th>ช่วงเชื่อมั่น 95%</th><th class="num">คาดถ้าสุ่ม</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  }).join("");
  return head("เปรียบเทียบเลข", "ดูสัดส่วนที่เคยออก เทียบกับค่าที่คาดถ้าสุ่ม") + controls +
    `<div class="stack" style="margin-top:16px">${cards}
    <div class="alert info"><b>วิธีอ่าน:</b> จุด = สัดส่วนที่เคยออก · แถบ = ช่วงเชื่อมั่น 95% · เส้นประทอง = ค่าที่คาดถ้าสุ่ม ถ้าเส้นประอยู่ในแถบ แปลว่าไม่มีหลักฐานว่าต่างจากการสุ่ม (และการดูหลายเลข/หลายวันพร้อมกันทำให้เจอ “ความต่าง” โดยบังเอิญได้ง่าย)</div></div>`;
}

const STRAT = {
  freq: ["ความถี่สะสม", "เลขที่เคยออกบ่อยสุดตลอดประวัติ"],
  ewma: ["ถ่วงน้ำหนักงวดล่าสุด", "ให้น้ำหนักงวดใหม่มากกว่างวดเก่า"],
  gap: ["ไม่ออกนานสุด", "เลขที่ห่างจากการออกครั้งล่าสุดนานสุด"],
  random_control: ["สุ่ม (ตัวควบคุม)", ""],
};

async function pagePredict() {
  const [p, run, metrics] = await Promise.all([getDocument("predictions", "latest"), getDocument("model_runs", "latest"), metricsMap()]);
  if (!p) return head("เชิงทดลอง", "") + missing("การคาดการณ์");
  const cards = Object.entries(p.rankings).map(([m, by]) => {
    const r = run?.results?.find((x) => x.metric === m);
    const digits = Object.values(by)[0]?.[0]?.num?.length ?? 2;
    const base = 1 / Math.pow(10, digits);
    const cols = Object.entries(by).map(([s, arr]) => {
      const st = r?.strategies?.[s];
      const balls = arr.map((x) => {
        const never = s === "gap" && x.score >= (r?.nSeq ?? Infinity);
        const small = s === "gap" ? (never ? "ไม่เคยออก" : `${x.score} งวด`) : pct(x.score, 2);
        return `<div class="nball${never ? " never" : ""}"><b>${esc(x.num)}</b><small>${small}</small></div>`;
      }).join("");
      return `<div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><h3>${STRAT[s]?.[0] ?? s}</h3>${st?.significant ? '<span class="badge ok">ผ่านเกณฑ์</span>' : '<span class="badge warn">ไม่ต่างจากสุ่ม</span>'}</div>
        <p class="faint">${s === "gap" ? "จำนวนงวดที่ไม่ออกต่อเนื่อง (เรียงตามลำดับเลขเมื่อค่าเท่ากัน)" : `สัดส่วนที่เคยออก (ฐานสุ่ม ${pct(base, 2)})`}</p>
        <div class="nums">${balls}</div>
        <p class="faint">Backtest โดน ${st ? pct(st.hitRate, 1) : "-"} · สุ่ม ${st ? pct(st.expected, 1) : "-"}</p></div>`;
    }).join("");
    return `<div class="card"><div class="card-head"><h3>${esc(metrics[m] ?? m)}</h3><span class="badge">${p.k} เลขต่อวิธี</span></div><div class="grid-3" style="gap:22px">${cols}</div></div>`;
  }).join("");
  const noEv = p.backtestConclusion === "no_evidence_better_than_random";
  return head("อันดับเชิงทดลอง", `สำหรับงวด ${thDate(p.targetDate)} ${p.targetDateEstimated === false ? "" : '<span class="badge">วันโดยประมาณ (GLO อาจเลื่อน)</span>'}`, '<span class="badge gold">เชิงทดลอง</span>') +
    `<div class="stack"><div class="banner neutral"><div class="ico">${svg("flask")}</div><div><h3>${noEv ? "ไม่มีหลักฐานว่าวิธีใดดีกว่าการสุ่ม" : "ผล backtest ล่าสุด"}</h3>
      <p class="muted" style="margin-top:4px">${esc(p.backtestText)}</p><p class="muted">${esc(p.disclaimer)}</p>
      <p class="muted">ตัวเลขด้านล่างคือ “อันดับตามกฎของแต่ละวิธี” ไม่ใช่เลขที่มีโอกาสสูงกว่าเลขอื่น</p></div></div>${cards}</div>`;
}

async function pageBacktest() {
  const r = await getDocument("model_runs", "latest");
  if (!r) return head("Backtest", "") + missing("ผล backtest");
  const noEv = r.conclusion === "no_evidence_better_than_random";
  const banner = `<div class="banner ${noEv ? "neutral" : ""}"><div class="ico">${svg(noEv ? "info" : "chart")}</div><div><h3>${noEv ? "ไม่มีหลักฐานว่าดีกว่าการสุ่ม" : "ผลสรุป"}</h3><p class="muted" style="margin-top:4px">${esc(r.conclusionText)}</p>
    <div class="chips" style="margin-top:10px"><span class="badge">${r.dataRange.nDraws} งวด</span><span class="badge">${thDate(r.dataRange.from)} – ${thDate(r.dataRange.to)}</span><span class="badge">เลือก ${r.config.k} เลข/งวด</span><span class="badge">ฝึก ${r.config.min_train} งวดแรก</span><span class="badge" title="Bonferroni">เกณฑ์ p = ${r.config.alphaCorrected.toFixed(4)}</span></div></div></div>`;
  const cards = r.results.map((x) => {
    if (x.skipped) return `<div class="card"><h3>${esc(x.label)}</h3><p class="muted">${esc(x.skipped)}</p></div>`;
    const sv = Object.entries(x.strategies);
    const max = Math.max(0.0001, ...sv.map(([, v]) => Math.max(v.ci95[1], v.expected))) * 1.05;
    const rows = sv.map(([s, v]) => `<tr><td><b>${STRAT[s]?.[0] ?? s}</b></td><td>${ciPlot(v.ci95[0], v.ci95[1], v.hitRate, v.expected, max, v.significant)}</td>
      <td class="num">${v.hits}/${v.nTests}</td><td class="num"><b>${pct(v.hitRate, 1)}</b></td><td class="num">${fixed(v.pValue, 3)}</td>
      <td>${s === "random_control" ? '<span class="badge">ตัวควบคุม</span>' : v.significant ? '<span class="badge ok">ผ่านเกณฑ์</span>' : '<span class="badge warn">ไม่ต่างจากสุ่ม</span>'}</td></tr>`).join("");
    const ll = sv.filter(([, v]) => v.meanLogLoss).map(([s, v]) => `<tr><td>${STRAT[s]?.[0] ?? s}</td><td class="num">${fixed(v.meanLogLoss, 3)}</td><td class="num">${fixed(v.uniformLogLoss, 3)}</td></tr>`).join("");
    return `<div class="card"><div class="card-head"><h3>${esc(x.label)}</h3><span class="badge gold">สุ่มคาด ${pct(sv[0][1].expected, 1)}</span></div>
      <div class="table-wrap"><table class="bt"><thead><tr><th>วิธี</th><th>อัตราโดน เทียบสุ่ม</th><th class="num">โดน/ทดสอบ</th><th class="num">อัตราโดน</th><th class="num">p (≥สุ่ม)</th><th>สถานะ</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${ll ? `<details style="margin-top:10px"><summary class="muted" style="cursor:pointer">log-loss (ต่ำกว่าฐาน = ประมาณความน่าจะเป็นได้ดีกว่าการเดาเท่ากันทุกเลข)</summary><table style="margin-top:6px"><thead><tr><th>วิธี</th><th class="num">log-loss</th><th class="num">ฐาน (สม่ำเสมอ)</th></tr></thead><tbody>${ll}</tbody></table></details>` : ""}</div>`;
  }).join("");
  return head("ผลทดสอบย้อนหลัง (Walk-forward Backtest)", "เทียบแต่ละวิธีกับการสุ่ม โดยใช้เฉพาะข้อมูลก่อนงวดที่ทดสอบ") +
    `<div class="stack">${banner}${cards}<div class="alert info"><b>วิธีอ่าน:</b> จุด = อัตราโดน · แถบ = ช่วงเชื่อมั่น 95% · เส้นประทอง = ค่าที่คาดถ้าสุ่ม · ค่า p เดี่ยว ๆ ที่ &lt; 0.05 เกิดในข้อมูลสุ่มได้เมื่อทดสอบหลายครั้ง จึงใช้เกณฑ์ที่ปรับแล้ว (Bonferroni)</div></div>`;
}

let hist = { items: [], next: null };
async function pageHistory(more = false) {
  if (!more) hist = { items: [], next: null };
  const r = await listDraws(20, more ? hist.next : null);
  hist = { items: [...hist.items, ...r.items], next: r.next };
  const rows = hist.items.map((d) => `<tr><td>${thDate(d.dateStr)}</td><td>${WD[d.weekday] ?? ""}</td><td><span class="pill-num gold">${esc(d.prizes?.FIRST?.[0])}</span></td><td><span class="pill-num">${esc(d.prizes?.TWO?.[0])}</span></td><td class="mono">${esc((d.prizes?.THREE_FIRST || []).join(" "))}</td><td class="mono">${esc((d.prizes?.THREE_LAST || []).join(" "))}</td></tr>`).join("");
  return head("ผลย้อนหลัง", `แสดงแล้ว ${hist.items.length} งวด (ใหม่ → เก่า)`) +
    `<div class="card"><div class="table-wrap d-only"><table><thead><tr><th>งวด</th><th>วัน</th><th>รางวัลที่ 1</th><th>ท้าย 2</th><th>หน้า 3</th><th>ท้าย 3</th></tr></thead><tbody>${rows}</tbody></table></div>
    <ul class="m-list m-only">${hist.items.map((d) => mRow(d.dateStr, d.weekday, d.prizes?.FIRST?.[0], d.prizes?.TWO?.[0], d.prizes?.THREE_FIRST, d.prizes?.THREE_LAST)).join("")}</ul>
    ${hist.next ? '<div style="text-align:center;margin-top:14px"><button type="button" class="btn ghost" id="more">โหลดเพิ่ม</button></div>' : ""}</div>`;
}

/* ---- admin ---- */
let authSub = false, authState = null, adminSrc = null;
const currentPath = () => location.hash.replace(/^#\/?/, "").split("?")[0];
function adminHtml() {
  const src = adminSrc;
  const info = src ? `<div class="chips" style="margin:8px 0"><span class="badge info">${esc(src.name)}</span><span class="badge">${src.rowCount} งวด</span><span class="badge">งวดล่าสุด ${esc(src.lastDrawDate)}</span><span class="badge ${src.status === "ok" ? "ok" : "warn"}">${esc(src.status)}</span></div>` : '<p class="muted">ยังไม่มีข้อมูลสถานะแหล่งข้อมูล</p>';
  const { u, admin } = authState;
  const body = !u ? `${info}<button type="button" class="btn" id="login">เข้าสู่ระบบด้วย Google</button>`
    : !admin ? `<p>${esc(u.email)} ไม่มีสิทธิ์ผู้ดูแล</p><button type="button" class="btn ghost" id="logout">ออกจากระบบ</button>`
      : `<p>${esc(u.email)} <span class="badge ok">ผู้ดูแล</span></p>${info}
        <h3 style="margin-top:14px">นำเข้า CSV (สำรอง)</h3>
        <p class="muted">คอลัมน์: date,first,bottom2,front3,last3 (front3/last3 คั่นด้วยเว้นวรรค) · เลขต้องเป็นข้อความ เก็บศูนย์นำหน้า · หลังนำเข้าต้องรัน pipeline เพื่ออัปเดตสถิติ</p>
        <input type="file" id="csv" accept=".csv"><p id="msg" class="muted"></p>
        <button type="button" class="btn ghost" id="logout">ออกจากระบบ</button>`;
  return head("ผู้ดูแลระบบ", "จัดการข้อมูลและสิทธิ์") + `<div class="card">${body}</div>`;
}
async function pageAdmin() {
  if (LOCAL) return head("ผู้ดูแลระบบ", "") + '<div class="card">โหมดพรีวิว (?local) ไม่รองรับหน้าผู้ดูแล</div>';
  adminSrc = await getDocument("data_sources", "draws_archive").catch(() => null);
  if (!authSub) {
    authSub = true;
    onUser((u, admin) => { authState = { u, admin }; if (currentPath() === "admin") $app.innerHTML = adminHtml(); }).catch((e) => console.error(e));
  }
  return authState ? adminHtml() : head("ผู้ดูแลระบบ", "") + '<div class="skel"></div>';
}
async function importCsv(file, msg) {
  try {
    const lines = (await file.text()).replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    const hd = lines.shift().split(",").map((x) => x.trim());
    const docs = lines.filter(Boolean).map((l) => {
      const c = Object.fromEntries(l.split(",").map((v, i) => [hd[i], v.trim()]));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date)) throw new Error("วันที่ต้องเป็น YYYY-MM-DD: " + c.date);
      if (!/^\d{6}$/.test(c.first) || !/^\d{2}$/.test(c.bottom2)) throw new Error("รูปแบบเลขไม่ถูกต้อง: " + c.date);
      const f3 = (c.front3 || "").split(/\s+/).filter(Boolean), l3 = (c.last3 || "").split(/\s+/).filter(Boolean);
      if ([...f3, ...l3].some((x) => !/^\d{3}$/.test(x))) throw new Error("เลข 3 ตัวไม่ถูกต้อง: " + c.date);
      const wd = new Date(c.date + "T00:00:00Z").getUTCDay() || 7;
      return { id: c.date, dateStr: c.date, weekday: wd, rulesEra: c.date < "2015-09-01" ? "pre2015-09" : "post2015-09",
        prizes: { FIRST: [c.first], TWO: [c.bottom2], THREE_FIRST: f3, THREE_LAST: l3 },
        derived: { top3: c.first.slice(-3), top2: c.first.slice(-2), bottom2: c.bottom2 }, source: { sourceId: "manual_csv" }, schemaVersion: 1 };
    });
    msg.textContent = `กำลังเขียน ${docs.length} งวด…`;
    await writeDraws(docs);
    msg.textContent = `นำเข้าสำเร็จ ${docs.length} งวด`;
  } catch (err) { msg.textContent = "ผิดพลาด: " + err.message; }
}


/* ============================ เลขเด่นหลายสำนัก ============================ */
/* ---------- สรุปเลขประจำงวด (เชิงทดลอง) v2: แสดงเลขที่เลือก เหตุผล และคะแนน ---------- */
function picksCard(valid) {
  const groupKey = (r) => r.group || r.url;
  const G = new Set(valid.map(groupKey)).size;

  // เลข -> Map(กลุ่มแหล่งข้อมูล -> ชื่อผู้เผยแพร่)
  const votes = (field) => {
    const m = new Map();
    for (const row of valid) {
      for (const n of new Set(row[field] || [])) {
        if (!m.has(n)) m.set(n, new Map());
        m.get(n).set(groupKey(row), row.publisher || "-");
      }
    }
    return m;
  };
  const dv = votes("digits"), pv = votes("pairs");
  const cnt = (m, n) => (m.has(n) ? m.get(n).size : 0);
  // ชื่อผู้เผยแพร่ พร้อมจำนวนกลุ่มถ้าซ้ำ เช่น "Postjung ×2, Thaiger"
  const who = (m, n) => {
    if (!m.has(n)) return [];
    const c = new Map();
    for (const name of m.get(n).values()) c.set(name, (c.get(name) || 0) + 1);
    return [...c].map(([name, k]) => (k > 1 ? `${name} ×${k}` : name));
  };
  const byScore = (a, b) => b.s - a.s || a.n.localeCompare(b.n);

  const runScore = (n) => cnt(dv, n);
  const pairScore = (n) => cnt(pv, n) + cnt(dv, n[0]) + cnt(dv, n[1]);

  const runAll = [...dv.keys()].map((n) => ({ n, s: runScore(n) })).sort(byScore);
  const pairAll = [...pv.keys()].map((n) => ({ n, s: pairScore(n) })).sort(byScore);

  const run = runAll.slice(0, 2).map((x, i) => ({ ...x, tag: `เลขวิ่ง อันดับ ${i + 1}`, max: G, kind: "run" }));

  const two = [];
  if (pairAll[0]) {
    const first = pairAll[0];
    two.push({ ...first, tag: "เลข 2 ตัว อันดับ 1", max: G * 3, kind: "pair" });
    const rev = first.n[1] + first.n[0];
    if (rev !== first.n) two.push({ n: rev, s: pairScore(rev), tag: `เลขกลับของ ${first.n}`, max: G * 3, kind: "pair", reverse: true });
    else if (pairAll[1]) two.push({ ...pairAll[1], tag: "เลข 2 ตัว อันดับ 2", max: G * 3, kind: "pair" });
  }

  const line = (label, m, n, scoreCount) => {
    const names = who(m, n);
    return `<li><span class="sx-pk-l">${label}</span><span class="sx-pk-w">${
      names.length ? esc(names.join(", ")) : "ไม่มีแหล่งข้อมูลระบุ"
    }</span><b>+${scoreCount}</b></li>`;
  };

  const why = (x) => {
    if (x.kind === "run") return line(`เลข ${esc(x.n)} ถูกกล่าวถึงโดย ${cnt(dv, x.n)} กลุ่ม`, dv, x.n, cnt(dv, x.n));
    const direct = cnt(pv, x.n);
    const rows = [
      line(`ระบุเลข ${esc(x.n)} ตรง ๆ ${direct} กลุ่ม`, pv, x.n, direct),
      line(`เลขวิ่ง ${esc(x.n[0])} (${cnt(dv, x.n[0])} กลุ่ม)`, dv, x.n[0], cnt(dv, x.n[0])),
      line(`เลขวิ่ง ${esc(x.n[1])} (${cnt(dv, x.n[1])} กลุ่ม)`, dv, x.n[1], cnt(dv, x.n[1])),
    ];
    return rows.join("");
  };

  const tieNote = (x, all) => {
    const others = all.filter((y) => y.s === x.s && y.n !== x.n).length;
    return others > 0
      ? `<p class="sx-pk-tie">คะแนนเท่ากับเลขอื่นอีก ${others} ตัว จึงเรียงจากเลขน้อยไปมาก (เป็นเพียงกติกาตัดสิน ไม่ใช่ความเหนือกว่า)</p>`
      : "";
  };

  const item = (x, all) => {
    const pct = x.max > 0 ? Math.min(100, Math.round((x.s / x.max) * 100)) : 0;
    return `<div class="sx-pk">
      <div class="sx-pk-top">
        <b class="sx-pk-num">${esc(x.n)}</b>
        <div class="sx-pk-meta"><small>${esc(x.tag)}</small><strong>คะแนน ${x.s} / ${x.max}</strong></div>
      </div>
      <div class="sx-pk-bar" role="img" aria-label="คะแนน ${x.s} จาก ${x.max}"><i style="width:${pct}%"></i></div>
      <ul class="sx-pk-why">${why(x)}</ul>
      ${x.reverse ? '<p class="sx-pk-tie">เลือกเลขกลับเพราะต้องการอย่างละ 2 ตัว คะแนนคำนวณด้วยสูตรเดียวกัน ไม่ได้แปลว่าเลขกลับมีโอกาสมากกว่า</p>' : ""}
      ${tieNote(x, x.kind === "run" ? runAll : pairAll)}
    </div>`;
  };

  const section = (title, list, all) => `<div class="sx-pick-sec"><h4>${title}</h4>${
    list.length ? `<div class="sx-pk-list">${list.map((x) => item(x, all)).join("")}</div>` : '<p class="sx-none">ยังไม่มีข้อมูลพอ</p>'
  }</div>`;

  const top5 = (all) => (all.length ? all.slice(0, 5).map((x) => `<span class="sx-pk-chip">${esc(x.n)} <em>${x.s}</em></span>`).join("") : "-");

  return `<section class="card sx-pick">
    <div class="sx-pick-head"><h3>สรุปเลขประจำงวด</h3><span class="sx-badge">เชิงทดลอง</span></div>
    <p class="sx-pick-sub">จากทั้งหมด ${G} กลุ่มแหล่งข้อมูล · แต่ละกลุ่มให้เสียงต่อเลขได้ไม่เกิน 1 ครั้ง</p>
    ${section("เลขวิ่ง 2 ตัว", run, runAll)}
    ${section("เลข 2 ตัว 2 ตัวเลือก", two, pairAll)}
    <p class="sx-pick-3">เลข 3 ตัว: แหล่งข้อมูลที่รวบรวมไม่ได้ระบุเลข 3 ตัว จึงไม่สร้างขึ้นเอง</p>
    <details><summary>ดูอันดับ 5 อันดับแรกและวิธีคำนวณ</summary>
      <p class="sx-pick-d"><strong>เลขวิ่ง:</strong> ${top5(runAll)}</p>
      <p class="sx-pick-d"><strong>เลข 2 ตัว:</strong> ${top5(pairAll)}</p>
      <p class="sx-pick-d">คะแนนเลขวิ่ง = จำนวนกลุ่มแหล่งข้อมูลที่พูดถึงเลขนั้น (สูงสุด ${G}) · คะแนนเลข 2 ตัว = จำนวนกลุ่มที่ระบุเลขคู่นั้นตรง ๆ + คะแนนเลขวิ่งของแต่ละหลัก (สูงสุด ${G * 3}) · แผ่นรวมเดียวกันนับเป็น 1 กลุ่ม · ข้อมูลยังไม่แยกบน/ล่าง จึงไม่แสดงแยก</p>
    </details>
    <p class="sx-pick-warn">เป็นการสรุปความเห็นจากสำนักต่าง ๆ ไม่ใช่การคาดการณ์ ยังไม่เคยผ่านการทดสอบย้อนหลังว่าดีกว่าการสุ่ม สลากเป็นการสุ่ม เลขที่ได้คะแนนสูงไม่ได้มีโอกาสถูกรางวัลมากกว่าเลขอื่น ซื้อเท่าที่เสียได้</p>
  </section>`;
}


/* Experimental pick selector. Uses only explicitly labeled top/bottom source data. */
function playOptionsCard(valid) {
  const fields = [
    ['top3','3 ตัวบน',3], ['top2','2 ตัวบน',2], ['bottom2','2 ตัวล่าง',2]
  ];
  const sections = fields.map(([field,title,len]) => {
    const map = new Map();
    for (const row of valid) for (const n of new Set(row[field] || [])) {
      if (!new RegExp(`^\\d{${len}}$`).test(String(n))) continue;
      if (!map.has(n)) map.set(n,new Set());
      map.get(n).add(row.group || row.url);
    }
    const ranked=[...map].map(([n,g])=>({n,count:g.size})).sort((a,b)=>b.count-a.count||a.n.localeCompare(b.n)).slice(0,2);
    return `<section class="card" style="padding:16px"><h3>${title}</h3>${ranked.length ? ranked.map(x=>`<label style="display:flex;align-items:center;gap:12px;padding:10px 0;min-height:44px"><input type="checkbox" class="lotto-play-choice" data-kind="${field}" data-number="${esc(x.n)}"><strong style="font-size:1.4rem">${esc(x.n)}</strong><small>${x.count} กลุ่มแหล่งข้อมูล</small></label>`).join('') : '<p class="faint">ยังไม่มีเลขที่ระบุประเภทนี้โดยตรง</p>'}</section>`;
  }).join('');
  return `<div class="sx" style="margin:16px 0"><h3>เลือกชุดเลขที่สนใจ (เชิงทดลอง)</h3><p class="faint">เลือกเลขจากข้อมูลที่ระบุประเภทชัดเจนเท่านั้น ไม่เดาเลขบน/ล่างจากเลขรวม</p>${sections}<section class="card" style="padding:16px"><h3>รายการที่เลือก</h3><p id="lotto-play-selected" aria-live="polite">ยังไม่ได้เลือกเลข</p><button type="button" id="lotto-play-clear" class="btn">ล้างรายการ</button></section><p class="faint">ตัวเลขเป็นเพียงข้อมูลจากสำนัก ไม่ใช่คำแนะนำให้ซื้อหรือโอกาสถูกรางวัล</p></div>`;
}


/* Automatic source digest. Only explicitly categorized numbers are used. */
/* ---------- สรุปเลขอัตโนมัติ v3: ชื่อผู้ให้เลข + เหตุผล + คะแนน + ป้ายเตือนเมื่อมาจากสำนักเดียว ---------- */
// ชื่อ "ผู้ให้เลข": ใช้ฟิลด์ giver ถ้ามี ไม่งั้นอ่านจากหัวข้อ "เลขเด็ด <ชื่อ> งวด/วันที่" ไม่ได้ก็ใช้หัวข้อสั้น ๆ หรือชื่อผู้เผยแพร่
function giverName(r) {
  if (r.giver) return String(r.giver);
  const t = String(r.source || "").trim();
  const m = t.match(/^เลขเด็ด\s+(.+?)\s+(?:งวด|\d{1,2}\s*[\/.]|\d{1,2}\s*(?:มกราคม|ม\.ค\.))/);
  if (m) return m[1].trim();
  const s = t.replace(/\s*[(（][^)）]*[)）]\s*/g, " ").trim();
  return s && s.length <= 30 ? s : r.publisher || "-";
}

function evidencePicksPanel(rows) {
  const keyOf = (r) => r.group || r.url;
  const G = new Set(rows.map(keyOf)).size;
  const cats = [
    { f: "top3", title: "3 ตัวบน", len: 3, kind: () => "ระบุเป็น 3 ตัวบน" },
    { f: "top2", title: "2 ตัวบน", len: 2, kind: () => "ระบุเป็น 2 ตัวบน" },
    { f: "bottom2", title: "2 ตัวล่าง", len: 2, kind: () => "ระบุเป็น 2 ตัวล่าง" },
    { f: "digits", title: "เลขวิ่ง", len: 1, kind: () => "ระบุเป็นเลขเด่น/เลขวิ่ง" },
    {
      f: "pairs", title: "เลข 2 ตัวรวม", len: 2,
      kind: (r, n) => ((r.top2 || []).includes(n) ? "ระบุเป็น 2 ตัวบน" : (r.bottom2 || []).includes(n) ? "ระบุเป็น 2 ตัวล่าง" : "ระบุเป็นเลข 2 ตัว"),
    },
  ];

  const build = (c) => {
    const ok = new RegExp("^\\d{" + c.len + "}$");
    const votes = new Map(); // เลข -> Map(กลุ่ม -> {names:Set, pub, kind})
    const providers = new Set();
    for (const r of rows) {
      for (const n of new Set((r[c.f] || []).map(String))) {
        if (!ok.test(n)) continue;
        providers.add(keyOf(r));
        if (!votes.has(n)) votes.set(n, new Map());
        const g = votes.get(n);
        if (!g.has(keyOf(r))) g.set(keyOf(r), { names: new Set(), pub: r.publisher || "-", kind: c.kind(r, n) });
        g.get(keyOf(r)).names.add(giverName(r));
      }
    }
    const ranked = [...votes].map(([n, g]) => ({ n, s: g.size, g })).sort((a, b) => b.s - a.s || a.n.localeCompare(b.n));
    const picks = ranked.slice(0, 2);
    const top = ranked.length ? ranked[0].s : 0;
    const hiddenTies = (p) => ranked.filter((x) => x.s === p.s && !picks.includes(x)).length;

    let notice = "";
    if (providers.size === 0) {
      notice = `<p class="xp-empty">ยังไม่มีสำนักที่ระบุประเภทนี้ชัดเจน จึงไม่สร้างเลขขึ้นเอง</p>`;
    } else if (providers.size === 1) {
      const who = [...ranked[0].g.values()][0];
      notice = `<p class="xp-warn">⚠ ข้อมูลหมวดนี้มาจากสำนักเดียว (${esc([...who.names].join(" / "))}) ตัวเลขทุกตัวได้คะแนนเท่ากัน ลำดับที่แสดงเรียงตามตัวเลข ไม่ได้แปลว่าตัวไหนเด่นกว่า</p>`;
    } else if (top === 1) {
      notice = `<p class="xp-warn">ยังไม่มีเลขที่หลายสำนักระบุตรงกัน คะแนนเท่ากันหมด ลำดับที่แสดงเรียงตามตัวเลข</p>`;
    }

    const pickHtml = picks
      .map((p) => {
        const pct = G > 0 ? Math.min(100, Math.round((p.s / G) * 100)) : 0;
        const why = [...p.g.values()]
          .map((v) => {
            const nm = [...v.names].join(" / ");
            return `<li><span>${esc(nm)}${nm !== v.pub ? ` <small>(${esc(v.pub)})</small>` : ""}</span><em>${esc(v.kind)}</em></li>`;
          })
          .join("");
        const hid = hiddenTies(p);
        return `<div class="xp-pick">
          <div class="xp-top"><b>${esc(p.n)}</b>
            <div class="xp-sc"><strong>${p.s} จาก ${G} กลุ่ม</strong>
              <div class="xp-bar" role="img" aria-label="คะแนน ${p.s} จาก ${G}"><i style="width:${pct}%"></i></div></div></div>
          <ul class="xp-why">${why}</ul>
          ${hid > 0 ? `<p class="xp-tie">คะแนนเท่ากับเลขอื่นอีก ${hid} ตัวที่ไม่ได้แสดง จึงเรียงจากเลขน้อยไปมาก</p>` : ""}
        </div>`;
      })
      .join("");

    return `<article class="card xp-cat">
      <header><h3>${c.title}</h3><span class="xp-meta">ข้อมูลจาก ${providers.size} กลุ่ม</span></header>
      ${notice}
      ${picks.length ? `<div class="xp-picks">${pickHtml}</div>` : ""}
    </article>`;
  };

  return `<style>
    .xp{margin:16px 0}
    .xp h2{font-size:1.2rem;margin:0 0 4px}
    .xp .xp-sub{font-size:.82rem;opacity:.75;margin:0 0 12px;line-height:1.5}
    .xp .xp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:12px}
    .xp .xp-cat{padding:14px;min-width:0;display:grid;gap:10px;align-content:start}
    .xp .xp-cat header{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
    .xp .xp-cat h3{margin:0;font-size:1rem}
    .xp .xp-meta{font-size:.72rem;opacity:.7}
    .xp .xp-warn{margin:0;font-size:.78rem;line-height:1.5;padding:8px 10px;border-radius:10px;background:rgba(212,160,23,.16);color:#b7791f}
    .xp .xp-empty{margin:0;font-size:.85rem;opacity:.7}
    .xp .xp-picks{display:grid;gap:10px}
    .xp .xp-pick{border:1px solid rgba(128,128,128,.3);border-radius:14px;padding:10px 12px;display:grid;gap:8px;min-width:0}
    .xp .xp-top{display:flex;align-items:center;gap:12px}
    .xp .xp-top b{font-size:2rem;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:.04em;min-width:56px}
    .xp .xp-sc{flex:1;min-width:0;display:grid;gap:4px}
    .xp .xp-sc strong{font-size:.9rem}
    .xp .xp-bar{height:8px;border-radius:999px;background:rgba(128,128,128,.22);overflow:hidden}
    .xp .xp-bar i{display:block;height:100%;background:#d4a017;border-radius:999px}
    .xp .xp-why{list-style:none;margin:0;padding:0;display:grid;gap:4px}
    .xp .xp-why li{display:flex;justify-content:space-between;gap:8px;font-size:.78rem;border-top:1px dashed rgba(128,128,128,.3);padding-top:4px;flex-wrap:wrap}
    .xp .xp-why li:first-child{border-top:0;padding-top:0}
    .xp .xp-why span{font-weight:600;overflow-wrap:anywhere;min-width:0}
    .xp .xp-why small{font-weight:400;opacity:.7}
    .xp .xp-why em{font-style:normal;opacity:.75}
    .xp .xp-tie{margin:0;font-size:.72rem;color:#b7791f;line-height:1.45}
    .sx .sx-via{font-size:.72rem;opacity:.7}
  </style>
  <section class="xp">
    <h2>สรุปเลขอัตโนมัติประจำงวด</h2>
    <p class="xp-sub">เลือกสูงสุดหมวดละ 2 เลขจากจำนวนกลุ่มแหล่งข้อมูลที่กล่าวถึง (รวม ${G} กลุ่ม) ชื่อที่แสดงคือผู้ให้เลข ส่วนวงเล็บคือผู้เผยแพร่ ไม่ใช่โอกาสถูกรางวัล ไม่มีการสร้างเลขกลับหรือเลข 3 ตัวเอง</p>
    <div class="xp-grid">${cats.map(build).join("")}</div>
  </section>`;
}

function autoPicksPanelOld(rows) {
  const kinds = [
    ['top3', '3 ตัวบน', 3], ['top2', '2 ตัวบน', 2],
    ['bottom2', '2 ตัวล่าง', 2], ['digits', 'เลขวิ่ง', 1], ['pairs', 'เลข 2 ตัวรวม', 2]
  ];
  const vote = (field, size) => {
    const counts = new Map();
    for (const r of rows) for (const n of new Set(r[field] || [])) {
      const v=String(n);
      if (!new RegExp('^[0-9]{'+size+'}$').test(v)) continue;
      if (!counts.has(v)) counts.set(v, new Set());
      counts.get(v).add(r.group || r.url);
    }
    return [...counts].map(([n, groups]) => ({n, score:groups.size}))
      .sort((a,b) => b.score-a.score || a.n.localeCompare(b.n)).slice(0,2);
  };
  const cards = kinds.map(([field,label,size]) => {
    const chosen=vote(field,size);
    return `<article class="card" style="padding:16px;min-width:0">
      <h3 style="margin:0 0 10px;font-size:1rem">${label}</h3>
      ${chosen.length ? `<div style="display:flex;flex-wrap:wrap;gap:8px">${chosen.map(x=>
        `<div style="border:1px solid rgba(128,128,128,.3);border-radius:12px;padding:10px 14px;min-width:82px;text-align:center"><b style="font-size:1.6rem">${esc(x.n)}</b><div style="font-size:.75rem">${x.score} กลุ่มสำนัก</div></div>`).join('')}</div>` : '<p style="font-size:.85rem;opacity:.7">รอข้อมูลที่ระบุประเภทนี้ชัดเจน</p>'}
    </article>`;
  }).join('');
  return `<section style="margin:16px 0"><h2 style="font-size:1.2rem">สรุปเลขอัตโนมัติประจำงวด</h2>
    <p style="font-size:.85rem;opacity:.75">เลือกสูงสุดหมวดละ 2 เลขจากจำนวนกลุ่มแหล่งข้อมูลที่กล่าวถึง (คะแนนเท่ากันเรียงเลขน้อยก่อน)</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px">${cards}</div>
    <details style="margin-top:12px"><summary>ที่มาและข้อจำกัด</summary><p style="font-size:.85rem">นับหนึ่งเสียงต่อกลุ่มแหล่งข้อมูลต่อเลข ไม่สร้างเลขกลับหรือเลข 3 ตัวเอง ข้อมูลเลขรวมไม่ถูกนำไปอ้างเป็นเลขบนหรือล่าง คะแนนเป็นเพียงจำนวนแหล่ง ไม่ใช่ความน่าจะเป็นถูกรางวัล</p></details>
  </section>`;
}

async function pageSources() {
  let feed;
  try {
    const response = await fetch("data/lotto-sources.json?v=" + Date.now(), { cache: "no-store" });
    if (!response.ok) throw new Error("ไม่พบไฟล์ข้อมูล");
    feed = await response.json();
  } catch (error) {
    return `<section class="card" style="padding:20px"><h2>เลขเด่นหลายสำนัก</h2><p>ยังโหลดข้อมูลไม่ได้: ${esc(error.message)}</p></section>`;
  }

  const valid = (feed.entries || []).filter((x) => x.date === feed.drawDate && typeof x.url === "string" && x.url.startsWith("https://"));

  // จำนวน "กลุ่มแหล่งข้อมูล" ต่อเลข (แผ่นรวมเดียวกันนับเป็น 1 กลุ่ม)
  const aggregate = (field) => {
    const map = new Map();
    for (const row of valid) {
      for (const number of new Set(row[field] || [])) {
        if (!map.has(number)) map.set(number, new Map());
        map.get(number).set(row.group || row.url, giverName(row));
      }
    }
    return [...map]
      .map(([number, groups]) => ({ number, count: groups.size, who: [...new Set(groups.values())] }))
      .sort((a, b) => b.count - a.count || a.number.localeCompare(b.number));
  };

  const chip = (x) =>
    `<div class="sx-chip${x.count >= 2 ? " hot" : ""}">
       <b>${esc(x.number)}</b>
       <span>${x.count} กลุ่ม</span>
       <small>${x.who.map(esc).join(", ")}</small>
     </div>`;

  const block = (field, title, hint) => {
    const items = aggregate(field);
    return `<section class="card sx-block">
      <h3>${title}</h3>
      <p class="sx-hint">${hint}</p>
      <div class="sx-chips">${items.length ? items.map(chip).join("") : '<p class="sx-empty">ยังไม่มีข้อมูล</p>'}</div>
    </section>`;
  };

  const groupSize = new Map();
  for (const r of valid) if (r.group) groupSize.set(r.group, (groupSize.get(r.group) || 0) + 1);

  const nums = (list) => (list && list.length ? list.map((n) => `<span class="sx-num">${esc(n)}</span>`).join("") : '<span class="sx-none">ไม่ระบุ</span>');

  const cards = valid
    .map(
      (x) => `<article class="card sx-card">
      <header>
        <span class="sx-pub">${esc(giverName(x))}</span><span class="sx-via">เผยแพร่โดย ${esc(x.publisher || "-")}</span>
        <span class="sx-date">เผยแพร่ ${thDate(x.published)}</span>
      </header>
      <h4>${esc(x.source)}</h4>
      <div class="sx-row"><label>เลขเด่น</label><div class="sx-nums">${nums(x.digits)}</div></div>
      <div class="sx-row"><label>2 ตัว</label><div class="sx-nums">${nums(x.pairs)}</div></div>
      ${x.group && groupSize.get(x.group) > 1 ? '<p class="sx-tag">แผ่นรวมเดียวกัน นับเป็น 1 กลุ่ม</p>' : ""}
      ${x.note ? `<p class="sx-note">${esc(x.note)}</p>` : ""}
      <a class="sx-link" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">อ่านต้นทาง ↗</a>
    </article>`
    )
    .join("");

  return `<style>
    .sx{display:grid;gap:14px}
    .sx .sx-head{padding:18px}
    .sx .sx-head h2{margin:4px 0 6px;font-size:1.25rem;line-height:1.3}
    .sx .sx-head p{margin:4px 0;font-size:.9rem}
    .sx details{margin-top:8px;font-size:.85rem}
    .sx summary{cursor:pointer;min-height:32px;display:flex;align-items:center;font-weight:600}
    .sx .sx-block{padding:16px}
    .sx .sx-block h3{margin:0}
    .sx .sx-hint{margin:2px 0 12px;font-size:.8rem;opacity:.7}
    .sx .sx-chips{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}
    .sx .sx-chip{border:1px solid rgba(128,128,128,.3);border-radius:14px;padding:10px 8px;text-align:center;display:flex;flex-direction:column;gap:2px;min-width:0}
    .sx .sx-chip b{font-size:1.7rem;line-height:1.1;font-variant-numeric:tabular-nums}
    .sx .sx-chip span{font-size:.8rem;font-weight:600}
    .sx .sx-chip small{font-size:.7rem;opacity:.7;overflow-wrap:anywhere}
    .sx .sx-chip.hot{border-color:#d4a017;background:rgba(212,160,23,.16)}
    .sx .sx-empty{margin:0;opacity:.7}
    .sx .sx-title{margin:6px 2px 0;font-size:1.05rem}
    .sx .sx-list{display:grid;gap:12px;grid-template-columns:1fr}
    .sx .sx-card{padding:14px;display:grid;gap:10px}
    .sx .sx-card header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
    .sx .sx-pub{font-weight:700;border:1px solid rgba(128,128,128,.35);border-radius:999px;padding:2px 12px;font-size:.85rem}
    .sx .sx-date{font-size:.75rem;opacity:.7}
    .sx .sx-card h4{margin:0;font-size:.95rem;line-height:1.4;overflow-wrap:anywhere}
    .sx .sx-row{display:grid;grid-template-columns:64px 1fr;gap:8px;align-items:start}
    .sx .sx-row label{font-size:.8rem;opacity:.7;padding-top:5px}
    .sx .sx-nums{display:flex;flex-wrap:wrap;gap:6px}
    .sx .sx-num{min-width:40px;text-align:center;padding:4px 10px;border-radius:10px;background:rgba(99,102,241,.14);font-weight:700;font-variant-numeric:tabular-nums}
    .sx .sx-none{font-size:.85rem;opacity:.6;padding-top:4px}
    .sx .sx-tag{margin:0;font-size:.75rem;color:#b7791f}
    .sx .sx-note{margin:0;font-size:.8rem;opacity:.75;line-height:1.5}
    .sx .sx-link{display:flex;align-items:center;justify-content:center;min-height:44px;border:1px solid rgba(128,128,128,.4);border-radius:12px;font-weight:600;text-decoration:none}
    .sx .sx-warn{font-size:.78rem;opacity:.75;margin:2px}
    .sx .sx-badge{font-size:.72rem;font-weight:700;padding:3px 10px;border-radius:999px;background:rgba(212,160,23,.2);color:#b7791f}
        .sx .sx-pick{padding:16px;border:1px solid #d4a017}
    .sx .sx-pick-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
    .sx .sx-pick-head h3{margin:0}
    .sx .sx-badge{font-size:.72rem;font-weight:700;padding:3px 10px;border-radius:999px;background:rgba(212,160,23,.2);color:#b7791f}
    .sx .sx-pick-sub{font-size:.78rem;opacity:.7;margin:4px 0 8px}
    .sx .sx-pick-sec h4{margin:14px 0 8px;font-size:.9rem}
    .sx .sx-pk-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:10px}
    .sx .sx-pk{border:1px solid rgba(128,128,128,.3);border-radius:14px;padding:12px;display:grid;gap:8px;min-width:0}
    .sx .sx-pk-top{display:flex;align-items:center;gap:12px}
    .sx .sx-pk-num{font-size:2.2rem;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:.04em;min-width:64px}
    .sx .sx-pk-meta{display:flex;flex-direction:column;gap:2px;min-width:0}
    .sx .sx-pk-meta small{font-size:.75rem;opacity:.75}
    .sx .sx-pk-meta strong{font-size:.95rem}
    .sx .sx-pk-bar{height:8px;border-radius:999px;background:rgba(128,128,128,.22);overflow:hidden}
    .sx .sx-pk-bar i{display:block;height:100%;background:#d4a017;border-radius:999px}
    .sx .sx-pk-why{list-style:none;margin:0;padding:0;display:grid;gap:6px}
    .sx .sx-pk-why li{display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:.78rem;border-top:1px dashed rgba(128,128,128,.3);padding-top:6px}
    .sx .sx-pk-why li:first-child{border-top:0;padding-top:0}
    .sx .sx-pk-l{grid-column:1;font-weight:600}
    .sx .sx-pk-w{grid-column:1;opacity:.7;overflow-wrap:anywhere}
    .sx .sx-pk-why li b{grid-column:2;grid-row:1 / span 2;align-self:center;font-variant-numeric:tabular-nums}
    .sx .sx-pk-tie{margin:0;font-size:.72rem;line-height:1.45;color:#b7791f}
    .sx .sx-pick-3{font-size:.78rem;opacity:.7;margin:12px 0 4px}
    .sx .sx-pick-d{font-size:.78rem;margin:6px 0;line-height:1.6}
    .sx .sx-pk-chip{display:inline-block;margin:2px 4px 2px 0;padding:2px 10px;border:1px solid rgba(128,128,128,.35);border-radius:999px;font-variant-numeric:tabular-nums}
    .sx .sx-pk-chip em{font-style:normal;opacity:.65;margin-left:4px}
    .sx .sx-pick-warn{font-size:.75rem;line-height:1.5;opacity:.8;margin:10px 0 0}
    @media(min-width:760px){.sx .sx-list{grid-template-columns:1fr 1fr}}
  </style>
  <div class="sx">
    <section class="card sx-head">
      <div class="eyebrow">รวบรวมเลขเด่นจากสื่อและสำนัก</div>
      <h2>เลขเด่นหลายสำนัก · งวด ${thDate(feed.drawDate)}</h2>
      <p>${valid.length} รายการ · ตรวจล่าสุด ${thDate(feed.updatedAt)}</p>
      <details><summary>วิธีนับและข้อจำกัด</summary>
        <p>เลขที่มาจากแผ่นเดียวกันนับเป็น 1 กลุ่ม เพื่อไม่ให้นับเสียงซ้ำ ข้อมูลคัดกรองจากบทความที่ตรวจสอบได้ ไม่ใช่การดึงสดจากทุกเว็บไซต์</p>
      </details>
    </section>
    
    <a href="#/sourcehistory" style="display:inline-block;margin:0 0 8px;font-weight:600">ดูเลขงวดก่อน ๆ →</a>
    ${evidencePicksPanel(valid)}
    ${block("digits", "เลขเด่น 1 หลัก", "กรอบสีทอง = ถูกกล่าวถึงตั้งแต่ 2 กลุ่มแหล่งข้อมูลขึ้นไป")}
    ${block("pairs", "เลข 2 ตัวที่ระบุโดยตรง", "ไม่รวมเลขกลับหรือเลขที่ผู้เขียนข่าวจับคู่เพิ่ม")}
    <h3 class="sx-title">แยกตามสำนัก (${valid.length})</h3>
    <div class="sx-list">${cards || '<p class="sx-empty">ยังไม่มีข้อมูลสำหรับงวดนี้</p>'}</div>
    <p class="sx-warn">คำเตือน: เป็นเพียงการรวบรวมความเห็นจากสำนักต่าง ๆ ไม่ใช่สถิติที่พิสูจน์แล้ว การออกรางวัลเป็นการสุ่ม และเลขที่ถูกพูดถึงบ่อยไม่ได้มีโอกาสออกมากขึ้น</p>
  </div>`;
}

/* ============================ router ============================ */
/* ============================ เลขหลายสำนักย้อนหลัง ============================ */
async function pageSourceHistory(q) {
  const STYLE = `<style>
    .ah{display:grid;gap:14px}
    .ah .ah-head{padding:16px}
    .ah .ah-head h2{margin:4px 0 6px;font-size:1.2rem;line-height:1.3}
    .ah .ah-head p{margin:4px 0;font-size:.85rem;line-height:1.5}
    .ah .ah-back{display:inline-block;font-weight:600;font-size:.9rem;margin-bottom:4px}
    .ah .ah-draws{display:flex;flex-wrap:wrap;gap:8px;max-height:9.5rem;overflow-y:auto;padding:2px}
    .ah .ah-draw{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:44px;padding:6px 12px;border:1px solid rgba(128,128,128,.4);border-radius:12px;text-decoration:none;font-weight:600;font-size:.85rem}
    .ah .ah-draw small{font-weight:400;font-size:.7rem;opacity:.7}
    .ah .ah-draw.on{border-color:#d4a017;background:rgba(212,160,23,.18)}
    .ah .ah-sum{padding:16px;display:grid;gap:10px}
    .ah .ah-sum h3{margin:0;font-size:1rem}
    .ah .ah-sum h4{margin:0 0 4px;font-size:.85rem}
    .ah .ah-sum p{margin:0;font-size:.8rem;line-height:1.5}
    .ah .ah-sum small,.ah .ah-muted{font-size:.75rem;opacity:.7}
    .ah .ah-ns{display:flex;flex-wrap:wrap;gap:6px}
    .ah .ah-n{display:inline-flex;align-items:baseline;gap:6px;padding:4px 10px;border-radius:10px;border:1px solid rgba(128,128,128,.3);font-variant-numeric:tabular-nums}
    .ah .ah-n b{font-size:1.15rem}
    .ah .ah-n i{font-style:normal;font-size:.7rem;opacity:.7}
    .ah .ah-n.hot{border-color:#d4a017;background:rgba(212,160,23,.16)}
    .ah details{font-size:.82rem}
    .ah summary{cursor:pointer;min-height:32px;display:flex;align-items:center;font-weight:600}
    .ah .ah-title{margin:4px 2px 0;font-size:1.05rem}
    .ah .ah-list{display:grid;gap:12px;grid-template-columns:1fr}
    .ah .ah-card{padding:14px;display:grid;gap:8px;min-width:0}
    .ah .ah-card header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
    .ah .ah-giver{font-weight:700;overflow-wrap:anywhere}
    .ah .ah-via{font-size:.72rem;opacity:.7}
    .ah .ah-date{font-size:.72rem;opacity:.7}
    .ah .ah-row{display:grid;grid-template-columns:72px 1fr;gap:8px;align-items:start}
    .ah .ah-row label{font-size:.78rem;opacity:.7;padding-top:4px}
    .ah .ah-num{min-width:38px;text-align:center;padding:3px 9px;border-radius:9px;background:rgba(99,102,241,.14);font-weight:700;font-variant-numeric:tabular-nums}
    .ah .ah-ev{margin:4px 0 0;padding-left:18px;font-size:.78rem;opacity:.85;overflow-wrap:anywhere}
    .ah .ah-link{display:flex;align-items:center;justify-content:center;min-height:44px;border:1px solid rgba(128,128,128,.4);border-radius:12px;font-weight:600;text-decoration:none}
    .ah .ah-warn{font-size:.75rem;line-height:1.5;opacity:.8;margin:2px}
    @media(min-width:760px){.ah .ah-list{grid-template-columns:1fr 1fr}}
  </style>`;

  // Firebase Hosting ส่ง index.html กลับมา (สถานะ 200) เมื่อไม่พบไฟล์ จึงต้องลอง parse เป็น JSON จริง
  const getJson = async (path) => {
    const res = await fetch(path + "?v=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.text();
    try { return JSON.parse(body); } catch (e) { throw new Error("ไม่พบไฟล์ข้อมูล"); }
  };
  const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const shell = (inner) => `${STYLE}<div class="ah">${inner}</div>`;

  let index = null;
  try { index = await getJson("data/archive/index.json"); } catch (e) { index = null; }
  const draws = index && Array.isArray(index.draws) ? index.draws.filter((d) => d && isDate(d.drawDate)) : [];
  if (!draws.length) {
    return shell(`<section class="card ah-head"><a class="ah-back" href="#/sources">← กลับหน้าเลขงวดล่าสุด</a>
      <h2>เลขหลายสำนักย้อนหลัง</h2>
      <p>ยังไม่มีข้อมูลย้อนหลัง ระบบจะเริ่มเก็บสำเนาของแต่ละงวดหลังรันตัวเก็บข้อมูลครั้งแรก</p></section>`);
  }

  const want = q && typeof q.get === "function" ? q.get("draw") : null;
  const cur = draws.find((d) => d.drawDate === want) || draws[0]; // ใช้เฉพาะงวดที่อยู่ใน index เท่านั้น

  let doc;
  try { doc = await getJson("data/archive/" + cur.drawDate + ".json"); } catch (e) {
    return shell(`<section class="card ah-head"><a class="ah-back" href="#/sources">← กลับหน้าเลขงวดล่าสุด</a>
      <h2>เปิดข้อมูลงวด ${esc(thDate(cur.drawDate))} ไม่ได้</h2><p>${esc(e.message)}</p></section>`);
  }
  const entries = (doc && Array.isArray(doc.entries) ? doc.entries : []).filter((x) => x && typeof x.url === "string" && x.url.startsWith("https://"));
  const keyOf = (r) => r.group || r.url;
  const giverName = (r) => {
    if (r.giver) return String(r.giver);
    const t = String(r.source || "").trim();
    const m = t.match(/^เลขเด็ด\s+(.+?)\s+(?:งวด|\d{1,2}\s*[\/.]|\d{1,2}\s*(?:มกราคม|ม\.ค\.))/);
    if (m) return m[1].trim();
    const s = t.replace(/\s*[(（][^)）]*[)）]\s*/g, " ").trim();
    return s && s.length <= 30 ? s : r.publisher || "-";
  };

  const tally = (field, len) => {
    const ok = new RegExp("^\\d{" + len + "}$");
    const m = new Map();
    for (const r of entries) {
      for (const n of new Set((Array.isArray(r[field]) ? r[field] : []).map(String))) {
        if (!ok.test(n)) continue;
        if (!m.has(n)) m.set(n, new Set());
        m.get(n).add(keyOf(r));
      }
    }
    return [...m].map(([n, g]) => ({ n, c: g.size })).sort((a, b) => b.c - a.c || a.n.localeCompare(b.n));
  };
  const chip = (x) => `<span class="ah-n${x.c >= 2 ? " hot" : ""}"><b>${esc(x.n)}</b><i>${x.c} กลุ่ม</i></span>`;
  const G = new Set(entries.map(keyOf)).size;

  const digitsAll = tally("digits", 1);
  const pairsAll = tally("pairs", 2);
  const block = (title, all) => {
    const common = all.filter((x) => x.c >= 2);
    return `<div><h4>${title}</h4>${
      common.length ? `<div class="ah-ns">${common.map(chip).join("")}</div>` : '<p class="ah-muted">ไม่มีเลขที่ 2 กลุ่มขึ้นไประบุตรงกัน</p>'
    }${all.length ? `<details><summary>ทุกเลขที่ถูกกล่าวถึง (${all.length})</summary><div class="ah-ns">${all.map(chip).join("")}</div></details>` : ""}</div>`;
  };
  const cats = [["top3", "3 ตัวบน", 3], ["top2", "2 ตัวบน", 2], ["bottom2", "2 ตัวล่าง", 2]]
    .map(([f, t, len]) => [t, tally(f, len)])
    .filter(([, l]) => l.length)
    .map(([t, l]) => `<div><h4>${t} <small>(ระบุประเภทชัดเจน)</small></h4><div class="ah-ns">${l.map(chip).join("")}</div></div>`)
    .join("");

  const nums = (list) => {
    const arr = Array.isArray(list) ? list.map(String) : [];
    return arr.length ? arr.map((n) => `<span class="ah-num">${esc(n)}</span>`).join("") : '<span class="ah-muted">ไม่ระบุ</span>';
  };
  const row = (label, list) => (Array.isArray(list) && list.length ? `<div class="ah-row"><label>${label}</label><div class="ah-ns">${nums(list)}</div></div>` : "");

  const cards = entries.map((x) => {
    const ev = Array.isArray(x.evidence) && x.evidence.length
      ? `<details><summary>ข้อความต้นทางที่ใช้ดึงเลข</summary><ul class="ah-ev">${x.evidence.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></details>` : "";
    return `<article class="card ah-card">
      <header><span class="ah-giver">${esc(giverName(x))}</span>
        <span class="ah-date">${esc(x.publisher || "-")}${isDate(x.published) ? " · เผยแพร่ " + esc(thDate(x.published)) : ""}</span></header>
      <div class="ah-row"><label>เลขเด่น</label><div class="ah-ns">${nums(x.digits)}</div></div>
      ${row("3 ตัวบน", x.top3)}${row("2 ตัวบน", x.top2)}${row("2 ตัวล่าง", x.bottom2)}
      <div class="ah-row"><label>2 ตัวรวม</label><div class="ah-ns">${nums(x.pairs)}</div></div>
      ${ev}
      <a class="ah-link" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">อ่านต้นทาง ↗</a>
    </article>`;
  }).join("");

  const drawChips = draws.map((d) => {
    const on = d.drawDate === cur.drawDate;
    return `<a class="ah-draw${on ? " on" : ""}" href="#/sourcehistory?draw=${esc(d.drawDate)}"${on ? ' aria-current="true"' : ""}>${esc(thDate(d.drawDate))}<small>${Number(d.entries) || 0} รายการ</small></a>`;
  }).join("");
  const oldest = draws[draws.length - 1].drawDate;
  const changed = isDate(doc && doc.lastChanged) ? ` · บันทึกล่าสุด ${esc(thDate(doc.lastChanged))}` : "";

  return shell(`
    <section class="card ah-head">
      <a class="ah-back" href="#/sources">← กลับหน้าเลขงวดล่าสุด</a>
      <div class="eyebrow">ข้อมูลที่เก็บไว้ดูย้อนหลัง</div>
      <h2>เลขหลายสำนักย้อนหลัง</h2>
      <p>เก็บแล้ว ${draws.length} งวด (เก่าสุด ${esc(thDate(oldest))}) เลือกงวดที่ต้องการดูด้านล่าง</p>
      <div class="ah-draws" role="navigation" aria-label="เลือกงวด">${drawChips}</div>
    </section>
    <section class="card ah-sum">
      <h3>งวด ${esc(thDate(cur.drawDate))}</h3>
      <p class="ah-muted">${entries.length} รายการ จาก ${G} กลุ่มแหล่งข้อมูล${changed}</p>
      ${block("เลขเด่น 1 หลักที่หลายกลุ่มตรงกัน", digitsAll)}
      ${block("เลข 2 ตัวที่หลายกลุ่มตรงกัน", pairsAll)}
      ${cats}
    </section>
    <h3 class="ah-title">แยกตามผู้ให้เลข (${entries.length})</h3>
    <div class="ah-list">${cards || '<p class="ah-muted">ไม่มีรายการในงวดนี้</p>'}</div>
    <p class="ah-warn">เป็นสำเนาที่ระบบบันทึกไว้ตามที่เก็บได้ในแต่ละงวด ยังไม่ได้เทียบกับผลรางวัลจริง และไม่ใช่สถิติที่พิสูจน์ว่าสำนักใดแม่น การออกรางวัลเป็นการสุ่ม เลขที่หลายกลุ่มตรงกันไม่ได้มีโอกาสถูกมากกว่าเลขอื่น</p>`);
}

const routes = { sourcehistory: pageSourceHistory, sources: pageSources, "": pageOverview, weekday: pageWeekday, compare: pageCompare, predict: pagePredict, backtest: pageBacktest, history: () => pageHistory(false), admin: pageAdmin };
let lastPath = null, token = 0;
async function render() {
  const [path, qs] = location.hash.replace(/^#\/?/, "").split("?");
  const q = new URLSearchParams(qs || "");
  document.querySelectorAll("#nav a").forEach((a) => {
    const on = a.dataset.p === path;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  document.querySelectorAll("#tabbar a").forEach((a) => a.classList.toggle("on", a.dataset.p === path));
  document.getElementById("moreBtn")?.classList.toggle("on", MORE.includes(path));
  const mt = document.getElementById("mtitle"); if (mt) mt.textContent = TITLES[path] ?? "Thai LottoX";
  closeSheet();
  showInstallCard();
  const my = ++token;
  if (path !== lastPath) { $app.innerHTML = skeleton; window.scrollTo?.(0, 0); }
  lastPath = path;
  try {
    const html = await (routes[path] ?? pageOverview)(q);
    if (my === token && html != null) $app.innerHTML = html;
  } catch (e) {
    console.error(e);
    if (my === token) $app.innerHTML = `<div class="card"><div class="alert err"><b>โหลดข้อมูลไม่สำเร็จ:</b> ${esc(e.message)}</div><p class="muted">ตรวจ firebase-config.js, Security Rules และว่าสร้าง database แล้วหรือยัง</p></div>`;
  }
}
const go = (extra) => {
  const p = new URLSearchParams(location.hash.split("?")[1] || "");
  Object.entries(extra).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
  const s = p.toString();
  location.hash = `#/${currentPath()}${s ? "?" + s : ""}`;
};

$app.addEventListener("change", (e) => {
  if (e.target.id === "m") go({ m: e.target.value });
  if (e.target.id === "csv" && e.target.files?.[0]) importCsv(e.target.files[0], document.getElementById("msg"));
});
$app.addEventListener("click", async (e) => {
  const t = e.target.closest?.("button,[data-s]");
  if (!t) return;
  if (t.dataset.s) go({ s: t.dataset.s });
  else if (t.id === "go") go({ n: document.getElementById("n").value.trim().replace(/\s+/g, ",") });
  else if (t.id === "more") { t.disabled = true; $app.innerHTML = await pageHistory(true); }
  else if (t.id === "login") signIn().catch((err) => alert(err.message));
  else if (t.id === "logout") signOutUser();
});
$app.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "n") document.getElementById("go").click(); });
function toggleTheme() {
  const r = document.documentElement, t = r.getAttribute("data-theme") === "dark" ? "light" : "dark";
  r.setAttribute("data-theme", t);
  try { localStorage.setItem("theme", t); } catch (e) { /* ignore */ }
}
document.getElementById("theme")?.addEventListener("click", toggleTheme);
window.addEventListener("hashchange", render);
render();

// Local-only selection; no purchases or external calls.
document.addEventListener("change", e => {
  if (!e.target.matches(".lotto-play-choice")) return;
  const choices=[...document.querySelectorAll(".lotto-play-choice:checked")];
  const out=document.getElementById("lotto-play-selected");
  if (out) out.textContent=choices.length ? choices.map(c=>({top3:"3 ตัวบน",top2:"2 ตัวบน",bottom2:"2 ตัวล่าง"}[c.dataset.kind]+": "+c.dataset.number)).join(" | ") : "ยังไม่ได้เลือกเลข";
});
document.addEventListener("click", e => {
  if (e.target.id!=="lotto-play-clear") return;
  document.querySelectorAll(".lotto-play-choice:checked").forEach(c=>c.checked=false);
  const out=document.getElementById("lotto-play-selected");
  if(out) out.textContent="ยังไม่ได้เลือกเลข";
});
