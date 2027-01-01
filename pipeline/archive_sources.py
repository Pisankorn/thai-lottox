# -*- coding: utf-8 -*-
"""เก็บเลขเด่นหลายสำนักของแต่ละงวดไว้ดูย้อนหลัง (ใช้ Python มาตรฐานเท่านั้น)

ทำงานอย่างไร
- อ่าน web/public/data/lotto-sources.json (ข้อมูลงวดปัจจุบัน) แล้วบันทึกสำเนาเป็น
  web/public/data/archive/<วันที่งวด>.json
- สร้าง/ปรับ web/public/data/archive/index.json (รายการงวดที่เก็บไว้ เรียงใหม่ไปเก่า)
- เขียนไฟล์เฉพาะเมื่อรายการเลขเปลี่ยนจริง (ไม่เขียนเพราะวันที่เปลี่ยนอย่างเดียว)
- ถ้าไม่มีรายการของงวด (ว่าง) จะไม่เขียนทับสำเนาเดิม
- ต้องรันก่อนและหลัง fetch_feed.py เพื่อให้สำเนาของงวดเก่าถูกเก็บไว้ก่อนระบบขึ้นงวดใหม่

ข้อจำกัด: เก็บได้เฉพาะงวดที่ระบบเคยรวบรวมไว้ ย้อนไปก่อนหน้านั้นไม่ได้
"""
import argparse
import datetime as dt
import json
import re
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "web/public/data/lotto-sources.json"
ARCHIVE = ROOT / "web/public/data/archive"
TZ = dt.timezone(dt.timedelta(hours=7))
DRAW_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _read(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(path)


def _norm(url):
    s = urllib.parse.urlsplit(url)
    return f"{s.scheme}://{s.netloc}{s.path}".rstrip("/")


def _clean(entries, draw):
    """เก็บเฉพาะรายการของงวดนี้ที่ลิงก์เป็น https และตัดรายการซ้ำตาม URL"""
    out = {}
    for e in entries or []:
        if not isinstance(e, dict):
            continue
        url = str(e.get("url", ""))
        if e.get("date") != draw or not url.startswith("https://"):
            continue
        out[_norm(url)] = e
    return sorted(out.values(), key=lambda x: (str(x.get("publisher", "")), str(x.get("url", ""))))


def snapshot(source=SOURCE, archive=ARCHIVE, today=None):
    """คืน (สถานะ, ข้อความ) สถานะ = created / updated / unchanged / skipped"""
    today = today or dt.datetime.now(TZ).date().isoformat()
    data = _read(source)
    if not isinstance(data, dict):
        return "skipped", "อ่านไฟล์ข้อมูลไม่ได้"
    draw = data.get("drawDate")
    if not isinstance(draw, str) or not DRAW_RE.match(draw):
        return "skipped", "drawDate ไม่ถูกต้อง"
    try:
        dt.date.fromisoformat(draw)
    except ValueError:
        return "skipped", "drawDate ไม่ใช่วันที่จริง"
    entries = _clean(data.get("entries"), draw)
    if not entries:
        return "skipped", f"งวด {draw} ยังไม่มีรายการ จึงไม่เขียนทับสำเนาเดิม"
    path = Path(archive) / f"{draw}.json"
    old = _read(path)
    if isinstance(old, dict) and old.get("entries") == entries:
        return "unchanged", draw
    _write(path, {"drawDate": draw, "lastChanged": today, "entries": entries})
    return ("updated" if isinstance(old, dict) else "created"), draw


def rebuild_index(archive=ARCHIVE):
    """สร้าง index.json ใหม่จากไฟล์ที่มีอยู่จริง คืน True ถ้ามีการเขียนไฟล์"""
    archive = Path(archive)
    draws = []
    for p in sorted(archive.glob("*.json")):
        if p.name == "index.json" or not DRAW_RE.match(p.stem):
            continue
        d = _read(p)
        if not isinstance(d, dict) or d.get("drawDate") != p.stem:
            continue
        ents = d.get("entries") or []
        draws.append({
            "drawDate": p.stem,
            "entries": len(ents),
            "publishers": sorted({str(e.get("publisher")) for e in ents if isinstance(e, dict) and e.get("publisher")}),
            "lastChanged": str(d.get("lastChanged", "")),
        })
    draws.sort(key=lambda x: x["drawDate"], reverse=True)
    index = {"draws": draws}
    path = archive / "index.json"
    if not draws and not path.exists():
        return False
    if _read(path) == index:
        return False
    _write(path, index)
    return True


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    ap = argparse.ArgumentParser(description="เก็บเลขหลายสำนักของงวดปัจจุบันไว้ดูย้อนหลัง")
    ap.add_argument("--source", default=str(SOURCE))
    ap.add_argument("--dir", default=str(ARCHIVE))
    args = ap.parse_args()
    status, msg = snapshot(args.source, args.dir)
    idx = rebuild_index(args.dir)
    print(f"สำเนางวด: {status} ({msg}) | index: {'อัปเดต' if idx else 'ไม่เปลี่ยน'}")


if __name__ == "__main__":
    main()
