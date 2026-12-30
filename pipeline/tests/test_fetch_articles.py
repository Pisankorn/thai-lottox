# -*- coding: utf-8 -*-
import datetime as dt
import io
import sys
import unittest
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_articles as fa


class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def make_opener(pages, log=None):
    """pages: url -> str | int(HTTP code) | Exception"""
    def opener(req, timeout=0):
        url = req.full_url
        if log is not None:
            log.append(url)
        v = pages.get(url, 404)
        if isinstance(v, Exception):
            raise v
        if isinstance(v, int):
            raise urllib.error.HTTPError(url, v, "x", {}, None)
        return Resp(v.encode("utf-8"))
    return opener


# ข้อความจำลองตามรูปแบบหน้า Thaiger ที่ตรวจแล้ว (เขียนขึ้นเอง ไม่ได้คัดลอกบทความ)
ARTICLE_BODY = (
    "เลขเด็ดสำนักตัวอย่าง งวด 2 มกราคม 2570 ให้เลขเด่นบน 2 ตัว และเลขเด่นล่าง 2 ตัว "
    "พร้อมชุดจับคู่เลขท้าย 2 ตัว เลขเด่นบน: 5 และ 9 เลขเด่นล่าง: 1 และ 7 "
    "ตำแหน่ง เลขจับคู่ บน 59, 95 ล่าง 17, 71 "
    "งวดก่อนรางวัลที่ 1 ออกหมายเลข 605203 และเลขท้าย 2 ตัวออก 01 "
    "2 ตัวบนคือ 03 และ 2 ตัวล่างคือ 01"
)


def article_html(title="ตัวอย่าง 2/1/70 เลขเด็ดบน-ล่าง", body=ARTICLE_BODY):
    return (f"<html><head><title>{title}</title>"
            '<meta property="article:published_time" content="2026-12-28T12:38:00+07:00">'
            f"<script>var x='เลขเด่น 8';</script></head><body><p>{body}</p></body></html>")


class ParseTests(unittest.TestCase):
    def test_labelled_digits_only(self):
        r = fa.parse_numbers(ARTICLE_BODY)
        self.assertEqual(r["topDigits"], ["5", "9"])
        self.assertEqual(r["bottomDigits"], ["1", "7"])

    def test_count_words_and_old_results_not_parsed(self):
        r = fa.parse_numbers(ARTICLE_BODY)
        self.assertEqual(r["top3"], [])
        self.assertEqual(r["top2"], [])
        self.assertEqual(r["bottom2"], [])
        self.assertEqual(r["pairs"], [])  # "เลขท้าย 2 ตัวออก 01" และตารางจับคู่ห้ามถูกนับ
        self.assertEqual(r["anyDigits"], [])

    def test_explicit_categories(self):
        r = fa.parse_numbers("3 ตัวบน: 012, 456 2 ตัวบน: 61/16 2 ตัวล่าง: 05 และ 50")
        self.assertEqual(r["top3"], ["012", "456"])
        self.assertEqual(r["top2"], ["16", "61"])
        self.assertEqual(r["bottom2"], ["05", "50"])

    def test_dates_are_not_digits(self):
        for t in ("เลขเด่น 2 มกราคม 2570", "เลขเด่น 2/1/70", "เลขวิ่ง 2 ม.ค. 70"):
            self.assertEqual(fa.parse_numbers(t)["anyDigits"], [], t)

    def test_count_words_are_not_numbers(self):
        # จากบทความจริง: "คัดเลขเด่น 9 ชุด" หมายถึงจำนวนชุด ไม่ใช่เลข 9
        for t in ("พร้อมคัดเลขเด่น 9 ชุด ลุ้นรับทรัพย์", "เลขเด่น 5 หลัก", "เลขเด่น 3 คู่"):
            self.assertEqual(fa.parse_numbers(t)["anyDigits"], [], t)
        self.assertEqual(fa.parse_numbers("เลขเด่น : 5 เลข 2 ตัว : 53 – 23 – 58")["anyDigits"], ["5"])

    def test_fun_digit_label(self):
        r = fa.parse_numbers("เลขฟัน : 3 เลข 2 ตัว : 36 – 39 – 30 – 69 – 60 – 90 ชุดเลข : 3690")
        self.assertEqual(r["anyDigits"], ["3"])
        self.assertEqual(r["pairs"], ["30", "36", "39", "60", "69", "90"])

    # ข้อความตามรูปแบบจริงของบทความ ม้าสีหมอก บน Thaiger (ป้ายมีวงเล็บ (บน)/(ล่าง))
    HORSE = ("พร้อมเลขท้าย 2 ตัว 8 ชุด ชุดเลขบน เลขเด่น (บน): 5 – 8 เลขวิ่ง (บน): 5 เลขท้ายสองตัว (บน): 15 – 35 – 18 – 38 "
             "ชุดเลขล่าง เลขเด่น (ล่าง): 4 – 7 เลขวิ่ง (ล่าง): 4 เลขท้ายสองตัว (ล่าง): 40 – 49 – 70 – 79")

    def test_parenthesised_top_bottom_labels(self):
        r = fa.parse_numbers(self.HORSE)
        self.assertEqual(r["topDigits"], ["5", "8"])
        self.assertEqual(r["bottomDigits"], ["4", "7"])
        self.assertEqual(r["top2"], ["15", "18", "35", "38"])
        self.assertEqual(r["bottom2"], ["40", "49", "70", "79"])
        self.assertEqual(r["pairs"], [])  # "เลขท้าย 2 ตัว 8 ชุด" คือจำนวนชุด ไม่ใช่เลข

    def test_same_result_without_parentheses(self):
        plain = ("เลขเด่นบน: 5 - 8 เลขวิ่งบน: 5 เลข 2 ตัวบน: 15 - 35 - 18 - 38 "
                 "เลขเด่นล่าง: 4 - 7 เลขวิ่งล่าง: 4 เลข 2 ตัวล่าง: 40 - 49 - 70 - 79")
        a, b = fa.parse_numbers(self.HORSE), fa.parse_numbers(plain)
        for k in ("topDigits", "bottomDigits", "top2", "bottom2"):
            self.assertEqual(a[k], b[k], k)

    def test_too_long_not_truncated(self):
        self.assertEqual(fa.parse_numbers("3 ตัวบน 1234")["top3"], [])

    def test_draw_date_in_title(self):
        rx = fa.draw_date_regex(dt.date(2027, 1, 2))
        for ok in ("2/1/70", "2 มกราคม 2570", "2 ม.ค. 70", "02/01/2570", "งวด 2 ม.ค.70"):
            self.assertTrue(rx.search(ok), ok)
        for bad in ("17 ธันวาคม 2569", "12 มกราคม 2570", "2 กุมภาพันธ์ 2570", "2/1/69"):
            self.assertFalse(rx.search(bad), bad)


class RobotsTests(unittest.TestCase):
    def test_disallow(self):
        r = fa.Robots(make_opener({"https://a.test/robots.txt": "User-agent: *\nDisallow: /"}))
        self.assertFalse(r.allowed("https://a.test/x"))

    def test_allow(self):
        r = fa.Robots(make_opener({"https://a.test/robots.txt": "User-agent: *\nDisallow: /search/"}))
        self.assertTrue(r.allowed("https://a.test/news/1"))
        self.assertFalse(r.allowed("https://a.test/search/x"))

    def test_missing_robots_allows_but_error_denies(self):
        self.assertTrue(fa.Robots(make_opener({})).allowed("https://a.test/x"))
        self.assertFalse(fa.Robots(make_opener({"https://a.test/robots.txt": 500})).allowed("https://a.test/x"))
        self.assertFalse(fa.Robots(make_opener({"https://a.test/robots.txt": OSError("down")})).allowed("https://a.test/x"))


class RunTests(unittest.TestCase):
    SM = ("<urlset xmlns:news='x'>"
          "<url><loc>https://a.test/th/news/1</loc><news:news><news:title>เลขเด็ด 2/1/70</news:title></news:news><lastmod>2026-12-28</lastmod></url>"
          "<url><loc>https://a.test/th/news/2</loc><news:news><news:title>ข่าวกีฬา</news:title></news:news></url>"
          "<url><loc>https://other.test/th/news/3</loc><news:news><news:title>เลขเด็ด</news:title></news:news></url>"
          "</urlset>")

    def test_end_to_end(self):
        site = [{"name": "A", "host": "a.test", "sitemaps": ["https://a.test/sm.xml"]}]
        log = []
        pages = {"https://a.test/robots.txt": "User-agent: *\nDisallow: /search/",
                 "https://a.test/sm.xml": self.SM,
                 "https://a.test/th/news/1": article_html()}
        sleeps = []
        entries, report = fa.run("2027-01-02", make_opener(pages, log), sleeps.append, site)
        self.assertEqual(len(entries), 1)
        e = entries[0]
        self.assertEqual((e["digits"], e["published"], e["publisher"]), (["1", "5", "7", "9"], "2026-12-28", "A"))
        self.assertEqual(e["pairs"], [])
        self.assertNotIn("https://a.test/th/news/2", log)      # ไม่เข้าข่ายคีย์เวิร์ด ไม่ถูกเปิด
        self.assertNotIn("https://other.test/th/news/3", log)  # โดเมนอื่นไม่ถูกเปิด
        self.assertEqual(sleeps, [fa.DELAY])
        self.assertEqual(report[0]["accepted"], 1)

    def test_blocked_site_is_not_fetched(self):
        site = [{"name": "B", "host": "b.test", "sitemaps": ["https://b.test/sm.xml"]}]
        log = []
        pages = {"https://b.test/robots.txt": "User-agent: *\nDisallow: /"}
        entries, report = fa.run("2027-01-02", make_opener(pages, log), lambda s: None, site)
        self.assertEqual(entries, [])
        self.assertNotIn("https://b.test/sm.xml", log)

    def test_wrong_draw_date_rejected(self):
        site = [{"name": "A", "host": "a.test", "sitemaps": ["https://a.test/sm.xml"]}]
        pages = {"https://a.test/robots.txt": "", "https://a.test/sm.xml": self.SM,
                 "https://a.test/th/news/1": article_html(title="เลขเด็ด 17 ธันวาคม 2569")}
        entries, report = fa.run("2027-01-02", make_opener(pages), lambda s: None, site)
        self.assertEqual(entries, [])
        self.assertEqual(report[0]["rejected"], ["หัวข้อไม่มีวันที่งวดนี้"])

    def test_direct_url_mode(self):
        pages = {"https://a.test/robots.txt": "", "https://a.test/x": article_html()}
        entries, _ = fa.run("2027-01-02", make_opener(pages), lambda s: None, [], urls=["https://a.test/x"])
        self.assertEqual(len(entries), 1)


if __name__ == "__main__":
    unittest.main()
