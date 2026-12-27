// ชั้นข้อมูล: อ่านจาก Firestore (ปกติ) หรือจากไฟล์ JSON ใน /local/ เมื่อเปิดด้วย ?local (พรีวิวโดยไม่ต้องมี Firebase)
import { firebaseConfig } from "./firebase-config.js";

const V = "11.0.2";
export const LOCAL = new URLSearchParams(location.search).has("local");
const cache = new Map();
let fb = null;

async function init() {
  if (fb) return fb;
  const [app, fs, au] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
  ]);
  const a = app.initializeApp(firebaseConfig);
  fb = { fs, au, db: fs.getFirestore(a), auth: au.getAuth(a) };
  return fb;
}

export async function getDocument(col, id) {
  const key = `${col}/${id}`;
  if (cache.has(key)) return cache.get(key);
  let data = null;
  if (LOCAL) {
    const r = await fetch(`local/docs/${key}.json`);
    data = r.ok ? await r.json() : null;
  } else {
    const { fs, db } = await init();
    const s = await fs.getDoc(fs.doc(db, col, id));
    data = s.exists() ? s.data() : null;
  }
  cache.set(key, data);
  return data;
}

// หน้าประวัติ: 20 งวดต่อหน้า (Firestore: limit + startAfter / local: slice)
export async function listDraws(pageSize = 20, cursor = null) {
  if (LOCAL) {
    const all = await (await fetch("local/docs/draws/_all.json")).json();
    const start = cursor ? all.findIndex((x) => x.id === cursor) + 1 : 0;
    const items = all.slice(start, start + pageSize).map((x) => ({ id: x.id, ...x }));
    return { items, next: start + pageSize < all.length ? items[items.length - 1].id : null };
  }
  const { fs, db } = await init();
  const parts = [fs.orderBy("drawDate", "desc"), fs.limit(pageSize)];
  if (cursor) parts.splice(1, 0, fs.startAfter(await fs.getDoc(fs.doc(db, "draws", cursor))));
  const snap = await fs.getDocs(fs.query(fs.collection(db, "draws"), ...parts));
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return { items, next: items.length === pageSize ? items[items.length - 1].id : null };
}

// ---- Auth / Admin ----
export async function onUser(cb) {
  if (LOCAL) return cb(null, false);
  const { au, auth } = await init();
  au.onAuthStateChanged(auth, async (u) => {
    let admin = false;
    if (u) admin = (await u.getIdTokenResult(true)).claims.admin === true;
    cb(u, admin);
  });
}
export async function signIn() { const { au, auth } = await init(); await au.signInWithPopup(auth, new au.GoogleAuthProvider()); }
export async function signOutUser() { const { au, auth } = await init(); await au.signOut(auth); }

export async function writeDraws(docs) { // docs: [{id, ...data}] (แอดมินเท่านั้น — rules ตรวจอีกชั้น)
  const { fs, db } = await init();
  for (let i = 0; i < docs.length; i += 400) {
    const b = fs.writeBatch(db);
    for (const d of docs.slice(i, i + 400)) {
      const { id, ...rest } = d;
      b.set(fs.doc(db, "draws", id), { ...rest, drawDate: fs.Timestamp.fromDate(new Date(`${id}T00:00:00+07:00`)) });
    }
    await b.commit();
  }
}
