import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collect_sources import next_draw, extract
import datetime as dt

class Tests(unittest.TestCase):
    def test_special_draw(self):
        self.assertEqual(next_draw(dt.date(2026, 12, 30)), '2027-01-02')
        self.assertEqual(next_draw(dt.date(2027, 1, 3)), '2027-01-17')
    def test_explicit_only(self):
        a,b=extract('เลขเด่น: 4-6 เลข 2 ตัว: 43, 49 และงวด 2 มกราคม 2570')
        self.assertEqual(a, ['4','6'])
        self.assertEqual(b, ['43','49'])
    def test_no_invented_pairs(self):
        self.assertEqual(extract('หวยงวด 2 มกราคม 2570 เลขที่น่าสนใจ'), ([], []))

if __name__ == '__main__': unittest.main()
