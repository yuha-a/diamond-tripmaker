const $ = (id) => document.getElementById(id),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const LOCAL_KEY = "diamond-trip-v1";
const defaults = () => ({
  trips: [],
  selected: 0,
  clock: "local",
  map: "auto",
  lang: "ja",
  showPhotos: true,
});
const sampleData = () => ({
  trips: [
    {
      name: "Budapest 2027（サンプル）",
      zone: "Europe/Budapest",
      start: "2027-05-27",
      end: "2027-05-31",
      budget: 220000,
      spots: [
        {
          name: "空港",
          day: "2027-05-27",
          time: "14:00",
          stay: 30,
          fixed: true,
        },
        {
          name: "ホテル",
          day: "2027-05-27",
          time: "15:30",
          stay: 30,
          fixed: true,
        },
        {
          name: "聖イシュトヴァーン大聖堂",
          day: "2027-05-27",
          time: "17:00",
          stay: 60,
        },
      ],
      expenses: [{ name: "航空券", amount: 120000, category: "航空券" }],
      reservations: [],
      members: [],
    },
  ],
  selected: 0,
  clock: "local",
  map: "auto",
  lang: "ja",
});
let data = defaults(),
  tab = "旅行",
  detail = false,
  mode = "locked",
  cloud = null;
const trip = () => data.trips[data.selected],
  money = (n) => Number(n).toLocaleString("ja-JP") + " 円";
function save() {
  if (mode === "local") {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
      setSyncStatus("ブラウザ内保存済み");
    } catch (e) {
      setSyncStatus(
        "保存失敗：ブラウザの容量不足。JSONでバックアップしてください。",
      );
    }
  } else if (mode === "cloud" && cloud) {
    cloud.schedule(data);
  }
  render();
}
function setSyncStatus(message) {
  $("syncStatus").textContent = message;
}
function closeDialog() {
  photoToken++;
  const d = $("dlg");
  if (d.open) d.close();
  d.innerHTML = "";
}
function setMode(next, state = defaults()) {
  closeDialog();
  mode = next;
  data = state;
  tab = "旅行";
  detail = false;
  $("workspace").hidden = next === "locked";
  $("nav").hidden = next === "locked";
  $("account").hidden = next === "locked";
  $("authPanel").hidden = next !== "locked";
  $("accountName").textContent =
    next === "local" ? "ローカル確認版" : cloud?.email || "Google アカウント";
  render();
}
function localPreview() {
  if (mode !== "locked" || cloud?.signedIn || cloud?.authBusy) return;
  let old;
  try {
    old = JSON.parse(localStorage.getItem(LOCAL_KEY));
  } catch {}
  try {
    setMode(
      "local",
      old && Array.isArray(old.trips) ? normalizeBackup(old) : sampleData(),
    );
  } catch (e) {
    alert(
      "既存のローカルデータを読み込めません。元の保存データは変更していません。",
    );
    return;
  }
  setSyncStatus("ローカル確認版：クラウド同期なし");
}
async function leave() {
  if (mode === "local") {
    setMode("locked");
    setSyncStatus("");
    cloud?.buttons();
    return;
  }
  if (cloud) await cloud.logout();
}
function renderCloudActions() {
  return mode === "cloud"
    ? '<button onclick="cloud.reload()">クラウドから再読み込み</button> <button onclick="cloud.retry()">同期を再試行</button>'
    : "";
}
function importBackup() {
  $("backupFile").click();
}
function readImported(text) {
  const imported = normalizeBackup(JSON.parse(text));
  if (!imported.trips.length) throw Error("旅行データがありません");
  if (data.trips.length + imported.trips.length > 100)
    throw Error("旅行は最大100件です");
  if (
    !confirm(
      imported.trips.length +
        "件の旅行を追加します。既存の旅行は上書きしません。",
    )
  )
    return;
  for (const t of imported.trips) {
    delete t.id;
    data.trips.push(t);
  }
  data.selected = data.trips.length - imported.trips.length;
  tab = "旅行";
  detail = false;
  save();
}
$("backupFile").addEventListener("change", async (e) => {
  let f = e.target.files[0],
    originalMode = mode,
    originalData = data;
  e.target.value = "";
  if (!f) return;
  try {
    if (f.size > 40 * 1024 * 1024) throw Error("ファイルは40MBまでです");
    let text = await f.text();
    if (mode === originalMode && data === originalData && mode !== "locked")
      readImported(text);
  } catch (err) {
    alert("取込失敗：" + err.message);
  }
});
function duplicateTrip() {
  if (data.trips.length >= 100) {
    alert("旅行は最大100件です");
    return;
  }
  let t = JSON.parse(JSON.stringify(trip()));
  delete t.id;
  t.name += " コピー";
  data.trips.push(t);
  save();
}
function deleteTrip() {
  if (!confirm("この旅行を削除しますか？")) return;
  data.trips.splice(data.selected, 1);
  data.selected = Math.max(0, Math.min(data.selected, data.trips.length - 1));
  detail = false;
  save();
}
function modal(title, fields, fn) {
  $("dlg").innerHTML =
    `<form method="dialog"><h2>${title}</h2>${fields}<div class="row"><button value="cancel" formnovalidate>取消</button><button class="primary" value="ok">保存</button></div></form>`;
  let d = $("dlg");
  d.querySelector("form").onsubmit = (e) => {
    if (e.submitter?.value === "cancel") {
      photoToken++;
      return;
    }
    e.preventDefault();
    fn(Object.fromEntries(new FormData(e.target)));
    d.close();
    save();
  };
  d.showModal();
}
const field = (n, l, v = "", type = "text") =>
  `<label>${l}<input required name="${n}" type="${type}" value="${esc(v)}"></label>`;
function newTrip() {
  if (data.trips.length >= 100) {
    alert("旅行は最大100件です");
    return;
  }
  modal(
    "旅行を登録",
    field("name", "旅行名") +
      field("start", "開始日", "2027-05-27", "date") +
      field("end", "終了日", "2027-05-31", "date") +
      field("zone", "タイムゾーン", "Asia/Seoul") +
      field("budget", "予算（円）", 100000, "number"),
    (v) => {
      data.trips.push({
        ...v,
        spots: [],
        expenses: [],
        reservations: [],
        members: [],
      });
      data.selected = data.trips.length - 1;
      detail = true;
    },
  );
}
const emojis = [
  "✈️",
  "🏨",
  "🚃",
  "🚌",
  "🚕",
  "🍽️",
  "☕",
  "🛍️",
  "🏰",
  "📸",
  "🎫",
  "💎",
  "📍",
];
function emoji(s) {
  return (
    s.emoji ??
    (/空港|航空券|飛行機/.test(s.name)
      ? "✈️"
      : /ホテル/.test(s.name)
        ? "🏨"
        : "📍")
  );
}
function emojiField(s) {
  return `<label>絵文字（自由入力・空欄可）<input name="emoji" id="emojiInput" value="${esc(emoji(s))}" maxlength="32"></label><div class="emoji-grid">${emojis.map((e) => `<button type="button" onclick="document.getElementById('emojiInput').value='${e}'">${e}</button>`).join("")}<button type="button" onclick="document.getElementById('emojiInput').value=''">なし</button></div>`;
}
let draftPhoto = "",
  photoToken = 0;
function samplePhoto(kind, n) {
  let palettes = [
    ["#a9c5d8", "#e6d5bd"],
    ["#263c58", "#e6b775"],
    ["#c8c5bc", "#f0e7d9"],
  ];
  let [sky, wall] = palettes[n];
  let art =
    kind === "airport"
      ? '<path d="M20 145H300V190H20Z" fill="#eee"/><path d="M45 120L160 75L275 120V165H45Z" fill="' +
        wall +
        '"/><path d="M55 130H265V150H55Z" fill="#536b7b"/>'
      : kind === "hotel"
        ? '<rect x="45" y="55" width="230" height="145" rx="4" fill="' +
          wall +
          '"/><path d="M65 145H255V185H65Z" fill="#fff"/><rect x="75" y="125" width="75" height="25" rx="8" fill="#fff"/><rect x="170" y="125" width="75" height="25" rx="8" fill="#fff"/>'
        : '<path d="M35 180V100H90V70H135V40H185V70H230V100H285V180Z" fill="' +
          wall +
          '"/><path d="M145 180V115H175V180Z" fill="#777"/>';
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220"><rect width="320" height="220" fill="' +
        sky +
        '"/>' +
        art +
        '<text x="160" y="210" text-anchor="middle" font-size="12" fill="#222">DEMO IMAGE ' +
        (n + 1) +
        "</text></svg>",
    )
  );
}
function kindOf(s) {
  if (s.coverKind) return "spot";
  return /空港|航空|飛行|airport|flight/i.test(s.name) || emoji(s) === "✈️"
    ? "airport"
    : /ホテル|hotel/i.test(s.name) || emoji(s) === "🏨"
      ? "hotel"
      : "spot";
}
function photoFields(s) {
  draftPhoto = s.photo ?? (s.coverKind ? "" : samplePhoto(kindOf(s), 0));
  photoToken++;
  return `<label>代表写真（デモ候補・実際の施設写真ではありません）</label><div id="photoPreview"></div><div class="photo-choice">${[0, 1, 2].map((n) => `<button type="button" data-sample="${n}"><img alt="デモ画像 ${n + 1}" src="${samplePhoto(kindOf(s), n)}">候補 ${n + 1}</button>`).join("")}</div><label>自分の写真<input type="file" accept="image/*" id="pic"></label><label>写真URL（HTTPS）<input id="photoURL" type="url" placeholder="https://..."></label><button type="button" id="useURL">URLを使用</button> <button type="button" id="clearPhoto">写真なし</button><p id="photoStatus" class="muted"></p>`;
}
function bindPhoto(s) {
  let token = photoToken;
  function update() {
    $("photoPreview").innerHTML = draftPhoto
      ? `<img class="photo" alt="代表写真" src="${esc(draftPhoto)}">`
      : "<p>写真なし</p>";
    document
      .querySelectorAll("[data-sample]")
      .forEach((b) =>
        b.classList.toggle(
          "chosen",
          draftPhoto === samplePhoto(kindOf(s), Number(b.dataset.sample)),
        ),
      );
  }
  document.querySelectorAll("[data-sample]").forEach(
    (b) =>
      (b.onclick = () => {
        draftPhoto = samplePhoto(kindOf(s), Number(b.dataset.sample));
        update();
      }),
  );
  $("clearPhoto").onclick = () => {
    draftPhoto = "";
    update();
  };
  $("useURL").onclick = () => {
    let u = $("photoURL").value.trim();
    if (!/^https:\/\//i.test(u)) {
      $("photoStatus").textContent = "HTTPSの画像URLを入力してください";
      return;
    }
    draftPhoto = u;
    update();
  };
  $("pic").onchange = () => {
    let f = $("pic").files[0];
    if (!f) return;
    let img = new Image(),
      url = URL.createObjectURL(f);
    $("photoStatus").textContent = "読み込み中";
    let ok = $("dlg").querySelector("button[value=ok]");
    ok.disabled = true;
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (token !== photoToken || !$("dlg").open || !$("photoStatus")) return;
      let c = document.createElement("canvas"),
        scale = Math.min(1, 900 / Math.max(img.width, img.height));
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      draftPhoto = c.toDataURL("image/jpeg", 0.75);
      $("photoStatus").textContent = "読み込み完了";
      ok.disabled = false;
      update();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      if (token !== photoToken || !$("dlg").open || !$("photoStatus")) return;
      ok.disabled = false;
      $("photoStatus").textContent = "画像を読み込めませんでした";
    };
    img.src = url;
  };
  update();
}
function photoView(s) {
  let src = s.photo ?? samplePhoto(kindOf(s), 0);
  return data.showPhotos !== false && src
    ? `<img class="photo" alt="${esc(s.name)}" src="${esc(src)}" onclick="zoomPhoto(this.src)">`
    : "";
}
function zoomPhoto(src) {
  let d = $("dlg");
  d.innerHTML = `<img style="width:100%;max-height:75vh;object-fit:contain" src="${esc(src)}"><button onclick="document.getElementById('dlg').close()">閉じる</button>`;
  d.showModal();
}
function spot(i = -1) {
  let t = trip(),
    s = t.spots[i] || {};
  modal(
    "スポット",
    field("name", "名称", s.name) +
      emojiField(s) +
      field("day", "訪問日", s.day || t.start, "date") +
      field("time", "開始時刻", s.time || "09:00", "time") +
      field("stay", "滞在分", s.stay || 60, "number") +
      `<label>地図URL（任意）<input name="url" value="${esc(s.url)}"></label>` +
      photoFields(s) +
      `<label><input style="width:auto" type="checkbox" name="fixed" ${s.fixed ? "checked" : ""}>固定予定</label>`,
    (v) => {
      let obj = { ...s, ...v, fixed: !!v.fixed, photo: draftPhoto };
      if (i < 0) t.spots.push(obj);
      else t.spots[i] = obj;
    },
  );
  bindPhoto(s);
}
function move(i, d) {
  let a = trip().spots,
    j = i + d;
  if (j >= 0 && j < a.length) {
    [a[i], a[j]] = [a[j], a[i]];
    save();
  }
}
function time(s) {
  if (data.clock === "local") return s.time;
  try {
    let base = new Date(s.day + "T" + s.time + ":00Z");
    let fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone: trip().zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    let p = fmt.format(base).split(":").map(Number),
      target = s.time.split(":").map(Number);
    let diff = p[0] * 60 + p[1] - target[0] * 60 - target[1];
    if (diff > 720) diff -= 1440;
    if (diff < -720) diff += 1440;
    return new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(+base - diff * 60000));
  } catch {
    return s.time;
  }
}
function route(i) {
  modal(
    "交通手段（仮データ）",
    `<label>出発時刻<input type="time" name="departure" value="12:00"></label><label>候補<select name="mode"><option>電車 · 約25分</option><option>バス · 約35分</option><option>徒歩 · 約50分</option><option>タクシー · 約15分</option></select></label>`,
    (v) => {
      trip().spots[i].route = v.mode;
      trip().spots[i].departure = v.departure;
    },
  );
}
function expense() {
  modal(
    "費用を登録",
    field("name", "名称") +
      field("amount", "金額（円）", 0, "number") +
      '<label>分類<select name="category"><option>航空券</option><option>ホテル</option><option>交通費</option><option>食費</option><option>買い物</option><option>その他</option></select></label>',
    (v) => trip().expenses.push(v),
  );
}
function reservation(i = -1) {
  let t = trip(),
    s = t.reservations[i] || { emoji: "✈️" };
  modal(
    "予約情報",
    field("name", "便名・ホテル名", s.name) +
      emojiField(s) +
      field("day", "日付", s.day || t.start, "date") +
      field("time", "時刻", s.time || "12:00", "time") +
      field("note", "予約番号・メモ", s.note) +
      photoFields(s),
    (v) => {
      let obj = { ...s, ...v, photo: draftPhoto };
      if (i < 0) t.reservations.push(obj);
      else t.reservations[i] = obj;
    },
  );
  bindPhoto(s);
}
function member() {
  modal(
    "共同編集（ローカルデモ）",
    field("name", "名前・メール") +
      '<select name="role"><option>編集者</option><option>閲覧者</option></select>',
    (v) => trip().members.push(v),
  );
}
function cover(i = data.selected) {
  let t = data.trips[i],
    s = { name: t.name, photo: t.coverPhoto, coverKind: true };
  modal("旅行のカバー写真", photoFields(s), () => {
    t.coverPhoto = draftPhoto;
  });
  bindPhoto(s);
}
function hero(t) {
  let src = data.showPhotos !== false ? t.coverPhoto : "";
  return `<div class="hero cover-hero ${src ? "has-cover" : ""}">${src ? `<img alt="" src="${esc(src)}" onerror="this.remove()">` : ""}<small>MY JOURNEY</small><h2>${esc(t.name)}</h2><small>${esc(t.start)} — ${esc(t.end)}</small></div>`;
}
function normalizeBackup(raw, keepIds = false) {
  if (!raw || !Array.isArray(raw.trips) || raw.trips.length > 100)
    throw Error("diamond-trip形式のJSONではありません（旅行は最大100件）");
  const str = (value, max = 1000) =>
    typeof value === "string"
      ? value.slice(0, max)
      : typeof value === "number"
        ? String(value)
        : "";
  const arr = (value, max) => {
    if (!Array.isArray(value) || value.length > max)
      throw Error("データ形式または件数が不正です");
    return value;
  };
  const photo = (value) => {
    if (value === undefined) return undefined;
    if (value === "") return "";
    if (typeof value !== "string" || value.length > 8 * 1024 * 1024)
      throw Error("画像形式または容量が不正です");
    if (
      /^https:\/\//i.test(value) ||
      /^data:image\/(jpeg|png|webp|gif);base64,[a-z0-9+/=]+$/i.test(value) ||
      /^data:image\/svg\+xml,/.test(value)
    )
      return value;
    throw Error("未対応の画像形式です");
  };
  const attach = (target, key, value) => {
    const p = photo(value);
    if (p !== undefined) target[key] = p;
    return target;
  };
  const day = (v, fallback = "2027-05-27") =>
    /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback;
  const clock = (v) => (/^\d{2}:\d{2}$/.test(v) ? v : "09:00");
  const num = (v, d = 0) =>
    Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : d;
  const seen = new Set();
  const trips = raw.trips.map((t) => {
    if (!t || typeof t !== "object" || !str(t.name).trim())
      throw Error("旅行名がありません");
    const start = day(t.start),
      end = day(t.end, start);
    let a = {
      name: str(t.name, 200),
      start,
      end,
      zone: str(t.zone, 100) || "Asia/Tokyo",
      budget: num(t.budget),
      spots: arr(t.spots || [], 500).map((s) =>
        attach(
          {
            name: str(s.name, 200),
            day: day(s.day, start),
            time: clock(s.time),
            stay: num(s.stay, 60),
            fixed: s.fixed === true,
            emoji: typeof s.emoji === "string" ? str(s.emoji, 32) : emoji(s),
            url: str(s.url),
            route: str(s.route),
            departure: str(s.departure),
          },
          "photo",
          s.photo,
        ),
      ),
      reservations: arr(t.reservations || [], 300).map((r) =>
        attach(
          {
            name: str(r.name, 200),
            day: day(r.day, start),
            time: clock(r.time),
            note: str(r.note, 2000),
            emoji: typeof r.emoji === "string" ? str(r.emoji, 32) : emoji(r),
          },
          "photo",
          r.photo,
        ),
      ),
      expenses: arr(t.expenses || [], 1000).map((e) => ({
        name: str(e.name, 200),
        amount: num(e.amount),
        category: str(e.category, 100),
      })),
      members: arr(t.members || [], 100).map((m) => ({
        name: str(m.name, 200),
        role: str(m.role, 50),
      })),
    };
    if (keepIds) {
      if (
        typeof t.id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,80}$/.test(t.id) ||
        seen.has(t.id)
      )
        throw Error("旅行IDが不正です");
      seen.add(t.id);
      a.id = t.id;
    }
    return attach(a, "coverPhoto", t.coverPhoto);
  });
  return {
    trips,
    selected: Math.min(
      Math.max(0, Math.floor(num(raw.selected))),
      Math.max(0, trips.length - 1),
    ),
    clock: raw.clock === "jp" ? "jp" : "local",
    map: ["auto", "google", "naver"].includes(raw.map) ? raw.map : "auto",
    lang: "ja",
    showPhotos: raw.showPhotos !== false,
  };
}

function render() {
  if (mode === "locked") {
    $("app").innerHTML = "";
    $("nav").innerHTML = "";
    return;
  }
  let t = trip(),
    h = "";
  if (!t) {
    detail = false;
    data.selected = 0;
  }
  $("nav").innerHTML = ["旅行", "スポット", "AIプラン", "設定"]
    .map(
      (x) =>
        `<button class="${tab === x ? "active" : ""}" onclick="tab='${x}';render()">${x}</button>`,
    )
    .join("");
  if (!t && tab !== "旅行" && tab !== "設定") {
    h = `<h1>${esc(tab)}</h1><p>先に旅行を登録してください。</p><button onclick="tab='旅行';newTrip()">＋ 新規旅行</button>`;
  } else if (tab === "旅行" && !detail) {
    h =
      `<div class="row"><h1>My Trips</h1><button class="primary" onclick="newTrip()">＋ 新規</button></div>` +
      data.trips
        .map(
          (x, i) =>
            `<section onclick="data.selected=${i};detail=true;save()">${hero(x)}<button class="cover-edit" onclick="event.stopPropagation();cover(${i})">カバー写真を変更</button><p>${x.spots.length} スポット　›</p></section>`,
        )
        .join("");
  } else if (tab === "旅行") {
    h = `<button onclick="detail=false;render()">‹ 旅行一覧</button>${hero(t)}<button class="cover-edit" onclick="cover()">カバー写真を変更</button><div class="row"><button onclick="data.clock=data.clock==='local'?'jp':'local';save()">${data.clock === "local" ? "現地時間" : "日本時間"} ⇄</button><button onclick="spot()">＋ スポット</button><button onclick="window.print()">PDF / 印刷</button></div>`;
    let last = "";
    t.spots.forEach((s, i) => {
      if (s.day !== last) {
        h += `<div class="day">${esc(s.day)}</div>`;
        last = s.day;
      }
      if (i && t.spots[i - 1].day === s.day)
        h += `<div class="leg"><small>移動候補（仮）</small><p>${esc(s.route || "電車 · 約25分")} ${esc(s.departure || "")}</p><button onclick="route(${i})">時刻・交通手段変更</button></div>`;
      h += `<section><small>${esc(time(s))} · ${esc(s.stay)}分 ${s.fixed ? "· 固定" : ""}</small><h2>${esc(emoji(s))} ${esc(s.name)}</h2>${photoView(s)}<div class="row"><button onclick="spot(${i})">編集</button><button onclick="move(${i},-1)">↑</button><button onclick="move(${i},1)">↓</button><button onclick="if(confirm('削除しますか？')){trip().spots.splice(${i},1);save()}">削除</button><a target="_blank" rel="noopener" href="${data.map === "naver" || (data.map === "auto" && t.zone === "Asia/Seoul") ? "https://map.naver.com/p/search/" : "https://www.google.com/maps/search/?api=1&query="}${encodeURIComponent(s.name)}">地図</a></div></section>`;
    });
    h += `<h2>予約</h2><button onclick="reservation()">＋ 航空券・ホテル</button>${t.reservations.map((r, i) => `<section>${esc(emoji(r))} ${esc(r.name)}<p>${esc(r.day)} ${esc(r.time)}</p><small>${esc(r.note)}</small>${photoView(r)}<button onclick="reservation(${i})">編集</button></section>`).join("")}<h2>費用管理</h2><section><small>合計 / 予算</small><h2>${money(t.expenses.reduce((a, b) => a + Number(b.amount), 0))} / ${money(t.budget)}</h2><button onclick="expense()">＋ 費用</button>${t.expenses.map((e, i) => `<p class="row">${esc(e.name)} · ${esc(e.category)} <b>${money(e.amount)}</b><button onclick="trip().expenses.splice(${i},1);save()">×</button></p>`).join("")}</section><h2>共同編集</h2><section><small>招待送信なし・端末内の確認のみ</small><p>${t.members.map((m) => esc(m.name) + "（" + esc(m.role) + "）").join("<br>")}</p><button onclick="member()">＋ メンバー</button></section><div class="row"><button onclick="duplicateTrip()">旅程を複製</button><button onclick="deleteTrip()">旅行を削除</button></div>`;
  } else if (tab === "スポット") {
    h =
      `<h1>スポット</h1><button onclick="spot()">＋ 登録</button>` +
      t.spots
        .map(
          (s, i) =>
            `<section><b>${esc(emoji(s))} ${esc(s.name)}</b><p>${esc(s.day)} ${esc(s.time)}</p>${photoView(s)}<button onclick="spot(${i})">編集</button></section>`,
        )
        .join("");
  } else if (tab === "AIプラン") {
    h = `<h1>AI Planner</h1><section><p>対象：${esc(t.name)}</p><label>優先条件<select id="priority"><option>移動時間を短く</option><option>交通費を安く</option><option>余裕のある旅程</option><option>多くのスポットを訪問</option><option>徒歩を少なく</option><option>乗換を少なく</option></select></label><p class="muted">デモ：実際の位置・交通データは取得しません。固定予定と訪問順を維持します。</p><button class="primary" onclick="preview()">プランを提案</button><div id="proposal"></div></section>`;
  } else {
    h = `<h1>設定</h1><section><label>地図サービス<select onchange="data.map=this.value;save()">${["auto", "google", "naver"].map((x) => `<option ${data.map === x ? "selected" : ""}>${x}</option>`).join("")}</select></label><p>時差：${esc(t?.zone || "旅行ごとに設定")}</p><p>言語：日本語（他言語は今後対応）</p><p>保存：${mode === "cloud" ? "Firebase（アカウント別）" : "このブラウザ内のみ"}</p><label><input style="width:auto" type="checkbox" ${data.showPhotos !== false ? "checked" : ""} onchange="data.showPhotos=this.checked;save()">写真を表示</label><div class="row"><button onclick="exportData()">JSONバックアップ</button><button onclick="importBackup()">JSON取込</button></div>${renderCloudActions()}</section>`;
  }
  $("app").innerHTML = h;
}
function preview() {
  let t = trip();
  $("proposal").innerHTML =
    "<h2>提案（サンプル）</h2><p>" +
    esc($("priority").value) +
    "</p>" +
    t.spots
      .map(
        (s) =>
          `<p>${esc(s.time)} ${esc(emoji(s))} ${esc(s.name)} · ${s.fixed ? "固定" : "推奨60分"}</p>`,
      )
      .join("") +
    "<button onclick=\"trip().spots.forEach(s=>{if(!s.fixed)s.stay=60});tab='旅行';detail=true;save()\">滞在時間を適用</button>";
}
function exportData() {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = "diamond-trip.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
render();
