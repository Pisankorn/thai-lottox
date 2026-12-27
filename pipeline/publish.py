"""อัปโหลด out/docs → Firestore (ต้องมี service account; ติดตั้ง `pip install firebase-admin`)
Draws เขียนเฉพาะงวดที่ใหม่กว่าที่เคยเผยแพร่ (ประหยัดโควตา write) ใช้ --full เพื่อเขียนใหม่ทั้งหมด"""
import argparse
import datetime as dt
import json

from common import BKK, OUT_DOCS, RAW_FILE


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", action="store_true")
    a = ap.parse_args()
    import firebase_admin
    from firebase_admin import credentials, firestore
    firebase_admin.initialize_app(credentials.ApplicationDefault())
    db = firestore.client()

    state_ref = db.collection("data_sources").document("draws_archive")
    snap = state_ref.get()
    last_pub = "" if a.full or not snap.exists else snap.to_dict().get("lastDrawDate", "")

    batch, n = db.batch(), 0

    def put(ref, data):
        nonlocal batch, n
        batch.set(ref, data)
        n += 1
        if n % 400 == 0:
            batch.commit()
            batch = db.batch()

    skipped = 0
    for col in sorted(p for p in OUT_DOCS.iterdir() if p.is_dir()):
        for f in sorted(col.glob("*.json")):
            if f.name.startswith("_"):
                continue
            doc_id = f.stem
            if col.name == "draws" and doc_id <= last_pub:
                skipped += 1
                continue
            data = json.loads(f.read_text(encoding="utf-8"))
            if col.name == "draws":
                data["drawDate"] = dt.datetime.fromisoformat(doc_id + "T00:00:00").replace(tzinfo=BKK)
            put(db.collection(col.name).document(doc_id), data)

    rows = json.loads(RAW_FILE.read_text(encoding="utf-8"))
    put(state_ref, {"name": "thai-lotto-archive", "url": "https://github.com/vicha-w/thai-lotto-archive",
                    "licenseNote": "ตรวจเงื่อนไขการใช้ข้อมูลของแหล่งที่มาก่อนเผยแพร่สาธารณะ",
                    "lastSuccessAt": firestore.SERVER_TIMESTAMP, "rowCount": len(rows),
                    "lastDrawDate": rows[-1]["date"], "status": "ok"})
    batch.commit()
    print(f"เขียน {n} เอกสาร (ข้าม draws เดิม {skipped})")


if __name__ == "__main__":
    main()
