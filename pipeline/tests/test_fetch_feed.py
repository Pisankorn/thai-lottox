# -*- coding: utf-8 -*-
import datetime as dt
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_feed as ff
from test_fetch_articles import make_opener

FEED_URL = "https://thethaiger.com/th/check-lottery/feed/"


def item(title, body, link, pub="Mon, 28 Dec 2026 05:38:00 +0000"):
    return (f"<item><title>{title}</title><link>{link}</link><pubDate>{pub}</pubDate>"
            f"<description>ย่อ</description><content:encoded><![CDATA[<p>{body}</p><script>x='เลขเด่น 8'</script>]]></content:encoded></item>")


def feed(*items):
    return ('<?xml version="1.0"?><rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>'
            + "".join(items) + "</channel></rss>")


GOOD_BODY = "เลขเด็ดสำนักตัวอย่าง เลขเด่นบน: 5 และ 9 เลขเด่นล่าง: 1 และ 7 ตำแหน่ง เลขจับคู่ บน 59, 95 ล่าง 17, 71"
ROBOTS_OK = {"https://thethaiger.com/robots.txt": "User-agent: *\nDisallow: /search/"}


class FeedTests(unittest.TestCase):
    def run_feed(self, *items, extra=None):
        pages = dict(ROBOTS_OK)
        pages[FEED_URL] = feed(*items)
        pages.update(extra or {})
        return ff.run("2027-01-02", make_opener(pages))

    def test_good_item_with_evidence_and_date(self):
        entries, report = self.run_feed(item("เลขเด็ดสำนักตัวอย่าง 2/1/70", GOOD_BODY, "https://thethaiger.com/th/news/1/"))
        self.assertEqual(len(entries), 1)
        e = entries[0]
        self.assertEqual(e["digits"], ["1", "5", "7", "9"])
        self.assertEqual(e["pairs"], [])
        self.assertEqual(e["published"], "2026-12-28")
        self.assertTrue(any("เลขเด่นบน: 5 และ 9" in s for s in e["evidence"]))
        self.assertTrue(all(len(s) <= ff.EVIDENCE_LEN for s in e["evidence"]))
        self.assertEqual(report[0]["items"], 1)

    def test_script_content_is_ignored(self):
        entries, _ = self.run_feed(item("ตัวอย่าง 2/1/70", "เลขเด่นบน: 5", "https://thethaiger.com/th/news/1/"))
        self.assertEqual(entries[0]["digits"], ["5"])  # ไม่มี 8 จาก <script>

    def test_rejections(self):
        entries, report = self.run_feed(
            item("หวยลาววันนี้ 2/1/70", GOOD_BODY, "https://thethaiger.com/th/news/2/"),
            item("วิเคราะห์เลขชนกัน เทียบเลขเด็ด 2/1/70", GOOD_BODY, "https://thethaiger.com/th/news/3/"),
            item("เลขเด็ด 17 ธันวาคม 2569", GOOD_BODY, "https://thethaiger.com/th/news/4/"),
            item("เลขเด็ดไม่มีตัวเลข 2/1/70", "ไม่มีป้ายกำกับ 59 95", "https://thethaiger.com/th/news/5/"),
        )
        self.assertEqual(entries, [])
        r = report[0]["rejected"]
        self.assertIn("ไม่ใช่สลากกินแบ่งรัฐบาลไทย", r)
        self.assertIn("บทความรวม/เทียบหลายสำนัก ไม่นับเพื่อกันนับซ้ำ", r)
        self.assertIn("หัวข้อไม่มีวันที่งวดนี้", r)
        self.assertIn("ไม่พบเลขที่มีป้ายกำกับชัดเจน", r)

    def test_derived_numerology_rejected(self):
        entries, report = self.run_feed(
            item("เลขเด็ดวันคริสต์มาส 2569 เปิดเลขจากปฏิทิน งวด 2 ม.ค. 70", "เลข 2 ตัว: 24, 25, 42", "https://thethaiger.com/th/news/6/"),
            item("เลขเด็ดพระเจ้าตากสิน 2/1/70 เลขมงคลจากพระราชประวัติ", "สรุปเลข 2 ตัว: 28, 12", "https://thethaiger.com/th/news/7/"),
        )
        self.assertEqual(entries, [])
        self.assertEqual(set(report[0]["rejected"]), {"ชุดเลขที่ผู้เขียนคำนวณเองจากวันที่/เหตุการณ์ ไม่ใช่ผู้ให้เลข"})
        self.assertEqual(len(report[0]["rejected_titles"]), 2)

    def test_evidence_covers_every_match(self):
        body = "ที่มาปฏิทิน เลข 2 ตัว: 24, 25 ตำนาน เลข 2 ตัว: 09, 90"
        entries, _ = self.run_feed(item("เลขเด็ดตัวอย่าง 2/1/70", body, "https://thethaiger.com/th/news/8/"))
        e = entries[0]
        self.assertEqual(e["pairs"], ["09", "24", "25", "90"])
        joined = " | ".join(e["evidence"])
        for n in ("24", "25", "09", "90"):
            self.assertIn(n, joined)

    def test_top_bottom_two_digit_fields(self):
        body = ("ชุดเลขบน เลขเด่น (บน): 5 – 8 เลขท้ายสองตัว (บน): 15 – 35 "
                "ชุดเลขล่าง เลขเด่น (ล่าง): 4 – 7 เลขท้ายสองตัว (ล่าง): 40 – 49")
        entries, _ = self.run_feed(item("เลขเด็ด ม้าสีหมอก งวด 2/1/70", body, "https://thethaiger.com/th/news/10/"))
        e = entries[0]
        self.assertEqual((e["top2"], e["bottom2"]), (["15", "35"], ["40", "49"]))
        self.assertEqual(e["pairs"], ["15", "35", "40", "49"])
        self.assertEqual(e["digits"], ["4", "5", "7", "8"])
        self.assertTrue(any("15" in s for s in e["evidence"]) and any("40" in s for s in e["evidence"]))

    def test_license_plate_numerology_rejected(self):
        entries, report = self.run_feed(item("เลขเด็ด หลวงปู่สุข คอหวยส่องทะเบียนรถรับงวด 2 ม.ค. 70",
                                             "เลข 2 ตัว: 68, 86, 87", "https://thethaiger.com/th/news/11/"))
        self.assertEqual(entries, [])
        self.assertEqual(len(report[0]["rejected_titles"]), 1)

    def test_non_https_links_dropped(self):
        entries, report = self.run_feed(item("ตัวอย่าง 2/1/70", GOOD_BODY, "http://thethaiger.com/th/news/9/"))
        self.assertEqual((entries, report[0]["items"]), ([], 0))

    def test_robots_disallow_means_no_fetch(self):
        log = []
        pages = {"https://thethaiger.com/robots.txt": "User-agent: *\nDisallow: /", FEED_URL: feed()}
        entries, report = ff.run("2027-01-02", make_opener(pages, log))
        self.assertEqual(entries, [])
        self.assertNotIn(FEED_URL, log)
        self.assertIn("robots", report[0]["error"])

    def test_bad_xml_and_network_error(self):
        _, report = self.run_feed(extra={FEED_URL: "<rss><oops"})
        self.assertIn("ParseError", report[0]["error"])
        pages = dict(ROBOTS_OK)
        pages[FEED_URL] = 503
        _, report = ff.run("2027-01-02", make_opener(pages))
        self.assertIn("HTTPError", report[0]["error"])

    def test_bad_pubdate_falls_back_to_today(self):
        entries, _ = self.run_feed(item("ตัวอย่าง 2/1/70", GOOD_BODY, "https://thethaiger.com/th/news/1/", pub="not a date"))
        self.assertEqual(entries[0]["published"], dt.datetime.now(ff.fa.TZ).date().isoformat())


if __name__ == "__main__":
    unittest.main()
