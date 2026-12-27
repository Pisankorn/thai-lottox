# Lotto MVP — วิเคราะห์สถิติสลากกินแบ่งรัฐบาล (Firebase Spark)

> สลากเป็นการสุ่ม ระบบนี้ให้สถิติเชิงพรรณนา + ผล backtest เทียบสุ่ม ไม่ได้ทำให้เลขงวดหน้ามีโอกาสถูกมากขึ้นอย่างพิสูจน์ได้

## โครงสร้าง
```
web/public/        เว็บ static (ไม่มี build step: HTML + ES modules + Firebase SDK จาก CDN)
pipeline/          Python (stdlib ล้วน; publish.py ใช้ firebase-admin)
  ingest.py        ดึงผลย้อนหลัง → data/raw/draws.json  (ตรวจวันที่ซ้ำ/ความยาวเลข/ศูนย์นำหน้า)
  analyze.py       ความถี่ตามวัน/ชนิดเลข + ค่าคาดหวัง + χ² + ธงตัวอย่างน้อย
  backtest.py      walk-forward เทียบสุ่ม (binomial + Bonferroni) + หน้าคาดการณ์เชิงทดลอง
  publish.py       อัปโหลด out/docs → Firestore
  definitions.json นิยามเลขเด่น/ดับ/วิ่ง และพารามิเตอร์ backtest
```

## Deploy ทีละขั้น
1. Firebase Console → สร้างโปรเจ็กต์ (หรือใช้ Coti-Games เดิม) แผน **Spark**
2. Build → Firestore Database → Create (Standard, Production mode, เลือก Bangkok/Singapore) — ฟรี 1 database/โปรเจ็กต์
3. Build → Authentication → Google → Enable
4. Project settings → Your apps → Web (`</>`) → คัดลอก config ไปใส่ `web/public/js/firebase-config.js`
5. Hosting → Add another site → ตั้ง site id (เช่น `coti-lotto`)
6. แก้ `.firebaserc` (YOUR_PROJECT_ID, YOUR_LOTTO_SITE_ID) หรือรัน:
   ```bash
   npm i -g firebase-tools && firebase login
   firebase target:apply hosting lotto <SITE_ID> --project <PROJECT_ID>
   ```
7. Deploy rules + เว็บ:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,hosting:lotto
   ```
8. Service account: Project settings → Service accounts → Generate new private key → เก็บเป็น `sa.json` (ห้าม commit)
9. รัน pipeline ครั้งแรก (seed):
   ```bash
   pip install firebase-admin
   export GOOGLE_APPLICATION_CREDENTIALS=./sa.json     # PowerShell: $env:GOOGLE_APPLICATION_CREDENTIALS=".\sa.json"
   python pipeline/run_all.py --push
   ```
   อ่านรายการ "ควรตรวจ" ที่ ingest พิมพ์ออกมา และสุ่มเทียบผลกับ GLO
10. ตั้งสิทธิ์แอดมิน: เปิดเว็บ → #/admin → ล็อกอิน Google หนึ่งครั้ง → คัดลอก UID จาก Authentication → Users แล้วรัน
    ```python
    import firebase_admin; from firebase_admin import auth, credentials
    firebase_admin.initialize_app(credentials.ApplicationDefault())
    auth.set_custom_user_claims("<UID>", {"admin": True})
    ```
    (ออกจากระบบแล้วเข้าใหม่)
11. ตั้งอัตโนมัติ: push โค้ดขึ้น GitHub → Settings → Secrets → `FIREBASE_SA` = เนื้อหา sa.json ทั้งไฟล์ → workflow `ingest-and-publish` (รันเองได้ที่ Actions → Run workflow)

## พรีวิวโดยไม่ต้องมี Firebase
```bash
python pipeline/run_all.py --offline      # หลังมี data/raw/draws.json แล้ว
mkdir -p web/public/local && cp -r out/docs web/public/local/docs
cd web/public && python -m http.server 8080   # เปิด http://localhost:8080/?local#/
```

## ทดสอบ pipeline
`python pipeline/tests/test_pipeline.py` (ใช้ข้อมูลสุ่มสังเคราะห์ ไม่ใช่ผลจริง)

## โควตาฟรีที่ออกแบบไว้ (Spark)
Firestore 50K reads/วัน, 20K writes/วัน, 1 GiB — แต่ละหน้าอ่าน 1–8 เอกสาร (เก็บผลคำนวณล่วงหน้า) และ `publish.py` เขียน draws เฉพาะงวดใหม่
