// Firebase Hosting + Google Authentication + Firestore + private Storage.
// The original app is a classic script; its shared globals are only in this page.
const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
const MAX_TRIP_BYTES = 800_000,
  MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const status = (msg) => {
  $("authStatus").textContent = msg;
};
const clone = (obj) => JSON.parse(JSON.stringify(obj));
const str = (obj) => JSON.stringify(obj);
const bytes = (obj) => new TextEncoder().encode(str(obj)).length;
const photoFieldsOf = (t) => [
  [t, "coverPhoto"],
  ...t.spots.map((s) => [s, "photo"]),
  ...t.reservations.map((r) => [r, "photo"]),
];
const toDataURL = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
function errorText(err) {
  const code = err?.code || "";
  if (code === "trip/conflict")
    return "別の端末で変更されています。JSONバックアップしてからクラウドを再読み込みしてください。";
  if (/permission-denied|unauthorized/.test(code))
    return "アクセス権限エラー。Firestore・Storageのルールを確認してください。";
  if (/popup-closed-by-user|cancelled-popup-request/.test(code))
    return "ログインを中断しました。";
  if (/popup-blocked/.test(code))
    return "ポップアップがブロックされました。「ログイン画面へ移動」をお試しください。";
  if (/unauthorized-domain/.test(code))
    return "このドメインをFirebase Authenticationの承認済みドメインに追加してください。";
  if (/configuration-not-found|operation-not-allowed/.test(code))
    return "Firebase AuthenticationでGoogleログインを有効にしてください。";
  if (/storage\//.test(code))
    return "画像ストレージに接続できません。Blaze・バケット・Storageルール・CORSを確認してください。";
  return err?.message || "通信に失敗しました。再試行してください。";
}
async function boot() {
  try {
    let config = window.DIAMOND_FIREBASE_CONFIG;
    if (!config) {
      const res = await fetch("/__/firebase/init.json", { cache: "no-store" });
      if (!res.ok)
        throw Error(
          "Hosting設定未取得。Firebase Hostingへデプロイするかfirebase-config.jsを設定してください。",
        );
      config = await res.json();
    }
    if (!config?.apiKey || !config?.projectId || !config?.authDomain)
      throw Error("FirebaseのWebアプリ設定が不足しています。");
    // Use same-origin authentication helper on the default Hosting domains (Safari/redirect).
    if (
      location.hostname === config.projectId + ".web.app" ||
      location.hostname === config.projectId + ".firebaseapp.com"
    )
      config.authDomain = location.hostname;
    const [A, U, D, S] = await Promise.all([
      import(SDK + "firebase-app.js"),
      import(SDK + "firebase-auth.js"),
      import(SDK + "firebase-firestore.js"),
      import(SDK + "firebase-storage.js"),
    ]);
    const app = A.initializeApp(config),
      auth = U.getAuth(app),
      db = D.getFirestore(app);
    const storage = config.storageBucket ? S.getStorage(app) : null;
    const provider = new U.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    cloud = new CloudSync(U, D, S, auth, db, storage, provider);
    $("googleLogin").onclick = () => cloud.login(false);
    $("redirectLogin").onclick = () => cloud.login(true);
    // Await the first authentication callback before allowing login or preview.
    cloud.authBusy = true;
    U.onAuthStateChanged(
      auth,
      (user) => cloud.changeUser(user),
      (err) => {
        cloud.authBusy = false;
        status(errorText(err));
        cloud.buttons();
      },
    );
    U.getRedirectResult(auth).catch((err) => status(errorText(err)));
  } catch (err) {
    console.error("Firebase initialization:", err);
    status(
      "Firebase未接続：" + errorText(err) + " ローカル確認版は利用できます。",
    );
  }
}

class CloudSync {
  constructor(U, D, S, auth, db, storage, provider) {
    Object.assign(this, { U, D, S, auth, db, storage, provider });
    this.user = null;
    this.authBusy = false;
    this.epoch = 0;
    this.revision = 0;
    this.committed = new Map();
    this.assets = new Set();
    this.photoCache = new Map();
    this.pending = null;
    this.running = null;
    this.dirty = false;
    this.failed = false;
    this.lastFingerprint = "";
    this.reloadRequired = false;
  }
  get signedIn() {
    return !!this.user;
  }
  get email() {
    return this.user?.email || this.user?.displayName || "";
  }
  buttons() {
    const disabled = this.authBusy || !!this.user || mode === "local";
    $("googleLogin").disabled = disabled;
    $("redirectLogin").disabled = disabled;
  }
  async login(redirect) {
    if (this.authBusy || mode !== "locked" || this.user) return;
    this.authBusy = true;
    this.buttons();
    status("Google認証中…");
    try {
      if (redirect) await this.U.signInWithRedirect(this.auth, this.provider);
      else await this.U.signInWithPopup(this.auth, this.provider);
    } catch (e) {
      status(errorText(e));
    } finally {
      this.authBusy = false;
      this.buttons();
    }
  }
  current(uid, epoch) {
    return this.user?.uid === uid && this.epoch === epoch;
  }
  assertCurrent(uid, epoch) {
    if (!this.current(uid, epoch))
      throw Error("ログインセッションが変更されました");
  }
  manifest(uid) {
    return this.D.doc(this.db, "users", uid, "private", "state");
  }
  tripRef(uid, id) {
    return this.D.doc(this.db, "users", uid, "trips", id);
  }
  assetRef(uid, hash) {
    if (!this.storage)
      throw Error(
        "Cloud Storageが未設定です。設定ファイルのstorageBucketを確認してください。",
      );
    return this.S.ref(this.storage, "users/" + uid + "/photos/" + hash);
  }
  async changeUser(user) {
    const epoch = ++this.epoch;
    this.user = user;
    this.pending = null;
    this.running = null;
    this.dirty = false;
    this.failed = false;
    this.reloadRequired = false;
    this.assets.clear();
    this.photoCache.clear();
    this.committed.clear();
    this.revision = 0;
    this.lastFingerprint = "";
    if (mode !== "local" || user) {
      setMode("locked");
      setSyncStatus("");
    }
    this.authBusy = !!user;
    this.buttons();
    if (!user) {
      status("Googleアカウントでログインできます。");
      return;
    }
    status("旅行データを読み込み中…");
    try {
      const state = await this.load(user.uid, epoch);
      this.assertCurrent(user.uid, epoch);
      setMode("cloud", state);
      this.lastFingerprint = this.fingerprint(state);
      setSyncStatus("クラウド同期済み");
    } catch (e) {
      if (!this.current(user.uid, epoch)) return;
      status("読込失敗：" + errorText(e));
      this.recoveryControls();
    } finally {
      if (this.current(user.uid, epoch)) {
        this.authBusy = false;
        this.buttons();
      }
    }
  }
  recoveryControls() {
    const p = $("authStatus");
    const retry = document.createElement("button");
    retry.textContent = "再読み込み";
    retry.onclick = () => this.changeUser(this.user);
    const out = document.createElement("button");
    out.textContent = "ログアウト";
    out.onclick = () => this.logout();
    p.append(document.createElement("br"), retry, out);
  }
  async decodePhoto(value, uid, epoch) {
    if (typeof value !== "string" || !value.startsWith("storage:"))
      return value;
    const hash = value.slice(8);
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error("画像の参照形式が不正です");
    if (this.photoCache.has(hash)) return this.photoCache.get(hash);
    const pending = (async () => {
      const blob = await this.S.getBlob(
        this.assetRef(uid, hash),
        MAX_PHOTO_BYTES,
      );
      this.assertCurrent(uid, epoch);
      const url = await toDataURL(blob);
      this.assertCurrent(uid, epoch);
      this.assets.add(hash);
      return url;
    })();
    this.photoCache.set(hash, pending);
    try {
      return await pending;
    } catch (e) {
      if (this.current(uid, epoch)) this.photoCache.delete(hash);
      throw e;
    }
  }
  async load(uid, epoch) {
    const manifest = await this.D.getDocFromServer(this.manifest(uid));
    this.assertCurrent(uid, epoch);
    if (!manifest.exists()) {
      this.revision = 0;
      this.committed = new Map();
      return defaults();
    }
    const m = manifest.data();
    if (
      !Number.isInteger(m.revision) ||
      !Array.isArray(m.tripIds) ||
      m.tripIds.length > 100 ||
      new Set(m.tripIds).size !== m.tripIds.length ||
      m.tripIds.some(
        (id) => typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(id),
      )
    )
      throw Error("保存データ形式が不正です");
    const trips = await Promise.all(
      m.tripIds.map(async (id) => {
        const doc = await this.D.getDocFromServer(this.tripRef(uid, id));
        if (!doc.exists()) throw Error("旅行データがありません");
        const t = doc.data().trip;
        if (
          !t ||
          t.id !== id ||
          !Array.isArray(t.spots) ||
          !Array.isArray(t.reservations)
        )
          throw Error("旅行データ形式が不正です");
        return t;
      }),
    );
    const check = await this.D.getDocFromServer(this.manifest(uid));
    if (!check.exists() || check.data().revision !== m.revision)
      throw Error("別の端末で更新されました。再読み込みしてください。");
    this.assertCurrent(uid, epoch);
    const committed = new Map(trips.map((t) => [t.id, str(t)]));
    const view = clone(trips);
    for (const t of view)
      await Promise.all(
        photoFieldsOf(t).map(async ([o, key]) => {
          if (o[key] !== undefined)
            o[key] = await this.decodePhoto(o[key], uid, epoch);
        }),
      );
    this.assertCurrent(uid, epoch);
    const normalized = normalizeBackup({ ...m.preferences, trips: view }, true);
    this.revision = m.revision;
    this.committed = committed;
    return normalized;
  }
  assignIds(state) {
    for (const t of state.trips) {
      if (!t.id) t.id = crypto.randomUUID();
    }
  }
  fingerprint(state) {
    // The currently opened trip is a session navigation choice, not cloud data.
    const { selected, ...rest } = state;
    return str(rest);
  }
  schedule(state) {
    if (!this.user || mode !== "cloud") return;
    try {
      if (this.reloadRequired) {
        this.dirty = true;
        setSyncStatus(
          "別端末と競合：設定からJSONバックアップ・再読み込みしてください",
        );
        return;
      }
      this.assignIds(state);
      const snapshot = normalizeBackup(clone(state), true);
      const fp = this.fingerprint(snapshot);
      if (fp === this.lastFingerprint && !this.dirty) return;
      this.pending = { snapshot, fp };
      this.dirty = true;
      this.failed = false;
      setSyncStatus("クラウド同期中…");
      this.drain();
    } catch (e) {
      this.failed = true;
      this.dirty = true;
      setSyncStatus("未保存：" + errorText(e));
    }
  }
  async encodePhoto(value, uid, epoch) {
    if (
      typeof value !== "string" ||
      !/^data:image\/(jpeg|png|webp|gif);base64,/i.test(value)
    )
      return value;
    const [, type, b64] =
      value.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.*)$/i) || [];
    if (!b64) throw Error("画像形式エラー");
    const binary = atob(b64),
      arr = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    if (arr.byteLength > MAX_PHOTO_BYTES)
      throw Error("写真は5MB以下にしてください");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", arr));
    const hash = Array.from(digest, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    this.assertCurrent(uid, epoch);
    if (!this.assets.has(hash)) {
      await this.S.uploadBytes(this.assetRef(uid, hash), arr, {
        contentType: type.toLowerCase(),
        cacheControl: "private,no-store",
      });
      this.assertCurrent(uid, epoch);
      this.assets.add(hash);
    }
    return "storage:" + hash;
  }
  async commit(snapshot, uid, epoch) {
    const clean = clone(snapshot);
    for (const t of clean.trips) {
      for (const [o, key] of photoFieldsOf(t)) {
        if (o[key] !== undefined)
          o[key] = await this.encodePhoto(o[key], uid, epoch);
      }
      if (bytes(t) > MAX_TRIP_BYTES)
        throw Error(
          "1旅行の保存データが大きすぎます。スポットやメモの件数を減らしてください。",
        );
    }
    this.assertCurrent(uid, epoch);
    const next = new Map(clean.trips.map((t) => [t.id, str(t)])),
      removed = [...this.committed.keys()].filter((id) => !next.has(id));
    const changed = clean.trips.filter(
      (t) => this.committed.get(t.id) !== next.get(t.id),
    );
    const { trips, selected, ...preferences } = clean;
    const expected = this.revision;
    await this.D.runTransaction(this.db, async (tx) => {
      this.assertCurrent(uid, epoch);
      const manifestRef = this.manifest(uid),
        prev = await tx.get(manifestRef);
      const rev = prev.exists() ? prev.data().revision : 0;
      if (rev !== expected) {
        const err = Error("別端末と競合");
        err.code = "trip/conflict";
        throw err;
      }
      this.assertCurrent(uid, epoch);
      for (const t of changed)
        tx.set(this.tripRef(uid, t.id), {
          trip: t,
          updatedAt: this.D.serverTimestamp(),
        });
      for (const id of removed) tx.delete(this.tripRef(uid, id));
      tx.set(manifestRef, {
        schemaVersion: 1,
        revision: expected + 1,
        tripIds: clean.trips.map((t) => t.id),
        preferences,
        updatedAt: this.D.serverTimestamp(),
      });
    });
    this.assertCurrent(uid, epoch);
    this.revision = expected + 1;
    this.committed = next;
  }
  drain() {
    if (this.running || !this.pending || !this.user || this.reloadRequired)
      return this.running;
    const uid = this.user.uid,
      epoch = this.epoch;
    const work = (async () => {
      while (this.pending && this.current(uid, epoch)) {
        const job = this.pending;
        this.pending = null;
        try {
          await this.commit(job.snapshot, uid, epoch);
          this.lastFingerprint = job.fp;
        } catch (e) {
          if (!this.current(uid, epoch)) return;
          if (!this.pending) this.pending = job;
          this.failed = true;
          this.reloadRequired = e?.code === "trip/conflict";
          setSyncStatus("未保存：" + errorText(e));
          return;
        }
      }
      if (this.current(uid, epoch)) {
        this.dirty = false;
        this.failed = false;
        setSyncStatus("クラウド同期済み");
      }
    })();
    this.running = work;
    work.finally(() => {
      if (this.current(uid, epoch) && this.running === work) {
        this.running = null;
        if (this.pending && !this.failed && !this.reloadRequired) this.drain();
      }
    });
    return work;
  }
  retry() {
    if (mode !== "cloud") return;
    if (this.reloadRequired) {
      alert(
        "別端末と競合しています。先にJSONバックアップし、再読み込みしてください。",
      );
      return;
    }
    this.schedule(data);
  }
  async reload() {
    if (mode !== "cloud") return;
    if (
      this.dirty &&
      !confirm(
        "未保存の変更が失われます。先にJSONバックアップすることをおすすめします。再読み込みしますか？",
      )
    )
      return;
    if (this.running) await this.running;
    if (this.user) await this.changeUser(this.user);
  }
  async logout() {
    if (this.running) await this.running;
    if (
      this.dirty &&
      !confirm(
        "まだ保存されていない変更があります。破棄してログアウトしますか？",
      )
    )
      return;
    try {
      await this.U.signOut(this.auth);
    } catch (e) {
      alert(errorText(e));
    }
  }
}
window.addEventListener("beforeunload", (e) => {
  if (cloud?.dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
boot();
