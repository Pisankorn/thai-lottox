# -*- coding: utf-8 -*-
"""ดึงเลขเด่นจากฟีด RSS หมวดตรวจหวยของ Thaiger (เนื้อหาเต็มอยู่ใน content:encoded)

หลักการเหมือน fetch_articles.py และเพิ่ม
- ตรวจ robots.txt ก่อนเปิดฟีด ถ้าไม่อนุญาตหรือเช็กไม่ได้จะไม่ดึง
- เปิดฟีดครั้งเดียว ไม่ต้องเปิดทีละบทความ
- รายการต้องมีวันที่งวดในหัวข้อ และไม่ใช่บทความรวม/เทียบหลายสำนัก (กันนับเสียงซ้ำ)
- ตัดหวยต่างประเทศออก (ลาว ฮานอย หุ้น ฯลฯ)
- เก็บข้อความต้นทางสั้น ๆ (evidence) คู่กับเลข เพื่อให้เทียบกับบทความได้
- ค่าเริ่มต้นเป็น dry-run ต้องใส่ --write ถึงจะบันทึก
"""
import argparse
import datetime as dt
import email.utils
import json
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_articles as fa  # noqa: E402

CONTENT_NS = "{http://purl.org/rss/1.0/modules/content/}encoded"
FEEDS = [
    {"name": "Thaiger", "host": "thethaiger.com", "url": "https://thethaiger.com/th/check-lottery/feed/"},
]
MAX_FEED_BYTES = 3_000_000
EVIDENCE_LEN = 100

# หวยต่างประเทศ / ประเภทอื่น ที่ไม่ใช่สลากกินแบ่งรัฐบาลไทย
FOREIGN = ("ลาว", "ฮานอย", "หุ้น", "มาเลย์", "ยี่กี", "เวียดนาม", "สิงคโปร์", "อินเดีย")
# บทความรวม/เทียบหลายสำนัก: ตัวเลขซ้ำกับที่เราดึงจากสำนักต้นทาง จึงไม่นับ
# ชุดเลขที่ผู้เขียนคำนวณเองจากวันที่/เหตุการณ์/ตำนาน (ไม่ใช่สำนักหรือผู้ให้เลข) แก้รายการนี้ได้ตามต้องการ
DERIVED = ("จากปฏิทิน", "วันเดือนปี", "พระราชประวัติ", "เลขมงคล", "วันสำคัญ", "ตำนาน", "ทะเบียน")
ROUNDUP = ("เทียบ", "เลขชน", "รวมเลข", "รวมเลขเด็ด", "สถิติ", "ย้อนหลัง", "วิเคราะห์เลขชน")


def clean_for_numbers(text):
    return fa.prepare(text)


def evidence_snippets(body_text):
    """ข้อความสั้น ๆ ที่ตัวอ่านเลขใช้จริง (ทุกจุดที่พบ สูงสุด 3 จุดต่อป้าย รวมไม่เกิน 8) ไม่ใช่ทั้งบทความ"""
    clean = clean_for_numbers(body_text)
    out = []
    for key, (length, label) in fa.LABELS.items():
        pattern = rf"(?:{label})\s*[:：=]?\s*{fa.list_pattern(length)}"
        for m in list(re.finditer(pattern, clean))[:3]:
            snippet = m.group(0).strip()[:EVIDENCE_LEN]
            if snippet not in out:
                out.append(snippet)
    return out[:8]


def parse_feed(xml_bytes):
    """คืนรายการ dict(title, link, published, body_html) จาก RSS/WordPress feed"""
    root = ET.fromstring(xml_bytes)
    items = []
    for it in root.findall("./channel/item"):
        title = fa.page_text(it.findtext("title") or "")
        link = (it.findtext("link") or "").strip()
        body = it.findtext(CONTENT_NS) or it.findtext("description") or ""
        pub = it.findtext("pubDate") or ""
        try:
            published = email.utils.parsedate_to_datetime(pub).astimezone(fa.TZ).date().isoformat()
        except (TypeError, ValueError):
            published = ""
        if link.startswith("https://"):
            items.append({"title": title, "link": link, "published": published, "body": body})
    return items


def build_feed_entry(item, publisher, draw, today):
    """คืน (entry หรือ None, เหตุผลที่ไม่ผ่าน)"""
    title = item["title"]
    if not fa.draw_date_regex(dt.date.fromisoformat(draw)).search(title):
        return None, "หัวข้อไม่มีวันที่งวดนี้"
    if any(w in title for w in FOREIGN):
        return None, "ไม่ใช่สลากกินแบ่งรัฐบาลไทย"
    if any(w in title for w in ROUNDUP):
        return None, "บทความรวม/เทียบหลายสำนัก ไม่นับเพื่อกันนับซ้ำ"
    if any(w in title for w in DERIVED):
        return None, "ชุดเลขที่ผู้เขียนคำนวณเองจากวันที่/เหตุการณ์ ไม่ใช่ผู้ให้เลข"
    body = fa.page_text(item["body"])
    found = fa.parse_numbers(body)
    digits = sorted(set(found["topDigits"] + found["bottomDigits"] + found["anyDigits"]))
    if not (digits or found["pairs"] or found["top3"] or found["top2"] or found["bottom2"]):
        return None, "ไม่พบเลขที่มีป้ายกำกับชัดเจน"
    evidence = evidence_snippets(body)
    entry = {
        "source": title[:140], "publisher": publisher, "date": draw,
        "published": item["published"] or today, "url": item["link"],
        # pairs = เลข 2 ตัวทุกชุดที่สำนักระบุตรง ๆ (รวม 2 ตัวบน/ล่าง) ส่วน top2/bottom2 เก็บแยกไว้ด้วย
        "digits": digits, "pairs": sorted(set(found["pairs"] + found["top2"] + found["bottom2"])),
        "top3": found["top3"], "top2": found["top2"], "bottom2": found["bottom2"],
        "group": item["link"], "auto": True, "evidence": evidence,
        "note": "ดึงอัตโนมัติจากฟีดของสำนัก เฉพาะเลขที่ระบุป้ายชัดเจน ตารางจับคู่ที่สื่อทำเพิ่มไม่ถูกนับ โปรดตรวจกับต้นทาง",
    }
    return entry, ""


def run(draw, opener=urllib.request.urlopen, feeds=FEEDS):
    today = dt.datetime.now(fa.TZ).date().isoformat()
    robots = fa.Robots(opener)
    entries, report = [], []
    for feed in feeds:
        stat = {"site": feed["name"], "robots": "", "items": 0, "accepted": 0, "rejected": [], "rejected_titles": [], "error": ""}
        report.append(stat)
        if not robots.allowed(feed["url"]):
            stat["robots"] = robots.status.get(feed["host"], "")
            stat["error"] = "robots.txt ไม่อนุญาตหรืออ่านไม่ได้ จึงไม่ดึงฟีดนี้"
            continue
        stat["robots"] = robots.status.get(feed["host"], "")
        try:
            raw = fa.fetch(feed["url"], opener, MAX_FEED_BYTES, "application/rss+xml,application/xml,text/xml")
            items = parse_feed(raw)
        except (urllib.error.URLError, OSError, ET.ParseError) as exc:
            stat["error"] = f"เปิดหรืออ่านฟีดไม่ได้ ({type(exc).__name__})"
            continue
        stat["items"] = len(items)
        for item in items:
            entry, why = build_feed_entry(item, feed["name"], draw, today)
            if entry:
                entries.append(entry)
                stat["accepted"] += 1
            else:
                stat["rejected"].append(why)
                stat["rejected_titles"].append((why, item["title"][:90]))
    return entries, report


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    ap = argparse.ArgumentParser(description="ดึงเลขเด่นจากฟีด Thaiger หมวดตรวจหวย (ค่าเริ่มต้น dry-run)")
    ap.add_argument("--draw", help="วันที่ออกรางวัล YYYY-MM-DD (ไม่ใส่ = งวดถัดไป)")
    ap.add_argument("--write", action="store_true", help="บันทึกลง lotto-sources.json")
    ap.add_argument("--verbose", action="store_true", help="แสดงหัวข้อบทความที่ถูกคัดออกพร้อมเหตุผล")
    args = ap.parse_args()

    today = dt.datetime.now(fa.TZ).date()
    if args.draw:
        draw = args.draw
    else:
        from collect_sources import next_draw
        draw = next_draw(today)
    print(f"งวดเป้าหมาย: {draw} | โหมด: {'บันทึกไฟล์' if args.write else 'dry-run (ไม่แก้ไฟล์)'}")

    entries, report = run(draw)
    for s in report:
        print("=" * 60)
        print(f"ฟีด: {s['site']} | robots.txt: {s['robots'] or '-'}")
        if s["error"]:
            print("  ข้อผิดพลาด:", s["error"])
            continue
        print(f"  จำนวนบทความในฟีด: {s['items']} | ได้เลข: {s['accepted']} | ไม่ผ่าน: {len(s['rejected'])}")
        reasons = {}
        for r in s["rejected"]:
            reasons[r] = reasons.get(r, 0) + 1
        for r, c in reasons.items():
            print(f"    - {r}: {c}")
        if args.verbose:
            for why, t in s["rejected_titles"]:
                print(f"      [{why}] {t}")
    print("=" * 60)
    print(f"รวมได้ {len(entries)} รายการ")
    for e in entries:
        print(f"- {e['source'][:70]}")
        print(f"    digits={e['digits']} pairs={e['pairs']} top3={e['top3']} top2={e['top2']} bottom2={e['bottom2']}")
        for ev in e["evidence"]:
            print(f"    ต้นทาง: \"{ev}\"")
        print(f"    {e['url']}")
    if args.write:
        added = fa.merge_and_write(draw, entries, today.isoformat())
        print(f"บันทึกแล้ว: เพิ่มใหม่ {added} รายการ (รายการที่ใส่เองเดิมไม่ถูกทับ)")
    else:
        print("dry-run: ยังไม่ได้แก้ไฟล์ใด ๆ")


if __name__ == "__main__":
    main()
