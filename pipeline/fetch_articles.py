# -*- coding: utf-8 -*-
"""ดึงเลขเด่นจากหน้าบทความของสำนักข่าวโดยตรง (ทาง B)

หลักการ
- ตรวจ robots.txt ก่อนเปิดทุกหน้า ถ้าไม่อนุญาตหรือเช็กไม่ได้ จะข้ามสำนักนั้น
- เปิดไม่เกิน MAX_PER_SITE หน้า/สำนัก เว้นระยะ DELAY วินาที ระบุตัวตนชัดเจนใน User-Agent
- เก็บเฉพาะ "ตัวเลข + ชื่อหัวข้อสั้น ๆ + ลิงก์" ไม่เก็บเนื้อบทความ
- อ่านเลขเฉพาะที่มีป้ายกำกับชัดเจน (เช่น "เลขเด่นบน: 5 และ 9") ไม่เดา ไม่สร้างเลขกลับเอง
- ต้องมีวันที่งวดในหัวข้อหน้า (<title>) จึงจะนับ เพื่อไม่ให้เอาเลขงวดอื่นมาปน
- ค่าเริ่มต้นเป็น dry-run (ไม่เขียนไฟล์) ต้องใส่ --write ถึงจะบันทึก

หมายเหตุ: robots.txt ไม่ใช่ใบอนุญาตทางกฎหมาย ควรตรวจเงื่อนไขการใช้งานของแต่ละเว็บด้วย
"""
import argparse
import datetime as dt
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "web/public/data/lotto-sources.json"
sys.path.insert(0, str(Path(__file__).resolve().parent))

AGENT = "ThaiLottoX-Research/1.0 (personal, non-commercial; stores numbers and links only)"
ROBOT_TOKEN = "ThaiLottoX-Research"
TZ = dt.timezone(dt.timedelta(hours=7))
MAX_PER_SITE = 8
DELAY = 2.0
MAX_PAGE_BYTES = 1_500_000
MAX_SITEMAP_BYTES = 6_000_000
KEYWORDS = ("เลขเด็ด", "เลขเด่น", "หวย", "เลขดัง", "lotto", "lottery")

# ตรวจแล้วว่า robots.txt ของ 3 เว็บนี้เปิดได้ (ณ 30 ธ.ค. 2569) แต่ sitemap ยังไม่ได้ยืนยัน
SITES = [
    {"name": "Thaiger", "host": "thethaiger.com",
     "sitemaps": ["https://thethaiger.com/th/news-sitemap.xml"]},
    {"name": "ไทยรัฐ", "host": "www.thairath.co.th",
     "sitemaps": ["https://www.thairath.co.th/sitemap.xml"]},
    {"name": "เดลินิวส์", "host": "www.dailynews.co.th",
     "sitemaps": ["https://www.dailynews.co.th/sitemap_index.xml"]},
]

MONTHS = [("มกราคม", "ม.ค."), ("กุมภาพันธ์", "ก.พ."), ("มีนาคม", "มี.ค."), ("เมษายน", "เม.ย."),
          ("พฤษภาคม", "พ.ค."), ("มิถุนายน", "มิ.ย."), ("กรกฎาคม", "ก.ค."), ("สิงหาคม", "ส.ค."),
          ("กันยายน", "ก.ย."), ("ตุลาคม", "ต.ค."), ("พฤศจิกายน", "พ.ย."), ("ธันวาคม", "ธ.ค.")]
MONTH_ALT = "|".join(re.escape(x) for pair in MONTHS for x in pair)

DATE_ANY = re.compile(
    rf"(?<!\d)\d{{1,2}}\s*(?:{MONTH_ALT})\s*(?:\d{{4}}|\d{{2}})?(?!\d)"
    rf"|(?<!\d)\d{{1,2}}\s*[/.]\s*\d{{1,2}}\s*[/.]\s*(?:\d{{4}}|\d{{2}})(?!\d)"
)


def draw_date_regex(d):
    """รูปแบบวันที่งวดที่ยอมรับในหัวข้อ เช่น 2 มกราคม 2570 / 2 ม.ค. 70 / 2/1/70"""
    be = d.year + 543
    full, abbr = MONTHS[d.month - 1]
    year = rf"(?:{be}|{be % 100:02d})"
    thai = rf"(?<!\d)0?{d.day}\s*(?:{re.escape(full)}|{re.escape(abbr)})\s*{year}(?!\d)"
    slash = rf"(?<!\d)0?{d.day}\s*[/.\-]\s*0?{d.month}\s*[/.\-]\s*{year}(?!\d)"
    return re.compile(thai + "|" + slash)


# ----------------------------- แยกตัวเลข -----------------------------
SEP = r"(?:\s*(?:,|/|-|–|\+|และ|กับ)\s*)"

LABELS = {
    "topDigits": (1, r"เลขเด่นบน|เลขวิ่งบน|เด่นบน|วิ่งบน"),
    "bottomDigits": (1, r"เลขเด่นล่าง|เลขวิ่งล่าง|เด่นล่าง|วิ่งล่าง"),
    "anyDigits": (1, r"เลขเด่น|เลขวิ่ง|เลขฟัน"),
    "top3": (3, r"เลข\s*3\s*ตัวบน|3\s*ตัวบน|สามตัวบน|เลข\s*3\s*ตัวตรง|3\s*ตัวตรง"),
    "top2": (2, r"เลข\s*2\s*ตัวบน|2\s*ตัวบน|สองตัวบน"),
    "bottom2": (2, r"เลข\s*2\s*ตัวล่าง|2\s*ตัวล่าง|สองตัวล่าง|เลขท้าย\s*2\s*ตัวล่าง"),
    "pairs": (2, r"เลขท้าย\s*2\s*ตัว|เลข\s*2\s*ตัว|เลขสองตัว|เลขชน"),
}


COUNT_WORDS = r"(?:ตัว|ชุด|หลัก|คู่|ใบ|งวด|ตำแหน่ง)"


def list_pattern(length):
    """รูปแบบ "ตัวเลขชุดเดียว" ต่อท้ายป้ายกำกับ

    เลขตัวแรกห้ามตามด้วยคำนับ (เช่น "เลขเด่น 9 ชุด" = เก้าชุด ไม่ใช่เลข 9)
    เลขตัวถัด ๆ ไปในลิสต์ห้ามตามด้วยคำว่า "ตัว" เท่านั้น เพราะอาจตามด้วยป้ายถัดไป เช่น "1 และ 7 ตำแหน่ง ..."
    """
    one = rf"(?<!\d)\d{{{length}}}(?!\d)"
    first = one + rf"(?!\s*{COUNT_WORDS})"
    rest = one + r"(?!\s*ตัว)"
    return rf"({first}(?:{SEP}{rest})*)"


def numbers_after(label, length, text):
    pattern = rf"(?:{label})\s*[:：=]?\s*{list_pattern(length)}"
    found = []
    for m in re.finditer(pattern, text):
        found.extend(re.findall(rf"(?<!\d)\d{{{length}}}(?!\d)", m.group(1)))
    return found


def prepare(body_text):
    """เตรียมข้อความก่อนอ่านเลข: ปรับ "เลขเด่น (บน):" เป็น "เลขเด่นบน:" แล้วตัดวันที่ออก (กันวันที่ถูกอ่านเป็นเลข)"""
    t = re.sub(r"\s*[(（]\s*(บน|ล่าง)\s*[)）]", r"\1", body_text)
    return DATE_ANY.sub(" ", t)


def parse_numbers(body_text):
    """คืน dict ของตัวเลขที่มีป้ายกำกับชัดเจนเท่านั้น"""
    clean = prepare(body_text)
    return {key: sorted(set(numbers_after(label, length, clean))) for key, (length, label) in LABELS.items()}


# ----------------------------- HTTP / robots -----------------------------
def fetch(url, opener, limit, accept="text/html,application/xhtml+xml,application/xml"):
    req = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": accept})
    with opener(req, timeout=20) as resp:
        return resp.read(limit)


class Robots:
    """อนุญาตเมื่อ robots.txt อนุญาต หรือเว็บไม่มี robots.txt (404/410) ถ้าเช็กไม่ได้ถือว่าไม่อนุญาต"""

    def __init__(self, opener):
        self.opener = opener
        self.cache = {}
        self.status = {}

    def allowed(self, url):
        host = urllib.parse.urlsplit(url).netloc
        if host not in self.cache:
            rp = urllib.robotparser.RobotFileParser()
            try:
                raw = fetch(f"https://{host}/robots.txt", self.opener, 500_000, "text/plain")
                rp.parse(raw.decode("utf-8", "replace").splitlines())
                self.cache[host] = rp
                self.status[host] = "อ่าน robots.txt ได้"
            except urllib.error.HTTPError as exc:
                if exc.code in (404, 410):
                    self.cache[host] = None
                    self.status[host] = f"ไม่มี robots.txt ({exc.code})"
                else:
                    self.cache[host] = False
                    self.status[host] = f"อ่าน robots.txt ไม่ได้ (HTTP {exc.code}) จึงข้าม"
            except Exception as exc:  # noqa: BLE001
                self.cache[host] = False
                self.status[host] = f"อ่าน robots.txt ไม่ได้ ({type(exc).__name__}) จึงข้าม"
        rp = self.cache[host]
        if rp is False:
            return False
        if rp is None:
            return True
        return rp.can_fetch(ROBOT_TOKEN, url)


# ----------------------------- sitemap -----------------------------
def _tag(block, name):
    m = re.search(rf"<(?:[\w-]+:)?{name}[^>]*>\s*(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?\s*</(?:[\w-]+:)?{name}>", block, re.S | re.I)
    return html.unescape(m.group(1)).strip() if m else ""


def read_sitemap(url, opener, robots, depth=0):
    """คืน (รายการ url, ข้อความสถานะ) รองรับ sitemap index โดยเลือกไฟล์ที่ชื่อมี news ก่อน"""
    if not robots.allowed(url):
        return [], "robots.txt ไม่อนุญาต sitemap นี้"
    try:
        xml = fetch(url, opener, MAX_SITEMAP_BYTES, "application/xml,text/xml").decode("utf-8", "replace")
    except Exception as exc:  # noqa: BLE001
        return [], f"เปิด sitemap ไม่ได้ ({type(exc).__name__})"
    if "<sitemapindex" in xml[:2000].lower() or re.search(r"<sitemap[\s>]", xml[:5000], re.I):
        locs = [_tag(b, "loc") for b in re.findall(r"<sitemap[\s>].*?</sitemap>", xml, re.S | re.I)]
        locs = [x for x in locs if x]
        pick = [x for x in locs if "news" in x.lower()][:2] or locs[-2:]
        items, notes = [], []
        if depth >= 1:
            return [], "sitemap ซ้อนเกินระดับที่กำหนด"
        for loc in pick:
            sub, note = read_sitemap(loc, opener, robots, depth + 1)
            items.extend(sub)
            notes.append(note)
        return items, f"sitemap index -> อ่าน {len(pick)} ไฟล์"
    items = []
    for block in re.findall(r"<url[\s>].*?</url>", xml, re.S | re.I):
        loc = _tag(block, "loc")
        if loc.startswith("https://"):
            items.append({"url": loc, "title": _tag(block, "title"),
                          "when": _tag(block, "publication_date") or _tag(block, "lastmod")})
    return items, f"อ่านได้ {len(items)} ลิงก์"


def is_candidate(item):
    hay = (item["title"] + " " + urllib.parse.unquote(item["url"])).lower()
    return any(k in hay for k in KEYWORDS)


# ----------------------------- หน้าบทความ -----------------------------
def page_text(raw):
    t = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", raw)
    t = re.sub(r"(?s)<[^>]+>", " ", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def page_title(raw):
    m = re.search(r"(?is)<title[^>]*>(.*?)</title>", raw)
    return re.sub(r"\s+", " ", html.unescape(m.group(1))).strip() if m else ""


def page_published(raw, today):
    m = re.search(r'(?is)article:published_time["\'][^>]*content=["\'](\d{4}-\d{2}-\d{2})', raw) or \
        re.search(r'(?is)content=["\'](\d{4}-\d{2}-\d{2})[^"\']*["\'][^>]*article:published_time', raw)
    if m and 2000 <= int(m.group(1)[:4]) <= 2100:
        return m.group(1)
    return today


def build_entry(url, raw, publisher, draw, today):
    """คืน (entry หรือ None, เหตุผลถ้าไม่ผ่าน)"""
    title = page_title(raw)
    if not draw_date_regex(dt.date.fromisoformat(draw)).search(title):
        return None, "หัวข้อไม่มีวันที่งวดนี้"
    found = parse_numbers(page_text(raw))
    digits = sorted(set(found["topDigits"] + found["bottomDigits"] + found["anyDigits"]))
    if not (digits or found["pairs"] or found["top3"] or found["top2"] or found["bottom2"]):
        return None, "ไม่พบเลขที่มีป้ายกำกับชัดเจน"
    parts = []
    if found["topDigits"]:
        parts.append("เด่นบน " + ",".join(found["topDigits"]))
    if found["bottomDigits"]:
        parts.append("เด่นล่าง " + ",".join(found["bottomDigits"]))
    if found["anyDigits"]:
        parts.append("เด่น " + ",".join(found["anyDigits"]))
    entry = {
        "source": title[:140], "publisher": publisher, "date": draw,
        "published": page_published(raw, today), "url": url,
        "digits": digits, "pairs": sorted(set(found["pairs"] + found["top2"] + found["bottom2"])),
        "top3": found["top3"], "top2": found["top2"], "bottom2": found["bottom2"],
        "group": url, "auto": True,
        "note": "ดึงอัตโนมัติจากหน้าบทความ (" + (" / ".join(parts) or "ดูลิงก์") +
                ") เฉพาะเลขที่ระบุป้ายชัดเจน ตารางจับคู่ที่สื่อทำเพิ่มไม่ถูกนับ โปรดตรวจกับต้นทาง",
    }
    return entry, ""


def norm_url(u):
    s = urllib.parse.urlsplit(u)
    return f"{s.scheme}://{s.netloc}{s.path}".rstrip("/")


# ----------------------------- ตัวรันหลัก -----------------------------
def run(draw, opener=urllib.request.urlopen, sleep=time.sleep, sites=SITES, urls=None, max_per_site=MAX_PER_SITE):
    today = dt.datetime.now(TZ).date().isoformat()
    robots = Robots(opener)
    entries, report = [], []

    def visit(url, publisher, stat):
        if not robots.allowed(url):
            stat["blocked"] += 1
            return
        stat["fetched"] += 1
        try:
            raw = fetch(url, opener, MAX_PAGE_BYTES).decode("utf-8", "replace")
        except Exception as exc:  # noqa: BLE001
            stat["errors"].append(f"{type(exc).__name__}")
            return
        finally:
            sleep(DELAY)
        entry, why = build_entry(url, raw, publisher, draw, today)
        if entry:
            entries.append(entry)
            stat["accepted"] += 1
        else:
            stat["rejected"].append(why)

    if urls:
        for u in urls:
            host = urllib.parse.urlsplit(u).netloc
            name = next((s["name"] for s in sites if s["host"] == host), host)
            stat = {"site": name, "robots": "", "sitemap": "ระบุลิงก์เอง", "candidates": len(urls),
                    "fetched": 0, "blocked": 0, "accepted": 0, "rejected": [], "errors": []}
            visit(u, name, stat)
            stat["robots"] = robots.status.get(host, "")
            report.append(stat)
        return entries, report

    for site in sites:
        stat = {"site": site["name"], "robots": "", "sitemap": "", "candidates": 0,
                "fetched": 0, "blocked": 0, "accepted": 0, "rejected": [], "errors": []}
        items, notes = [], []
        for sm in site["sitemaps"]:
            got, note = read_sitemap(sm, opener, robots)
            items.extend(got)
            notes.append(note)
        stat["sitemap"] = "; ".join(notes)
        stat["robots"] = robots.status.get(site["host"], "")
        seen, cands = set(), []
        for it in sorted(items, key=lambda x: x["when"], reverse=True):
            if urllib.parse.urlsplit(it["url"]).netloc != site["host"] or it["url"] in seen:
                continue
            seen.add(it["url"])
            if is_candidate(it):
                cands.append(it)
        stat["candidates"] = len(cands)
        for it in cands[:max_per_site]:
            visit(it["url"], site["name"], stat)
        report.append(stat)
    return entries, report


def merge_and_write(draw, entries, today):
    prev = json.loads(OUTPUT.read_text(encoding="utf-8")) if OUTPUT.exists() else {}
    combined = {}
    for x in prev.get("entries", []):
        if x.get("date") == draw and x.get("url"):
            combined[norm_url(x["url"])] = x
    added = 0
    for e in entries:
        key = norm_url(e["url"])
        if key not in combined:  # ไม่ทับรายการที่ตรวจและใส่เองไว้แล้ว
            combined[key] = e
            added += 1
    out = {"updatedAt": today, "drawDate": draw, "entries": sorted(combined.values(), key=lambda x: (x.get("publisher", ""), x["url"]))}
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    return added


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    ap = argparse.ArgumentParser(description="ดึงเลขเด่นจากหน้าบทความ (ค่าเริ่มต้น dry-run)")
    ap.add_argument("--draw", help="วันที่ออกรางวัล YYYY-MM-DD (ไม่ใส่ = งวดถัดไป)")
    ap.add_argument("--url", action="append", help="ทดสอบกับลิงก์บทความที่ระบุเอง (ใส่ซ้ำได้)")
    ap.add_argument("--write", action="store_true", help="บันทึกลง lotto-sources.json")
    ap.add_argument("--max", type=int, default=MAX_PER_SITE, help="จำนวนหน้าสูงสุดต่อสำนัก")
    args = ap.parse_args()

    today = dt.datetime.now(TZ).date()
    if args.draw:
        draw = args.draw
    else:
        from collect_sources import next_draw
        draw = next_draw(today)
    print(f"งวดเป้าหมาย: {draw} | โหมด: {'บันทึกไฟล์' if args.write else 'dry-run (ไม่แก้ไฟล์)'}")

    entries, report = run(draw, urls=args.url, max_per_site=max(1, min(args.max, 20)))
    for s in report:
        print("=" * 60)
        print(f"สำนัก: {s['site']}")
        print(f"  robots.txt : {s['robots'] or '-'}")
        print(f"  sitemap    : {s['sitemap']}")
        print(f"  ลิงก์ที่เข้าข่าย: {s['candidates']} | เปิดอ่านแล้ว: {s['fetched']} | ถูกบล็อกด้วย robots: {s['blocked']}")
        print(f"  ได้เลข: {s['accepted']} | ไม่ผ่าน: {len(s['rejected'])} | ผิดพลาด: {len(s['errors'])}")
        reasons = {}
        for r in s["rejected"]:
            reasons[r] = reasons.get(r, 0) + 1
        for r, c in reasons.items():
            print(f"    - {r}: {c}")
    print("=" * 60)
    print(f"รวมได้ {len(entries)} รายการ")
    for e in entries:
        print(f"- [{e['publisher']}] {e['source'][:60]}")
        print(f"    digits={e['digits']} pairs={e['pairs']} top3={e['top3']} top2={e['top2']} bottom2={e['bottom2']}")
        print(f"    {e['url']}")
    if args.write:
        added = merge_and_write(draw, entries, today.isoformat())
        print(f"บันทึกแล้ว: เพิ่มใหม่ {added} รายการ (รายการที่ใส่เองเดิมไม่ถูกทับ)")
    else:
        print("dry-run: ยังไม่ได้แก้ไฟล์ใด ๆ")


if __name__ == "__main__":
    main()
