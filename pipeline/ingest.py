"""นำเข้าผลสลากย้อนหลัง → data/raw/draws.json (+ out/docs/draws/*)

แหล่งข้อมูลเริ่มต้น: github.com/vicha-w/thai-lotto-archive (ผลตั้งแต่ปี 2007)
ตรวจ: วันที่ซ้ำ, ความยาว/จำนวนเลข, ศูนย์นำหน้า (เก็บเป็น string เสมอ)

ใช้:  python pipeline/ingest.py            # ดึงเฉพาะงวดที่ยังไม่มีใน cache
      python pipeline/ingest.py --csv my.csv   # นำเข้าจาก CSV (date,first,bottom2,front3,last3)
      python pipeline/ingest.py --offline      # ไม่ใช้เน็ต แค่สร้าง out/docs จาก cache
"""
import argparse
import csv
import datetime as dt
import json
import re
import sys
import time
import urllib.request

from common import (EXPECTED_COUNT, EXPECTED_LEN, RAW_FILE, build_draw_doc, load_draws, write_doc)

REPO = "vicha-w/thai-lotto-archive"
TREE_URL = f"https://api.github.com/repos/{REPO}/git/trees/master?recursive=1"
RAW_BASE = f"https://raw.githubusercontent.com/{REPO}/master/"
SOURCE_ID = "thai_lotto_archive"
PAD_OK = {"FIRST", "TWO", "THREE", "THREE_FIRST", "THREE_LAST"}


def http_get(url: str, tries: int = 3) -> str:
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "lotto-mvp/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8")
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            time.sleep(1.5 * (i + 1))


def digits_to_date(s: str):
    """8 หลัก → date (รองรับ YYYYMMDD และ DDMMYYYY, ปี พ.ศ. หรือ ค.ศ.)"""
    def mk(y, m, d):
        if y > 2400:
            y -= 543
        try:
            return dt.date(y, m, d) if 1990 <= y <= 2100 else None
        except ValueError:
            return None
    return mk(int(s[:4]), int(s[4:6]), int(s[6:])) or mk(int(s[4:]), int(s[2:4]), int(s[:2]))


def parse_date(path: str, first_line: str):
    stem = path.rsplit("/", 1)[-1]
    from_name = None
    m = re.search(r"(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})|(\d{2})[-_.]?(\d{2})[-_.]?(\d{4})", stem)
    if m:
        from_name = digits_to_date("".join(g for g in m.groups() if g))
    mu = re.search(r"/(\d{8})/?", first_line)
    from_url = digits_to_date(mu.group(1)) if mu else None
    return from_name, from_url


def parse_file(path: str, text: str):
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    if not lines:
        return None, ["ไฟล์ว่าง"]
    issues = []
    by_name, by_url = parse_date(path, lines[0])
    date = by_name or by_url
    if by_name and by_url and by_name != by_url:
        issues.append(f"วันที่จากชื่อไฟล์ ({by_name}) ≠ จาก URL ({by_url}) ใช้ค่าจากชื่อไฟล์")
    if not date:
        return None, ["อ่านวันที่ไม่ได้"]
    prizes = {}
    for line in lines[1:]:
        parts = [p for p in re.split(r"[\s,]+", line) if p]
        label, nums = parts[0].upper(), [p for p in parts[1:] if p.isdigit()]
        if label in EXPECTED_LEN:
            if label in PAD_OK:
                fixed = [n.zfill(EXPECTED_LEN[label]) if len(n) < EXPECTED_LEN[label] else n for n in nums]
                if fixed != nums:
                    issues.append(f"{label}: เติมศูนย์นำหน้า")
                prizes[label] = fixed
            else:
                prizes[label] = nums  # ไม่เดา เก็บตามต้นฉบับ แล้วให้ validate() แจ้งความยาวผิด
        elif nums:
            prizes[label] = nums  # label ที่ไม่รู้จัก: เก็บไว้ตามเดิม
    return {"date": date.isoformat(), "prizes": prizes,
            "source": {"sourceId": SOURCE_ID, "url": lines[0] if lines[0].startswith("http") else RAW_BASE + path, "path": path}}, issues


def validate(row: dict):
    msgs = []
    for lab, nums in row["prizes"].items():
        if lab in EXPECTED_LEN and any(len(n) != EXPECTED_LEN[lab] for n in nums):
            msgs.append(f"{lab}: ความยาวเลขผิด")
        if lab in EXPECTED_COUNT and len(nums) != EXPECTED_COUNT[lab]:
            msgs.append(f"{lab}: จำนวน {len(nums)} (คาด {EXPECTED_COUNT[lab]})")
    for need in ("FIRST", "TWO"):
        if need not in row["prizes"]:
            msgs.append(f"ไม่มี {need}")
    return msgs


def from_csv(path: str):
    rows = []
    with open(path, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            d = dt.date.fromisoformat(r["date"].strip())
            pr = {}
            if r.get("first"):
                pr["FIRST"] = [r["first"].strip().zfill(6)]
            if r.get("bottom2"):
                pr["TWO"] = [r["bottom2"].strip().zfill(2)]
            if r.get("front3"):
                pr["THREE_FIRST"] = [x.zfill(3) for x in r["front3"].split()]
            if r.get("last3"):
                pr["THREE_LAST"] = [x.zfill(3) for x in r["last3"].split()]
            rows.append({"date": d.isoformat(), "prizes": pr,
                         "source": {"sourceId": "manual_csv", "url": "", "path": path}})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv")
    ap.add_argument("--offline", action="store_true")
    a = ap.parse_args()

    cache = json.loads(RAW_FILE.read_text(encoding="utf-8")) if RAW_FILE.exists() else []
    by_date = {r["date"]: r for r in cache}
    known_paths = {r.get("source", {}).get("path") for r in cache}
    new_rows, problems = [], []

    if a.csv:
        new_rows = from_csv(a.csv)
    elif not a.offline:
        tree = json.loads(http_get(TREE_URL))
        if tree.get("truncated"):
            print("คำเตือน: รายการไฟล์ถูกตัด (truncated)", file=sys.stderr)
        paths = [t["path"] for t in tree["tree"]
                 if t["type"] == "blob" and t["path"].startswith("lottonumbers/") and t["path"] not in known_paths]
        print(f"ไฟล์ใหม่ที่ต้องดึง: {len(paths)}")
        for i, p in enumerate(sorted(paths), 1):
            try:
                row, issues = parse_file(p, http_get(RAW_BASE + p))
            except Exception as e:  # noqa: BLE001
                problems.append((p, [f"ดึงไม่สำเร็จ: {e}"]))
                continue
            if row is None:
                problems.append((p, issues))
                continue
            if issues:
                problems.append((p, issues))
            new_rows.append(row)
            if i % 50 == 0:
                print(f"  {i}/{len(paths)}")
            time.sleep(0.05)

    added = 0
    for r in new_rows:
        old = by_date.get(r["date"])
        if old and old["prizes"] != r["prizes"]:
            problems.append((r["date"], ["วันที่ซ้ำแต่เลขต่างกัน — เก็บค่าเดิมไว้ ตรวจด้วยมือ"]))
            continue
        if not old:
            by_date[r["date"]] = r
            added += 1
        for m in validate(r):
            problems.append((r["date"], [m]))

    rows = sorted(by_date.values(), key=lambda x: x["date"])
    RAW_FILE.parent.mkdir(parents=True, exist_ok=True)
    RAW_FILE.write_text(json.dumps(rows, ensure_ascii=False, indent=0), encoding="utf-8")

    draws = load_draws()
    docs = []
    for d in draws:
        doc = build_draw_doc(d)
        write_doc("draws", d["date"], doc)
        docs.append({"id": d["date"], **doc})
    write_doc("draws", "_all", sorted(docs, key=lambda x: x["id"], reverse=True))  # สำหรับโหมดพรีวิว local
    print(f"รวม {len(rows)} งวด (เพิ่มใหม่ {added}) ช่วง {rows[0]['date']} → {rows[-1]['date']}" if rows else "ไม่มีข้อมูล")
    if problems:
        print(f"\nพบ {len(problems)} รายการที่ควรตรวจ (แสดง 30 รายการแรก):")
        for k, m in problems[:30]:
            print(" -", k, "|", "; ".join(m))


if __name__ == "__main__":
    main()
