"""ตรวจคุณภาพข้อมูลใน data/raw/draws.json
วางไฟล์นี้ในโฟลเดอร์ pipeline/ แล้วรัน:  python pipeline/check_data.py"""
from common import load_draws

draws = load_draws()
print(f"ทั้งหมด {len(draws)} งวด: {draws[0]['date']} -> {draws[-1]['date']}")

print("\n[1] วันที่ที่ไม่ใช่ 1 หรือ 16 (ปกติมีเฉพาะ 30 ธ.ค./17 ม.ค./2 พ.ค. และงวดที่เลื่อน):")
for d in draws:
    if d["dateObj"].day not in (1, 16):
        print(" ", d["date"], d["dateObj"].strftime("%a"))

print("\n[2] ช่องว่างระหว่างงวดที่เกิน 18 วัน (อาจมีงวดหาย):")
for a, b in zip(draws, draws[1:]):
    gap = (b["dateObj"] - a["dateObj"]).days
    if gap > 18:
        print(" ", a["date"], "->", b["date"], f"({gap} วัน)")

print("\n[3] งวดที่ขาดรางวัลหลัก (FIRST/TWO) หรือเลขหน้า/ท้าย 3 ตัว หลัง ก.ย. 2015:")
for d in draws:
    p = d["prizes"]
    miss = [k for k in ("FIRST", "TWO") if not p.get(k)]
    if d["era"] == "post2015-09":
        miss += [k for k in ("THREE_FIRST", "THREE_LAST") if len(p.get(k, [])) != 2]
    if miss:
        print(" ", d["date"], miss)

print(f"\n[4] 20 ปี x 24 งวด = 480 แต่ได้ {len(draws)} (ต่าง {480 - len(draws)}) ดูข้อ [2] ว่าหายตรงไหน")
