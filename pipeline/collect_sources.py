"""Conservative lottery-source collector. Python stdlib only.

Discover candidate articles from Google News RSS; extract only explicitly labelled
numbers from RSS descriptions. No prediction and no claims of publisher endorsement.
"""
import argparse
import datetime as dt
import html
import json
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'web/public/data/lotto-sources.json'
CONFIG = ROOT / 'pipeline/source-feeds.json'
TZ = dt.timezone(dt.timedelta(hours=7))
AGENT = 'ThaiLottoX-Research/1.0 (RSS metadata only; contact site owner for full-text rights)'

def next_draw(today):
    # Calendar overrides are manually verifiable, not inferred from news snippets.
    overrides = {'2027-01-01': '2027-01-02', '2027-01-16': '2027-01-17'}
    for month_offset in range(3):
        y = today.year + (today.month - 1 + month_offset) // 12
        m = (today.month - 1 + month_offset) % 12 + 1
        for day in (1, 16):
            candidate = dt.date(y, m, day)
            actual = dt.date.fromisoformat(overrides.get(candidate.isoformat(), candidate.isoformat()))
            if actual >= today:
                return actual.isoformat()
    raise RuntimeError('No future draw')

def text(node):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', node or ''))).strip()

def extract(description):
    """Extract only immediately labelled explicit digits; never generate permutations."""
    value = text(description)
    digits, pairs = set(), set()
    # Deliberately narrow: reject long passages with ambiguous dates, lottery results.
    for label, dest, pattern in [
        (r'(?:เลขเด่น|เลขวิ่ง|เลขฟัน|เด่นบน|เด่นล่าง)', digits, r'(?<!\d)\d(?!\d)'),
        (r'(?:เลขสองตัว|เลข 2 ตัว|เลขท้ายสองตัว|เลขท้าย 2 ตัว|เลขชน)', pairs, r'(?<!\d)\d{2}(?!\d)')
    ]:
        for match in re.finditer(label + r'\s*[:：-]?\s*((?:\d{1,2}\s*[,/–-]\s*){0,8}\d{1,2})', value, re.I):
            dest.update(re.findall(pattern, match.group(1)))
    return sorted(digits), sorted(pairs)


def extract_categories(description):
    """Return only explicitly labeled lottery categories from an RSS excerpt.

    Conservative extraction: a label must immediately precede a numeric list.
    Leading zeroes are preserved. Never infer top/bottom from generic pairs.
    """
    value = text(description)
    specs = {
        'top3': (r'(?:เลข\s*3\s*ตัวบน|3\s*ตัวบน|สามตัวบน|เลขสามตัวบน)', 3),
        'top2': (r'(?:เลข\s*2\s*ตัวบน|2\s*ตัวบน|สองตัวบน|เลขสองตัวบน)', 2),
        'bottom2': (r'(?:เลข\s*2\s*ตัวล่าง|2\s*ตัวล่าง|สองตัวล่าง|เลขสองตัวล่าง|เลขท้าย\s*2\s*ตัว)', 2),
    }
    result = {}
    for field, (label, length) in specs.items():
        numbers = set()
        pattern = label + r'\s*[:：=-]?\s*((?:(?<!\d)\d{'+str(length)+r'}(?!\d)\s*[,/–-]\s*){0,8}(?<!\d)\d{'+str(length)+r'}(?!\d))'
        for match in re.finditer(pattern, value, re.I):
            for number in re.findall(r'(?<!\d)\d{'+str(length)+r'}(?!\d)', match.group(1)):
                numbers.add(number)
        result[field] = sorted(numbers)
    return result

def collect(config, draw, opener=urllib.request.urlopen):
    entries = []
    for feed in config['feeds']:
        query = f'({feed["query"]}) "{dt.date.fromisoformat(draw).day}" "{dt.date.fromisoformat(draw).month}" หวย'
        url = 'https://news.google.com/rss/search?' + urllib.parse.urlencode({'q': query, 'hl': 'th', 'gl': 'TH', 'ceid': 'TH:th'})
        try:
            request = urllib.request.Request(url, headers={'User-Agent': AGENT})
            with opener(request, timeout=18) as response:
                root = ET.fromstring(response.read(1_000_000))
        except (OSError, ET.ParseError, TimeoutError) as exc:
            print(f'Feed unavailable ({feed["name"]}): {exc}')
            continue
        for item in root.findall('./channel/item')[:25]:
            title = text(item.findtext('title'))
            summary = text(item.findtext('description'))
            link = (item.findtext('link') or '').strip()
            if not link.startswith('https://'):
                continue
            # News feeds frequently surface old articles; require year and draw date in title.
            d = dt.date.fromisoformat(draw)
            buddhist = str(d.year + 543)
            if not (buddhist in title or str(d.year) in title):
                continue
            if not re.search(rf'(?<!\d){d.day}(?!\d)', title):
                continue
            digits, pairs = extract(summary)
            categories = extract_categories(summary)
            if not digits and not pairs and not any(categories.values()):
                continue
            entries.append({'source': title[:140], 'publisher': feed['name'], 'date': draw,
                            'published': dt.datetime.now(TZ).date().isoformat(), 'url': link,
                            'digits': digits, 'pairs': pairs, **categories, 'group': link,
                            'note': 'ดึงจากคำอธิบาย RSS อัตโนมัติ โปรดตรวจสอบบทความต้นทาง'})
    # Deduplicate by URL, retain one article even when several queries return it.
    return list({x['url']: x for x in entries}.values())[:60]

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--date', help='Override current date for testing (YYYY-MM-DD)')
    args = parser.parse_args()
    today = dt.date.fromisoformat(args.date) if args.date else dt.datetime.now(TZ).date()
    draw = next_draw(today)
    config = json.loads(CONFIG.read_text(encoding='utf-8'))
    previous = json.loads(OUTPUT.read_text(encoding='utf-8')) if OUTPUT.exists() else {}
    found = collect(config, draw)
    # Do not discard previously vetted records for the same draw if a feed fails.
    retained = [x for x in previous.get('entries', []) if x.get('date') == draw]
    combined = {x['url']: x for x in retained if x.get('url')}
    for row in found:
        combined.setdefault(row['url'], row)
    entries = sorted(combined.values(), key=lambda x: (x['publisher'], x['url']))
    new = {'updatedAt': today.isoformat(), 'drawDate': draw, 'entries': entries}
    # Avoid redeploys on a date-only change.
    if previous.get('drawDate') == draw and previous.get('entries') == entries:
        print(f'No change; draw={draw}, entries={len(entries)}')
        return
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(new, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Updated {OUTPUT}: draw={draw}, entries={len(entries)}, new={len(found)}')

if __name__ == '__main__':
    main()
