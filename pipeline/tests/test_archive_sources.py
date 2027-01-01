# -*- coding: utf-8 -*-
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import archive_sources as ar


def entry(url, draw="2027-01-02", publisher="Thaiger", **kw):
    e = {"source": "เลขเด็ด " + url[-3:], "publisher": publisher, "date": draw, "published": "2026-12-28",
         "url": url, "digits": ["5"], "pairs": ["12"]}
    e.update(kw)
    return e


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.src = self.tmp / "lotto-sources.json"
        self.dir = self.tmp / "archive"

    def put(self, draw, entries, updated="2026-12-30"):
        self.src.write_text(json.dumps({"updatedAt": updated, "drawDate": draw, "entries": entries}, ensure_ascii=False), encoding="utf-8")

    def snap(self, today="2026-12-30"):
        return ar.snapshot(self.src, self.dir, today)

    def test_create_then_unchanged_then_updated(self):
        self.put("2027-01-02", [entry("https://a.test/1"), entry("https://a.test/2")])
        self.assertEqual(self.snap()[0], "created")
        f = self.dir / "2027-01-02.json"
        first = f.read_bytes()
        # วันที่ตรวจล่าสุดเปลี่ยนอย่างเดียว ต้องไม่เขียนไฟล์
        self.put("2027-01-02", [entry("https://a.test/2"), entry("https://a.test/1")], updated="2026-12-31")
        self.assertEqual(self.snap("2026-12-31")[0], "unchanged")
        self.assertEqual(f.read_bytes(), first)
        # มีรายการใหม่
        self.put("2027-01-02", [entry("https://a.test/1"), entry("https://a.test/2"), entry("https://a.test/3")])
        self.assertEqual(self.snap("2027-01-01")[0], "updated")
        doc = json.loads(f.read_text(encoding="utf-8"))
        self.assertEqual((len(doc["entries"]), doc["lastChanged"]), (3, "2027-01-01"))

    def test_draw_change_keeps_old_draw(self):
        self.put("2027-01-02", [entry("https://a.test/1")])
        self.snap()
        # ระบบขึ้นงวดใหม่ แต่ยังไม่มีรายการ: ต้องไม่ทับงวดเก่า
        self.put("2027-01-16", [])
        self.assertEqual(self.snap("2027-01-03")[0], "skipped")
        self.assertTrue((self.dir / "2027-01-02.json").exists())
        self.assertFalse((self.dir / "2027-01-16.json").exists())
        # งวดใหม่มีรายการ
        self.put("2027-01-16", [entry("https://b.test/1", draw="2027-01-16")])
        self.assertEqual(self.snap("2027-01-10")[0], "created")
        self.assertTrue(ar.rebuild_index(self.dir))
        idx = json.loads((self.dir / "index.json").read_text(encoding="utf-8"))
        self.assertEqual([d["drawDate"] for d in idx["draws"]], ["2027-01-16", "2027-01-02"])
        self.assertEqual(idx["draws"][0]["entries"], 1)
        self.assertFalse(ar.rebuild_index(self.dir))  # ไม่เปลี่ยน = ไม่เขียน

    def test_filters_bad_entries(self):
        self.put("2027-01-02", [
            entry("https://a.test/ok/"), entry("https://a.test/ok"),           # ซ้ำ (ต่างแค่ / ท้าย)
            entry("http://a.test/insecure"), entry("javascript:alert(1)"),     # ไม่ใช่ https
            entry("https://a.test/other", draw="2026-12-17"),                 # คนละงวด
            "not-a-dict", {"url": "https://a.test/nodate"},
        ])
        self.assertEqual(self.snap()[0], "created")
        doc = json.loads((self.dir / "2027-01-02.json").read_text(encoding="utf-8"))
        self.assertEqual(len(doc["entries"]), 1)

    def test_invalid_draw_dates_are_rejected(self):
        for bad in ("../evil", "2027-13-45", "2027-1-2", "", None, 20270102):
            self.put(bad, [entry("https://a.test/1", draw=bad)])
            self.assertEqual(self.snap()[0], "skipped", bad)
        self.assertFalse(self.dir.exists() and any(self.dir.iterdir()))

    def test_unreadable_source_and_corrupt_archive(self):
        self.assertEqual(self.snap()[0], "skipped")  # ไม่มีไฟล์
        self.src.write_text("{not json", encoding="utf-8")
        self.assertEqual(self.snap()[0], "skipped")
        self.put("2027-01-02", [entry("https://a.test/1")])
        self.dir.mkdir()
        (self.dir / "2027-01-02.json").write_text("{broken", encoding="utf-8")
        self.assertEqual(self.snap()[0], "created")  # สำเนาเสียอ่านไม่ได้ จึงสร้างใหม่ทับ
        (self.dir / "2020-01-01.json").write_text("{broken", encoding="utf-8")
        (self.dir / "2020-02-02.json").write_text(json.dumps({"drawDate": "other", "entries": []}), encoding="utf-8")
        ar.rebuild_index(self.dir)
        idx = json.loads((self.dir / "index.json").read_text(encoding="utf-8"))
        self.assertEqual([d["drawDate"] for d in idx["draws"]], ["2027-01-02"])  # ไฟล์เสียไม่ถูกใส่ index

    def test_no_index_for_empty_archive(self):
        self.assertFalse(ar.rebuild_index(self.dir))
        self.assertFalse(self.dir.exists())

    def test_output_is_lf_and_utf8(self):
        self.put("2027-01-02", [entry("https://a.test/1", source="เลขเด็ด ม้าสีหมอก")])
        self.snap()
        raw = (self.dir / "2027-01-02.json").read_bytes()
        self.assertNotIn(b"\r\n", raw)
        self.assertIn("ม้าสีหมอก".encode("utf-8"), raw)


if __name__ == "__main__":
    unittest.main()
