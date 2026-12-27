import { getDocument, listDraws, onUser, signIn, signOutUser, writeDraws, LOCAL } from "./data.js";

const $app = document.getElementById("app");
const WD = ["", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์", "อาทิตย์"];
const SCOPES = ["all", ...[1, 2, 3, 4, 5, 6, 7].map((i) => `wd${i}`)];
const scopeLabel = (s) => (s === "all" ? "ทุกวัน" : `วัน${WD[+s.slice(2)]}`);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (x, d = 2) => (x == null ? "-" : (x * 100).toFixed(d) + "%");
const fixed = (x, d = 2) => (x == null ? "-" : Number(x).toFixed(d));
const thDate = (iso) => new Date(iso + "T00:00:00+07:00").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
const wilson = (k, n, z = 1.96) => { if (!n) return [0, 1]; const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return [Math.max(0, c - h), Math.min(1, c + h)]; };
const sampleWarn = (a) => (a?.flags?.lowSample ? `<div class="warn">ตัวอย่างน้อย (${a.nDraws} งวด) ข้อสรุปไม่น่าเชื่อถือ</div>` : a?.flags?.sparseCells ? `<div class="warn">ค่าคาดหวังต่อเลข ≈ ${fixed(a.expected)} ครั้ง (น้อยกว่า 5) ความต่างของความถี่ส่วนใหญ่เป็นความผันผวนแบบสุ่ม</div>` : "");
const missing = (what) => `<div class="card">ยังไม่มีข้อมูล ${esc(what)} — รัน pipeline แล้ว publish ก่อน (ดู README)</div>`;
const metricSelect = (id, metrics, sel, only) => `<label>ชนิดเลข<select id="${id}">${Object.entries(metrics).filter(([k]) => !only || only(k)).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;

async function metricsMap() { return (await getDocument("analyses", "overview"))?.metrics ?? {}; }

// ---------- pages ----------
async function pageOverview() {
  const o = await getDocument("analyses", "overview");
  if (!o) return missing("ภาพรวม");
  document.getElementById("updated").textContent = o.generatedAt ? new Date(o.generatedAt).toLocaleString("th-TH") : "-";
  const rows = o.recent.map((r) => `<tr><td>${thDate(r.dateStr)}</td><td>วัน${WD[r.weekday]}</td><td class="mono">${esc(r.first)}</td><td class="mono">${esc(r.bottom2)}</td><td class="mono">${esc((r.front3 || []).join(" "))}</td><td class="mono">${esc((r.last3 || []).join(" "))}</td></tr>`).join("");
  const wd = Object.entries(o.weekdayDraws).filter(([, n]) => n > 0).map(([d, n]) => `<tr><td>วัน${WD[d]}</td><td class="num">${n}</td></tr>`).join("");
  return `<div class="card"><h2>ขอบเขตข้อมูล</h2><p>${o.nDraws} งวด ตั้งแต่ ${thDate(o.dateFrom)} ถึง ${thDate(o.dateTo)}</p></div>
  <div class="card"><h2>5 งวดล่าสุด</h2><table><tr><th>งวด</th><th>วัน</th><th>รางวัลที่ 1</th><th>2 ตัวล่าง</th><th>หน้า 3</th><th>ท้าย 3</th></tr>${rows}</table></div>
  <div class="card"><h2>จำนวนงวดแยกตามวันในสัปดาห์</h2><table><tr><th>วัน</th><th class="num">งวด</th></tr>${wd}</table>
  <p class="muted">สลากออกวันที่ 1 และ 16 (มีข้อยกเว้นบางงวด) จำนวนงวดต่อวันในสัปดาห์จึงน้อย ระวังการตีความ</p></div>`;
}

function heat(a) {
  if (a.type === "digits" || Object.keys(a.counts).length !== 100) return "";
  const max = Math.max(1, ...Object.values(a.counts));
  return `<div class="grid" role="img" aria-label="ตารางความถี่ 00-99">${Object.entries(a.counts).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([k, c]) => `<div class="cell" title="${k}: ${c} ครั้ง" style="opacity:${0.35 + 0.65 * c / max}">${k}<br>${c}</div>`).join("")}</div>`;
}

async function pageWeekday(q) {
  const metrics = await metricsMap();
  const metric = q.get("m") || "bottom2", scope = q.get("s") || "all";
  const a = await getDocument("analyses", `${metric}__${scope}`);
  const list = (t, arr, f) => `<div><h3>${t}</h3><table>${arr.map((x) => `<tr><td class="mono">${esc(x.key)}</td><td class="num">${f(x)}</td></tr>`).join("")}</table></div>`;
  const body = !a ? missing(`${metric}/${scope}`) : `${sampleWarn(a)}
   <div class="card"><p>${esc(a.label)} · ${scopeLabel(scope)} · <b>${a.nDraws}</b> งวด (${a.dateFrom ? thDate(a.dateFrom) : "-"} – ${a.dateTo ? thDate(a.dateTo) : "-"}) · ค่าคาดหวังต่อเลขถ้าสุ่ม ≈ <b>${fixed(a.expected)}</b></p>
   ${a.chi2 ? `<p class="muted">ทดสอบความสม่ำเสมอ (χ²) p ≈ ${fixed(a.chi2.p, 3)} ${a.chi2.valid ? "" : "<span class='badge'>ใช้ไม่ได้: ค่าคาดหวังต่ำ</span>"}</p>` : ""}
   ${heat(a)}
   <div class="row" style="align-items:start;margin-top:12px">${list("ออกบ่อยสุด (เลขเด่น)", a.topFreq, (x) => x.count + " ครั้ง")}${list("ออกน้อยสุด", a.bottomFreq, (x) => x.count + " ครั้ง")}${list("ไม่ออกนานสุด (เลขดับ)", a.longestGap, (x) => x.gap + " งวด")}</div>
   <p class="muted">เป็นสถิติเชิงพรรณนา ไม่ได้บอกว่างวดหน้าจะออกอะไร</p></div>`;
  return `<div class="card row">${metricSelect("m", metrics, metric)}<label>วัน<select id="s">${SCOPES.map((s) => `<option value="${s}" ${s === scope ? "selected" : ""}>${scopeLabel(s)}</option>`).join("")}</select></label></div>${body}`;
}

async function pageCompare(q) {
  const metrics = await metricsMap();
  const metric = q.get("m") || "bottom2", nums = (q.get("n") || "").split(/[\s,]+/).filter(Boolean).slice(0, 5);
  let table = "";
  if (nums.length) {
    const docs = await Promise.all(SCOPES.map((s) => getDocument("analyses", `${metric}__${s}`)));
    table = nums.map((n) => `<div class="card"><h3 class="mono">${esc(n)}</h3><table><tr><th>ขอบเขต</th><th class="num">ออก</th><th class="num">จาก (งวด)</th><th class="num">สัดส่วน</th><th class="num">ช่วงเชื่อมั่น 95%</th><th class="num">คาดถ้าสุ่ม</th></tr>
    ${docs.map((a, i) => { if (!a || a.counts[n] === undefined) return `<tr><td>${scopeLabel(SCOPES[i])}</td><td colspan="5" class="muted">${a ? "รูปแบบเลขไม่ตรงกับชนิดที่เลือก" : "ไม่มีข้อมูล"}</td></tr>`;
      const k = a.counts[n], tot = a.type === "digits" ? a.nDraws : a.nObservations, [lo, hi] = wilson(k, tot);
      return `<tr><td>${scopeLabel(SCOPES[i])}</td><td class="num">${k}</td><td class="num">${a.nDraws}</td><td class="num">${pct(k / tot)}</td><td class="num">${pct(lo)} – ${pct(hi)}</td><td class="num">${pct(a.expected / tot)}</td></tr>`; }).join("")}</table></div>`).join("") +
      `<p class="muted">ถ้าช่วงเชื่อมั่นครอบค่าที่คาดถ้าสุ่ม แปลว่าไม่มีหลักฐานว่าต่างจากการสุ่ม (และการดูหลายเลข/หลายวันพร้อมกันทำให้เจอ "ความต่าง" โดยบังเอิญได้ง่าย)</p>`;
  }
  return `<div class="card row">${metricSelect("m", metrics, metric)}<label>เลข (คั่นด้วยเว้นวรรค/คอมมา สูงสุด 5)<input id="n" value="${esc(nums.join(" "))}" placeholder="เช่น 07 48 91" inputmode="numeric"></label><button type="button" id="go">เปรียบเทียบ</button></div>${table}`;
}

async function pagePredict() {
  const [p, run] = await Promise.all([getDocument("predictions", "latest"), getDocument("model_runs", "latest")]);
  if (!p) return missing("การคาดการณ์");
  const metrics = await metricsMap();
  const names = { freq: "ความถี่สะสม", ewma: "ถ่วงน้ำหนักงวดล่าสุด", gap: "ไม่ออกนานสุด" };
  const cards = Object.entries(p.rankings).map(([m, by]) => {
    const r = run?.results?.find((x) => x.metric === m);
    return `<div class="card"><h3>${esc(metrics[m] ?? m)}</h3><div class="row" style="align-items:start">${Object.entries(by).map(([s, arr]) => {
      const st = r?.strategies?.[s];
      return `<div><b>${names[s]}</b>${s === "gap" ? "<div class=\"muted\">\u0e08\u0e33\u0e19\u0e27\u0e19\u0e07\u0e27\u0e14\u0e17\u0e35\u0e48\u0e44\u0e21\u0e48\u0e2d\u0e2d\u0e01\u0e15\u0e48\u0e2d\u0e40\u0e19\u0e37\u0e48\u0e2d\u0e07 (\u0e40\u0e23\u0e35\u0e22\u0e07\u0e15\u0e32\u0e21\u0e25\u0e33\u0e14\u0e31\u0e1a\u0e40\u0e25\u0e02\u0e40\u0e21\u0e37\u0e48\u0e2d\u0e04\u0e48\u0e32\u0e40\u0e17\u0e48\u0e32\u0e01\u0e31\u0e19)</div>" : `<div class="muted">\u0e2a\u0e31\u0e14\u0e2a\u0e48\u0e27\u0e19\u0e17\u0e35\u0e48\u0e40\u0e04\u0e22\u0e2d\u0e2d\u0e01 (\u0e10\u0e32\u0e19\u0e2a\u0e38\u0e48\u0e21 ${pct(1 / Math.pow(10, arr[0].num.length), 2)})</div>`}<div class="muted">Backtest โดน ${st ? pct(st.hitRate, 1) : "-"} (สุ่ม ${st ? pct(st.expected, 1) : "-"}) ${st?.significant ? "" : "<span class='badge'>ไม่ต่างจากสุ่ม</span>"}</div>
      <table>${arr.map((x) => `<tr><td class="mono">${esc(x.num)}</td><td class="num muted">${s === "gap" ? (x.score >= (r?.nSeq ?? Infinity) ? "\u0e44\u0e21\u0e48\u0e40\u0e04\u0e22\u0e2d\u0e2d\u0e01\u0e40\u0e25\u0e22" : x.score + " \u0e07\u0e27\u0e14") : pct(x.score, 3)}</td></tr>`).join("")}</table></div>`; }).join("")}</div></div>`;
  }).join("");
  return `<div class="card"><h2>\u0e40\u0e0a\u0e34\u0e07\u0e17\u0e14\u0e25\u0e2d\u0e07 \u00b7 \u0e07\u0e27\u0e14${p.targetDateEstimated === false ? "" : "\u0e1b\u0e23\u0e30\u0e21\u0e32\u0e13"} ${thDate(p.targetDate)}</h2><div class="warn">${esc(p.disclaimer)}</div>
   <p><b>ผล backtest ล่าสุด:</b> ${esc(p.backtestText)}</p><p class="muted">อันดับด้านล่างคือ "เลขที่ถูกจัดอันดับสูงตามกฎของแต่ละวิธี" ไม่ใช่เลขที่มีโอกาสสูงกว่าเลขอื่น${p.targetDateEstimated === false ? "" : " \u00b7 \u0e27\u0e31\u0e19\u0e07\u0e27\u0e14\u0e40\u0e1b\u0e47\u0e19\u0e04\u0e48\u0e32\u0e1b\u0e23\u0e30\u0e21\u0e32\u0e13 (GLO \u0e2d\u0e32\u0e08\u0e40\u0e25\u0e37\u0e48\u0e2d\u0e19)"}</p></div>${cards}`;
}

async function pageBacktest() {
  const r = await getDocument("model_runs", "latest");
  if (!r) return missing("ผล backtest");
  const rows = r.results.map((x) => x.skipped ? `<tr><td colspan="8">${esc(x.label)}: ${esc(x.skipped)}</td></tr>` :
    Object.entries(x.strategies).map(([s, v]) => `<tr><td>${esc(x.metric)}</td><td>${s === "random_control" ? "สุ่ม (ตัวควบคุม)" : s}</td><td class="num">${v.nTests}</td><td class="num">${v.hits}</td><td class="num">${pct(v.hitRate, 2)}</td><td class="num">${pct(v.expected, 2)}</td><td class="num">${pct(v.ci95[0], 1)}–${pct(v.ci95[1], 1)}</td><td class="num">${fixed(v.pValue, 3)}</td><td class="num">${v.meanLogLoss ? fixed(v.meanLogLoss, 3) + " / " + fixed(v.uniformLogLoss, 3) : "-"}</td></tr>`).join("")).join("");
  return `<div class="card"><h2>Walk-forward backtest</h2><p><b>สรุป:</b> ${esc(r.conclusionText)}</p>
  <p class="muted">ข้อมูล ${r.dataRange.nDraws} งวด (${thDate(r.dataRange.from)} – ${thDate(r.dataRange.to)}) · เลือก ${r.config.k} เลข/งวด · เริ่มทดสอบหลังฝึก ${r.config.min_train} งวด · เกณฑ์ p ปรับ Bonferroni = ${r.config.alphaCorrected.toFixed(4)} · รัน ${esc(r.runId)}</p>
  <div style="overflow-x:auto"><table><tr><th>ชนิด</th><th>กลยุทธ์</th><th class="num">ทดสอบ</th><th class="num">โดน</th><th class="num">อัตราโดน</th><th class="num">สุ่มคาด</th><th class="num">CI 95%</th><th class="num">p (≥สุ่ม)</th><th class="num">log-loss / ฐาน</th></tr>${rows}</table></div>
  <p class="muted">log-loss ที่ต่ำกว่าค่าฐาน (สุ่มสม่ำเสมอ) = ประมาณความน่าจะเป็นได้ดีกว่า · p เดี่ยวๆ ที่ &lt;0.05 เกิดขึ้นได้ในข้อมูลสุ่มเมื่อทดสอบหลายครั้ง จึงใช้เกณฑ์ที่ปรับแล้ว</p></div>`;
}

let histState = { items: [], next: null };
async function pageHistory(q, more) {
  if (!more) histState = { items: [], next: null };
  const r = await listDraws(20, more ? histState.next : null);
  histState = { items: [...histState.items, ...r.items], next: r.next };
  const rows = histState.items.map((d) => `<tr><td>${thDate(d.dateStr)}</td><td class="mono">${esc(d.prizes?.FIRST?.[0])}</td><td class="mono">${esc(d.prizes?.TWO?.[0])}</td><td class="mono">${esc((d.prizes?.THREE_FIRST || []).join(" "))}</td><td class="mono">${esc((d.prizes?.THREE_LAST || []).join(" "))}</td></tr>`).join("");
  return `<div class="card"><h2>ผลย้อนหลัง</h2><table><tr><th>งวด</th><th>รางวัลที่ 1</th><th>2 ตัวล่าง</th><th>หน้า 3</th><th>ท้าย 3</th></tr>${rows}</table>${histState.next ? '<p><button type="button" id="more" class="sec">โหลดเพิ่ม</button></p>' : ""}</div>`;
}

async function pageAdmin() {
  if (LOCAL) return `<div class="card">โหมดพรีวิว (?local) ไม่รองรับหน้าผู้ดูแล</div>`;
  $app.innerHTML = '<div class="card">กำลังตรวจสถานะล็อกอิน…</div>';
  const src = await getDocument("data_sources", "draws_archive").catch(() => null);
  return new Promise((resolve) => onUser((u, admin) => {
    const info = src ? `<p>แหล่งข้อมูล: ${esc(src.name)} · ${src.rowCount} งวด · งวดล่าสุด ${esc(src.lastDrawDate)} · สถานะ ${esc(src.status)}</p>` : "<p class='muted'>ยังไม่มีข้อมูลสถานะแหล่งข้อมูล</p>";
    const html = !u ? `<div class="card"><h2>ผู้ดูแล</h2>${info}<button type="button" id="login">เข้าสู่ระบบด้วย Google</button></div>`
      : !admin ? `<div class="card"><h2>ผู้ดูแล</h2><p>${esc(u.email)} ไม่มีสิทธิ์ผู้ดูแล</p><button type="button" id="logout" class="sec">ออกจากระบบ</button></div>`
      : `<div class="card"><h2>ผู้ดูแล</h2><p>${esc(u.email)}</p>${info}
         <h3>นำเข้า CSV (สำรอง)</h3><p class="muted">คอลัมน์: date,first,bottom2,front3,last3 (front3/last3 คั่นด้วยเว้นวรรค) · เลขต้องเป็นข้อความ เก็บศูนย์นำหน้า · หลังนำเข้า ต้องรัน pipeline เพื่ออัปเดตสถิติ</p>
         <input type="file" id="csv" accept=".csv"><p id="msg" class="muted"></p><button type="button" id="logout" class="sec">ออกจากระบบ</button></div>`;
    $app.innerHTML = html; bindAdmin(); resolve(null);
  }));
}
function bindAdmin() {
  document.getElementById("login")?.addEventListener("click", () => signIn());
  document.getElementById("logout")?.addEventListener("click", () => signOutUser());
  document.getElementById("csv")?.addEventListener("change", async (e) => {
    const msg = document.getElementById("msg");
    try {
      const lines = (await e.target.files[0].text()).replace(/^\uFEFF/, "").trim().split(/\r?\n/);
      const head = lines.shift().split(",").map((x) => x.trim());
      const docs = lines.filter(Boolean).map((l) => {
        const c = Object.fromEntries(l.split(",").map((v, i) => [head[i], v.trim()]));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date)) throw new Error("วันที่ต้องเป็น YYYY-MM-DD: " + c.date);
        if (!/^\d{6}$/.test(c.first) || !/^\d{2}$/.test(c.bottom2)) throw new Error("รูปแบบเลขไม่ถูกต้อง: " + c.date);
        const f3 = (c.front3 || "").split(/\s+/).filter(Boolean), l3 = (c.last3 || "").split(/\s+/).filter(Boolean);
        if ([...f3, ...l3].some((x) => !/^\d{3}$/.test(x))) throw new Error("เลข 3 ตัวไม่ถูกต้อง: " + c.date);
        const wd = new Date(c.date + "T00:00:00Z").getUTCDay() || 7;
        return { id: c.date, dateStr: c.date, weekday: wd, rulesEra: c.date < "2015-09-01" ? "pre2015-09" : "post2015-09",
          prizes: { FIRST: [c.first], TWO: [c.bottom2], THREE_FIRST: f3, THREE_LAST: l3 },
          derived: { top3: c.first.slice(-3), top2: c.first.slice(-2), bottom2: c.bottom2 }, source: { sourceId: "manual_csv" }, schemaVersion: 1 };
      });
      msg.textContent = `กำลังเขียน ${docs.length} งวด…`; await writeDraws(docs); msg.textContent = `นำเข้าสำเร็จ ${docs.length} งวด`;
    } catch (err) { msg.textContent = "ผิดพลาด: " + err.message; }
  });
}

// ---------- router ----------
const routes = { "": pageOverview, weekday: pageWeekday, compare: pageCompare, predict: pagePredict, backtest: pageBacktest, history: pageHistory, admin: pageAdmin };
async function render() {
  const [path, qs] = location.hash.replace(/^#\/?/, "").split("?");
  const q = new URLSearchParams(qs || "");
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#/${path}`));
  const fn = routes[path] ?? pageOverview;
  try {
    const html = await fn(q);
    if (html != null) $app.innerHTML = html;
  } catch (e) {
    console.error(e);
    $app.innerHTML = `<div class="card bad">โหลดข้อมูลไม่สำเร็จ: ${esc(e.message)}<br><span class="muted">ตรวจ firebase-config.js, Security Rules และว่าสร้าง database แล้วหรือยัง</span></div>`;
    return;
  }
  const go = (extra) => { const p = new URLSearchParams(location.hash.split("?")[1] || ""); Object.entries(extra).forEach(([k, v]) => v ? p.set(k, v) : p.delete(k)); location.hash = `#/${path}?${p}`; };
  document.getElementById("m")?.addEventListener("change", (e) => go({ m: e.target.value }));
  document.getElementById("s")?.addEventListener("change", (e) => go({ s: e.target.value }));
  document.getElementById("go")?.addEventListener("click", () => go({ n: document.getElementById("n").value.trim().replace(/\s+/g, ",") }));
  const bindMore = () => document.getElementById("more")?.addEventListener("click", async () => { $app.innerHTML = await pageHistory(q, true); bindMore(); });
  bindMore();
}
window.addEventListener("hashchange", render);
render();
