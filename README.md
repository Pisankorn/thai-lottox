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

## Feature: เลขเด่นหลายสำนัก
- เปิดหน้า `#/sources` (เมนู “เลขหลายสำนัก”) แสดงเลขเด่น 1 หลัก และเลข 2 ตัวตรงที่ถูกกล่าวถึง พร้อมลิงก์บทความและวันเผยแพร่
- ข้อมูลที่ตรวจสอบและบันทึกไว้ใน `web/public/data/lotto-sources.json` เป็น **snapshot ที่คัดกรอง ณ 30 ธ.ค. 2569** สำหรับงวด 2 ม.ค. 2570 ไม่ใช่ feed แบบ real-time
- เมื่อเปลี่ยนงวด ให้อัปเดต `drawDate`, `updatedAt` และ `entries` ของไฟล์ JSON โดยตรวจสอบบทความจริงก่อน deploy ใหม่ (ระบุ `date` ของแต่ละรายการให้ตรงงวด)
- `digits` = เลขเด่น 1 หลักที่สำนักระบุจริง, `pairs` = เลข 2 ตัวตรงที่สำนักระบุจริง; ไม่รวมเลขกลับ/เลขที่ผู้เขียนข่าวจับคู่เพิ่ม
- ถ้าสองข่าวอ้างแผ่นเดียวกัน ให้กำหนด `group` ค่าเดียวกัน เพื่อไม่นับเป็นเสียงสนับสนุนอิสระสองแห่ง
- ลิงก์ภายนอกใช้เพื่อให้ผู้ใช้ตรวจสอบข้อมูลเอง; ไม่ได้อ้างว่าเว็บสำนักต่าง ๆ เปิด API หรืออนุญาต scraping
- หน้าเว็บไม่รับข้อมูลจากผู้ใช้และไม่ต้องใช้ Cloud Functions จึงใช้กับ Firebase Hosting แผน Spark ได้

## Auto Collection (GitHub Actions + Firebase Spark)
- Workflow: `.github/workflows/collect-sources.yml`, daily at ~08:15 Thailand (GitHub may delay).
- Collector: `pipeline/collect_sources.py` reads Google News RSS search results scoped to selected publisher domains in `pipeline/source-feeds.json`. **RSS search results are not guaranteed to be complete, and many excerpts contain no extractable numbers.** The collector deliberately omits uncertain numbers rather than guessing. It does not scrape full articles, and may show no new entries until suitable RSS descriptions are available.
- The script only retains explicitly labelled single digits and two-digit numbers; source link and extraction note appear in the app. News links may be Google News redirect URLs. Verify before relying on them.
- To activate: upload this project to a GitHub repository with Actions enabled. Configure `Settings > Secrets and variables > Actions > New repository secret` named `FIREBASE_SA` containing a Firebase service account JSON with Hosting deploy permissions. Ensure Actions workflow has `Read and write permissions` for repository contents. Configure correct project ID in `.firebaserc` and the deploy command, and hosting target if multiple sites are used.
- Run manually: `python pipeline/collect_sources.py --date 2026-12-30`; test: `python -m unittest discover -s pipeline/tests -p 'test_collect_sources.py'`. Then GitHub `Actions > collect-lottery-sources > Run workflow`.
- Only changed JSON triggers a commit and Hosting deployment. The prior draw is removed from the live JSON when the next draw starts. For historical archives, a separate storage design is required.
- Draw dates are nominal 1st and 16th, with an explicit 2027-01-02 exception. **Add future official date exceptions to `next_draw()`** before relying on the date displayed for holiday-shifted draws.
- This does not use Firestore or Cloud Functions for collecting sources. Firebase Hosting traffic/storage quotas still apply. No deployment or real network RSS validation was performed in this delivered package.
