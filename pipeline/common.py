"""ฟังก์ชันร่วมของ pipeline (ใช้ stdlib ล้วน ไม่ต้องติดตั้งแพ็กเกจ)"""
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_FILE = Path(os.environ.get("LOTTO_RAW_FILE", ROOT / "data" / "raw" / "draws.json"))
OUT_DOCS = Path(os.environ.get("LOTTO_OUT_DIR", ROOT / "out")) / "docs"
DEFS = json.loads((Path(__file__).parent / "definitions.json").read_text(encoding="utf-8"))
BKK = dt.timezone(dt.timedelta(hours=7))  # Asia/Bangkok (ไม่มี DST)
ERA_CUT = dt.date(2015, 9, 1)

# ความยาวเลขต่อรางวัล (ใช้ตรวจความถูกต้อง)
EXPECTED_LEN = {"FIRST": 6, "TWO": 2, "THREE": 3, "THREE_FIRST": 3, "THREE_LAST": 3,
                "NEAR_FIRST": 6, "SECOND": 6, "THIRD": 6, "FOURTH": 6, "FIFTH": 6}
# จำนวนเลขต่อรางวัล (ตรวจเฉพาะที่แน่ใจ; ที่เหลือเตือนเฉยๆ)
EXPECTED_COUNT = {"FIRST": 1, "TWO": 1, "NEAR_FIRST": 2, "SECOND": 5, "THIRD": 10, "FOURTH": 50, "FIFTH": 100}


def iso(d: dt.date) -> str:
    return d.isoformat()


def load_draws():
    """โหลดข้อมูลดิบ เรียงเก่า→ใหม่ พร้อมเติม weekday/era"""
    if not RAW_FILE.exists():
        raise SystemExit(f"ไม่พบ {RAW_FILE} — รัน `python pipeline/ingest.py` ก่อน (หรือใช้ --csv)")
    rows = json.loads(RAW_FILE.read_text(encoding="utf-8"))
    out = []
    for r in rows:
        d = dt.date.fromisoformat(r["date"])
        out.append({**r, "dateObj": d, "weekday": d.isoweekday(),
                    "era": "pre2015-09" if d < ERA_CUT else "post2015-09"})
    out.sort(key=lambda x: x["date"])
    return out


def metric_values(prizes: dict, spec: dict):
    n = spec["digits"]
    return [v[-n:] for v in prizes.get(spec["source"], []) if len(v) >= n]


def build_draw_doc(d: dict) -> dict:
    p = d["prizes"]
    derived = {}
    for name in ("top3", "top2", "bottom2"):
        v = metric_values(p, DEFS["metrics"][name])
        if v:
            derived[name] = v[0]
    body = json.dumps(p, sort_keys=True)
    return {
        "dateStr": d["date"], "weekday": d["weekday"], "rulesEra": d["era"],
        "prizes": p, "derived": derived, "source": d.get("source", {}),
        "checksum": hashlib.sha1(body.encode()).hexdigest(), "schemaVersion": 1,
    }


def write_doc(collection: str, doc_id: str, data) -> None:
    p = OUT_DOCS / collection / f"{doc_id}.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def next_draw_date(last: dt.date) -> dt.date:
    """งวดถัดไปโดยประมาณ: วันที่ 1/16 พร้อมข้อยกเว้นที่ระบุใน README ของ archive
    (1 ม.ค.→30 ธ.ค., 16 ม.ค.→17 ม.ค., 1 พ.ค.→2 พ.ค.) — เป็นค่าประมาณ GLO อาจเลื่อนวัน"""
    cands = []
    for k in range(-1, 4):
        y, m = last.year + (last.month - 1 + k) // 12, (last.month - 1 + k) % 12 + 1
        for day in (1, 16):
            d = dt.date(y, m, day)
            if (m, day) == (1, 1):
                d = dt.date(y - 1, 12, 30)
            elif (m, day) == (1, 16):
                d = dt.date(y, 1, 17)
            elif (m, day) == (5, 1):
                d = dt.date(y, 5, 2)
            cands.append(d)
    return min(c for c in cands if c > last)


# ---------- สถิติ (ไม่พึ่ง scipy) ----------
def wilson(k: int, n: int, z: float = 1.96):
    if n == 0:
        return (0.0, 1.0)
    p = k / n
    den = 1 + z * z / n
    c = (p + z * z / (2 * n)) / den
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (max(0.0, c - h), min(1.0, c + h))


def binom_sf(k: int, n: int, p: float) -> float:
    """P(X >= k), X~Binomial(n,p) แบบแม่นยำ (log-space)"""
    if k <= 0:
        return 1.0
    if k > n:
        return 0.0
    lp, lq = math.log(p), math.log1p(-p)
    tot = 0.0
    for i in range(k, n + 1):
        lc = math.lgamma(n + 1) - math.lgamma(i + 1) - math.lgamma(n - i + 1)
        tot += math.exp(lc + i * lp + (n - i) * lq)
    return min(1.0, tot)


def chi2_sf(x: float, df: int) -> float:
    """ค่าประมาณ Wilson–Hilferty สำหรับ P(chi2_df >= x) — พอสำหรับ df ใหญ่ (99, 999)"""
    z = ((x / df) ** (1 / 3) - (1 - 2 / (9 * df))) / math.sqrt(2 / (9 * df))
    return 0.5 * math.erfc(z / math.sqrt(2))
