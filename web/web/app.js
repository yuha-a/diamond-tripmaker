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
const LOCAL_KEY = "diamond-trip-local-v2",
  LEGACY_KEY = "diamond-trip-v1";
const defaults = () => ({
  schema: 2,
  trips: [],
  selected: 0,
  clock: "local",
  map: "auto",
  showPhotos: true,
});
let data = defaults(),
  tab = "旅行",
  detail = false,
  proposal = null,
  bootFailed = false;
const trip = () => data.trips[data.selected];
const uid = () =>
  globalThis.crypto?.randomUUID?.() ||
  "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
const money = (n) => Number(n || 0).toLocaleString("ja-JP") + " 円";
const safeStr = (v, max = 1000) =>
  typeof v === "string"
    ? v.slice(0, max)
    : typeof v === "number"
      ? String(v)
      : "";
const number = (v, d = 0) =>
  v !== "" && Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : d;
const limited = (v, max) => {
  if (!Array.isArray(v) || v.length > max)
    throw Error("データ形式または件数が不正です");
  return v;
};
const image = (v) => {
  if (v === undefined) return undefined;
  if (v === "") return "";
  if (
    typeof v === "string" &&
    v.length <= 8 * 1024 * 1024 &&
    (/^https:\/\//i.test(v) ||
      /^data:image\/(jpeg|png|webp|gif);base64,[a-z0-9+/=]+$/i.test(v) ||
      /^data:image\/svg\+xml,/.test(v))
  )
    return v;
  throw Error(
    "未対応の画像形式があります。クラウド画像はログインした旧版からJSONで取り出してください",
  );
};
const day = (v) => (Planner.dayOK(v) ? v : "");
const timeVal = (v) => (Planner.min(v) !== null ? v : "");
const cleanMode = (v) =>
  ["transit", "walking", "driving", "other", ""].includes(v) ? v : "";
const textLimit = (n, max = 500) => safeStr(n, max);
function normalizeBackup(raw) {
  if (!raw || !Array.isArray(raw.trips) || raw.trips.length > 100)
    throw Error("diamond-trip形式のJSONではありません（最大100旅行）");
  let trips = raw.trips.map((t) => {
    if (!t || !safeStr(t.name).trim()) throw Error("旅行名がありません");
    let start = day(t.start),
      end = day(t.end) || start;
    Planner.days(start, end);
    const ids = new Set();
    let spots = limited(t.spots || [], 500).map((s) => {
      let id =
        typeof s.id === "string" &&
        /^[a-zA-Z0-9_-]{1,80}$/.test(s.id) &&
        !s.id.includes("__") &&
        !ids.has(s.id)
          ? s.id
          : uid();
      ids.add(id);
      let result = {
        id,
        name: safeStr(s.name, 200),
        emoji: typeof s.emoji === "string" ? safeStr(s.emoji, 32) : emoji(s),
        wantDay: day(s.wantDay ?? s.day),
        wantTime: timeVal(s.wantTime ?? s.time),
        fixed: s.fixed === true,
        stay: Math.round(Math.min(720, Math.max(5, number(s.stay, 60)))),
        area: safeStr(s.area, 250),
        url: safeStr(s.url, 3000),
        lat: "",
        lng: "",
      };
      let c = Planner.coords(s);
      if (c) {
        result.lat = c.lat;
        result.lng = c.lng;
      }
      if (s.photo !== undefined) result.photo = image(s.photo);
      return result;
    });
    let legs = {};
    for (const [key, r] of Object.entries(t.legs || {})) {
      if (
        !r ||
        typeof r !== "object" ||
        (() => {
          const [a, b, ...rest] = key.split("__");
          return rest.length > 0 || a === b || !ids.has(a) || !ids.has(b);
        })()
      )
        continue;
      legs[key] = {
        mode: cleanMode(r.mode),
        minutes:
          r.minutes === "" || r.minutes === undefined
            ? ""
            : Math.min(1439, number(r.minutes)),
        depart: timeVal(r.depart),
        arrive: timeVal(r.arrive),
        line: safeStr(r.line, 500),
        fromStop: safeStr(r.fromStop, 500),
        toStop: safeStr(r.toStop, 500),
        transfer: safeStr(r.transfer, 1000),
        fare: safeStr(r.fare, 100),
        note: safeStr(r.note, 2000),
      };
    }
    let plan = null;
    if (t.plan && Array.isArray(t.plan.assigned)) {
      let seen = new Set();
      let assigned = t.plan.assigned
        .filter(
          (r) =>
            r &&
            ids.has(r.id) &&
            !seen.has(r.id) &&
            seen.add(r.id) &&
            day(r.day) &&
            timeVal(r.time),
        )
        .map((r) => ({
          id: r.id,
          day: r.day,
          time: r.time,
          fixed: r.fixed === true,
        }));
      plan = {
        assigned,
        pending: [],
        warnings: Array.isArray(t.plan.warnings)
          ? t.plan.warnings.map((w) => safeStr(w, 500)).slice(0, 500)
          : [],
        options: {
          start: timeVal(t.plan.options?.start) || "09:00",
          end: timeVal(t.plan.options?.end) || "21:00",
          buffer: Math.min(
            240,
            Math.max(0, number(t.plan.options?.buffer, 30)),
          ),
          order:
            t.plan.options?.order === "registration" ? "registration" : "near",
          pace: t.plan.options?.pace === "relaxed" ? "relaxed" : "normal",
        },
      };
    } else if (raw.schema !== 2) {
      const assigned = spots
        .filter((s) => s.wantDay && s.wantTime)
        .map((s) => ({
          id: s.id,
          day: s.wantDay,
          time: s.wantTime,
          fixed: s.fixed,
        }))
        .sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time));
      if (assigned.length)
        plan = {
          assigned,
          warnings: [
            "以前の旅程を移行しました。移動枠を確認して再計算できます。",
          ],
          options: {
            start: "09:00",
            end: "21:00",
            buffer: 30,
            order: "near",
            pace: "normal",
          },
        };
    }
    return {
      name: safeStr(t.name, 200),
      destination: safeStr(t.destination, 200),
      start,
      end,
      zone: safeStr(t.zone, 100) || "Asia/Tokyo",
      budget: number(t.budget),
      spots,
      legs,
      plan,
      stale: t.stale === true,
      expenses: limited(t.expenses || [], 1000).map((e) => ({
        name: safeStr(e.name, 200),
        amount: number(e.amount),
        category: safeStr(e.category, 100),
      })),
      reservations: limited(t.reservations || [], 300).map((r) => ({
        ...{
          name: safeStr(r.name, 200),
          day: day(r.day) || start,
          time: timeVal(r.time),
          note: safeStr(r.note, 2000),
          emoji: typeof r.emoji === "string" ? safeStr(r.emoji, 32) : emoji(r),
        },
        ...(r.photo !== undefined ? { photo: image(r.photo) } : {}),
      })),
      members: limited(t.members || [], 100).map((m) => ({
        name: safeStr(m.name, 200),
        role: safeStr(m.role, 50),
      })),
      ...(t.coverPhoto !== undefined
        ? { coverPhoto: image(t.coverPhoto) }
        : {}),
    };
  });
  return {
    schema: 2,
    trips,
    selected: Math.min(
      Math.max(0, Math.floor(number(raw.selected))),
      Math.max(0, trips.length - 1),
    ),
    clock: raw.clock === "jp" ? "jp" : "local",
    map: ["auto", "google", "naver"].includes(raw.map) ? raw.map : "auto",
    showPhotos: raw.showPhotos !== false,
  };
}
function setStatus(message) {
  $("syncStatus").textContent = message;
}
function save() {
  if (!bootFailed) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
      setStatus("このブラウザに保存済み");
    } catch (e) {
      setStatus(
        "保存失敗：端末の保存容量または権限を確認してください。JSONバックアップを保存できます。",
      );
    }
  }
  render();
}
function boot() {
  try {
    let current = localStorage.getItem(LOCAL_KEY),
      old = localStorage.getItem(LEGACY_KEY);
    if (current) data = normalizeBackup(JSON.parse(current));
    else if (old) {
      data = normalizeBackup(JSON.parse(old));
      setStatus(
        "旧ローカルデータを読み込みました。変更後に新形式で保存します。",
      );
    }
  } catch (e) {
    bootFailed = true;
    setStatus(
      "読込失敗：元の保存データは上書きしません。JSONのバックアップから復元してください。 " +
        e.message,
    );
  }
  render();
}
function modal(title, fields, fn, submit = "保存") {
  const d = $("dlg");
  d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${fields}<p id="formError" class="error" role="alert"></p><div class="row"><button value="cancel" formnovalidate>取消</button><button class="primary" value="ok">${esc(submit)}</button></div></form>`;
  d.querySelector("form").onsubmit = (e) => {
    if (e.submitter?.value === "cancel") {
      photoToken++;
      return;
    }
    e.preventDefault();
    try {
      fn(Object.fromEntries(new FormData(e.target)));
      d.close();
      photoToken++;
      save();
    } catch (err) {
      $("formError").textContent = err.message;
    }
  };
  d.showModal();
}
const field = (n, l, v = "", type = "text", required = true, extra = "") =>
  `<label>${esc(l)}<input ${required ? "required" : ""} name="${n}" type="${type}" value="${esc(v)}" ${extra}></label>`;
const select = (n, l, v, options) =>
  `<label>${esc(l)}<select name="${n}">${options.map(([k, label]) => `<option value="${esc(k)}" ${v === k ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></label>`;
function newTrip(edit = false) {
  let t = edit ? trip() : {},
    today = new Date().toISOString().slice(0, 10);
  modal(
    edit ? "旅行情報を編集" : "旅行を登録",
    field("name", "旅行名", t.name) +
      field(
        "destination",
        "主な旅行先（都市・国）",
        t.destination,
        "text",
        false,
        'placeholder="例：Budapest, Hungary"',
      ) +
      field("start", "開始日", t.start || today, "date") +
      field("end", "終了日", t.end || today, "date") +
      field("zone", "タイムゾーン", t.zone || "Asia/Tokyo") +
      field("budget", "予算（円）", t.budget ?? 0, "number", true, 'min="0"'),
    (v) => {
      Planner.days(v.start, v.end);
      try {
        new Intl.DateTimeFormat("ja-JP", { timeZone: v.zone }).format();
      } catch {
        throw Error("タイムゾーンが正しくありません。例：Europe/Budapest");
      }
      if (!v.name.trim()) throw Error("旅行名を入力してください");
      if (edit) {
        Object.assign(t, v, { budget: Number(v.budget), stale: !!t.plan });
        proposal = null;
      } else {
        if (data.trips.length >= 100) throw Error("旅行は最大100件です");
        data.trips.push({
          ...v,
          budget: Number(v.budget),
          spots: [],
          expenses: [],
          reservations: [],
          members: [],
          legs: {},
          plan: null,
          stale: false,
        });
        data.selected = data.trips.length - 1;
        tab = "旅行";
        detail = true;
      }
    },
  );
}
function loadedSample() {
  if (data.trips.length >= 100) return;
  let d = normalizeBackup({
    schema: 2,
    trips: [
      {
        name: "Budapest（サンプル）",
        destination: "Budapest, Hungary",
        zone: "Europe/Budapest",
        start: "2027-05-27",
        end: "2027-05-28",
        budget: 220000,
        spots: [
          {
            name: "ブダペスト国際空港",
            emoji: "✈️",
            wantDay: "2027-05-27",
            wantTime: "14:00",
            fixed: true,
            stay: 60,
          },
          { name: "聖イシュトヴァーン大聖堂", emoji: "🏰", stay: 60 },
          {
            name: "ホテル",
            emoji: "🏨",
            wantDay: "2027-05-27",
            wantTime: "17:00",
            fixed: true,
            stay: 30,
          },
          { name: "国会議事堂", emoji: "📸", stay: 60 },
          { name: "カフェ", emoji: "☕", stay: 45 },
        ],
        expenses: [],
        reservations: [],
        members: [],
      },
    ],
  });
  data.trips.push(d.trips[0]);
  data.selected = data.trips.length - 1;
  tab = "旅行";
  detail = true;
  save();
}
function spot(i = -1) {
  let t = trip(),
    s = t.spots[i] || {};
  modal(
    "スポット",
    field("name", "名称", s.name) +
      emojiField(s) +
      field("area", "都市・住所（任意）", s.area, "text", false) +
      field("url", "地図URL（任意）", s.url, "url", false) +
      `<details><summary>位置情報（任意・訪問順の距離計算用）</summary><div class="two">${field("lat", "緯度", s.lat, "number", false, 'step="any" min="-90" max="90"')}${field("lng", "経度", s.lng, "number", false, 'step="any" min="-180" max="180"')}</div><small>座標未入力でも旅程を作成できます。地図URLの自動解析は行いません。</small></details>` +
      `<div class="form-note">日時が未定なら空欄のまま登録できます。</div>` +
      field("wantDay", "希望日（任意）", s.wantDay, "date", false) +
      field("wantTime", "希望時刻（任意）", s.wantTime, "time", false) +
      field(
        "stay",
        "滞在時間（分）",
        s.stay ?? 60,
        "number",
        true,
        'min="5" max="720"',
      ) +
      `<label class="check"><input type="checkbox" name="fixed" ${s.fixed ? "checked" : ""}>日時を固定する（予約・コンサートなど）</label>` +
      photoFields(s),
    (v) => {
      if (!v.name.trim()) throw Error("名称を入力してください");
      if (v.fixed && (!day(v.wantDay) || !timeVal(v.wantTime)))
        throw Error("固定予定には希望日・希望時刻の両方を入力してください");
      if (v.wantDay && (v.wantDay < t.start || v.wantDay > t.end))
        throw Error("希望日は旅行期間内で指定してください");
      if ((v.lat !== "" || v.lng !== "") && !Planner.coords(v))
        throw Error("緯度と経度を両方正しく指定してください");
      if (v.url && !/^https:\/\//i.test(v.url))
        throw Error("地図URLはHTTPSを使用してください");
      const obj = {
        ...s,
        ...v,
        id: s.id || uid(),
        fixed: !!v.fixed,
        stay: Number(v.stay),
        photo: draftPhoto,
      };
      if (i < 0) {
        if (t.spots.length >= 500) throw Error("登録上限です");
        t.spots.push(obj);
      } else t.spots[i] = obj;
      t.stale = !!t.plan;
      proposal = null;
    },
  );
  bindPhoto(s);
}
function removeSpot(i) {
  if (!confirm("このスポットを削除しますか？")) return;
  let t = trip(),
    s = t.spots[i];
  t.spots.splice(i, 1);
  for (let k of Object.keys(t.legs))
    if (k.startsWith(s.id + "__") || k.endsWith("__" + s.id)) delete t.legs[k];
  t.stale = !!t.plan;
  proposal = null;
  save();
}
function move(i, d) {
  let t = trip(),
    j = i + d;
  if (j < 0 || j >= t.spots.length) return;
  [t.spots[i], t.spots[j]] = [t.spots[j], t.spots[i]];
  t.stale = !!t.plan;
  proposal = null;
  save();
}
function expense() {
  let t = trip();
  modal(
    "費用を登録",
    field("name", "名称") +
      field("amount", "金額（円）", 0, "number", true, 'min="0"') +
      select(
        "category",
        "分類",
        "その他",
        ["航空券", "ホテル", "交通費", "食費", "買い物", "その他"].map((x) => [
          x,
          x,
        ]),
      ),
    (v) => t.expenses.push({ ...v, amount: Number(v.amount) }),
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
      field("time", "時刻（任意）", s.time, "time", false) +
      field("note", "予約番号・メモ", s.note, "text", false) +
      photoFields(s),
    (v) => {
      let obj = { ...s, ...v, photo: draftPhoto };
      if (i < 0) t.reservations.push(obj);
      else t.reservations[i] = obj;
    },
  );
  bindPhoto(s);
}
function duplicateTrip() {
  if (data.trips.length >= 100) return;
  let t = JSON.parse(JSON.stringify(trip()));
  t.name += " コピー";
  data.trips.push(t);
  data.selected = data.trips.length - 1;
  proposal = null;
  save();
}
function deleteTrip() {
  if (!confirm("この旅行を削除しますか？")) return;
  data.trips.splice(data.selected, 1);
  data.selected = Math.max(0, Math.min(data.selected, data.trips.length - 1));
  detail = false;
  proposal = null;
  save();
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
async function importBackup(file) {
  if (!file) return;
  try {
    if (file.size > 40 * 1024 * 1024) throw Error("ファイルは40MBまでです");
    let incoming = normalizeBackup(JSON.parse(await file.text()));
    if (!incoming.trips.length) throw Error("旅行データがありません");
    if (data.trips.length + incoming.trips.length > 100)
      throw Error("旅行は最大100件です");
    if (
      !confirm(
        incoming.trips.length +
          "件の旅行を追加します。既存の旅行は上書きしません。",
      )
    )
      return;
    if (bootFailed) {
      if (
        !confirm(
          "読み込みに失敗した元のデータを残したまま、新形式でリカバリーしますか？",
        )
      )
        return;
      let recovery = localStorage.getItem(LOCAL_KEY);
      if (recovery)
        localStorage.setItem(LOCAL_KEY + "-recovery-" + Date.now(), recovery);
      bootFailed = false;
    }
    data.trips.push(...incoming.trips);
    data.selected = data.trips.length - incoming.trips.length;
    tab = "旅行";
    detail = false;
    proposal = null;
    save();
  } catch (e) {
    alert("取込失敗：" + e.message);
  }
}
function preferred(s) {
  return [
    s.wantDay || "日付未定",
    s.wantTime || "時刻未定",
    s.fixed ? "固定" : "希望",
    s.stay + "分",
  ].join(" · ");
}
function formatTime(day, time) {
  if (data.clock !== "jp" || !day || !time) return time;
  try {
    let local = Date.parse(day + "T" + time + ":00Z"),
      ms = local;
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: trip().zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    for (let i = 0; i < 3; i++) {
      let parts = Object.fromEntries(
        fmt.formatToParts(ms).map((p) => [p.type, p.value]),
      );
      let wall = Date.parse(
        parts.year +
          "-" +
          parts.month +
          "-" +
          parts.day +
          "T" +
          parts.hour +
          ":" +
          parts.minute +
          ":00Z",
      );
      ms += local - wall;
    }
    return new Intl.DateTimeFormat("ja-JP", {
      timeZone: "Asia/Tokyo",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(ms);
  } catch {
    return time;
  }
}
function mapLink(t, s) {
  return /^https:\/\//i.test(s.url)
    ? s.url
    : Planner.spotSearch(
        t,
        s,
        data.map === "naver" ||
          (data.map === "auto" && t.zone === "Asia/Seoul"),
      );
}
const travelLabels = {
  transit: "電車・バス",
  walking: "徒歩",
  driving: "車・タクシー",
  other: "その他",
};
function legLinks(t, a, b) {
  let nav = /^https?:$/.test(location.protocol)
    ? Planner.naver(t, a, b, location.href)
    : null;
  return `<div class="route-links"><a class="link-btn primary-link" href="${esc(Planner.directions(t, a, b, "transit"))}" target="_blank" rel="noopener">公共交通 ↗</a><a class="link-btn" href="${esc(Planner.directions(t, a, b, "walking"))}" target="_blank" rel="noopener">徒歩 ↗</a><a class="link-btn" href="${esc(Planner.directions(t, a, b, "driving"))}" target="_blank" rel="noopener">車 ↗</a>${data.map === "naver" || (data.map === "auto" && t.zone === "Asia/Seoul") ? `<a class="link-btn" href="${esc(nav || "https://map.naver.com/")}" ${nav ? "" : 'target="_blank" rel="noopener"'}>NAVER${nav ? " アプリ" : "（手動検索）"} ↗</a>` : ""}</div>`;
}
function getSpot(t, id) {
  return t.spots.find((s) => s.id === id);
}
function route(aid, bid, day, fromTime, toTime) {
  let t = trip(),
    a = getSpot(t, aid),
    b = getSpot(t, bid);
  if (!a || !b) return;
  let k = Planner.key(a, b),
    r = t.legs[k] || {};
  modal(
    "移動経路を記録",
    `<p><b>${esc(a.name)} → ${esc(b.name)}</b></p><p class="muted">${esc(day)} 出発目安 ${esc(fromTime || "未定")} / 到着予定 ${esc(toTime || "未定")}（現地時間）</p>${legLinks(t, a, b)}<p class="form-note">ユーザー自身の移動メモを記録できます。GoogleのAPI検索結果は、利用規約に配慮してここへ自動コピー・永続保存しません。</p>` +
      select("mode", "交通手段（任意）", r.mode || "", [
        ["", "未設定"],
        ...Object.entries(travelLabels),
      ]) +
      field("line", "路線・バス番号", r.line, "text", false) +
      field("fromStop", "乗車駅・停留所", r.fromStop, "text", false) +
      field("toStop", "降車駅・停留所", r.toStop, "text", false) +
      field("transfer", "乗換・経由駅", r.transfer, "text", false) +
      `<div class="two">${field("depart", "実際の出発時刻", r.depart, "time", false)}${field("arrive", "実際の到着時刻", r.arrive, "time", false)}</div>` +
      field(
        "minutes",
        "移動所要時間（分・徒歩と待ち時間を含む）",
        r.minutes ?? "",
        "number",
        false,
        'min="0" max="1439"',
      ) +
      field("fare", "運賃（任意・通貨込み）", r.fare, "text", false) +
      field("note", "メモ", r.note, "text", false),
    (v) => {
      if (v.minutes === "" && v.depart && v.arrive) {
        let d = Planner.min(v.depart),
          end = Planner.min(v.arrive);
        v.minutes = (end - d + 1440) % 1440;
      }
      t.legs[k] = { ...v, minutes: v.minutes === "" ? "" : Number(v.minutes) };
      t.stale = !!t.plan;
      proposal = null;
    },
  );
}
function clearRoute(aid, bid) {
  if (confirm("保存した経路情報を削除しますか？")) {
    delete trip().legs[aid + "__" + bid];
    trip().stale = !!trip().plan;
    proposal = null;
    save();
  }
}
function routeCard(t, prev, current) {
  let a = getSpot(t, prev.id),
    b = getSpot(t, current.id),
    r = t.legs[Planner.key(a, b)],
    buffer = t.plan?.options?.buffer ?? 30;
  const from = Planner.clock(Planner.min(prev.time) + a.stay),
    info = Planner.leg(t, a, b, buffer);
  return `<div class="leg"><div class="route-title">${esc(a.name)} → ${esc(b.name)}</div><div class="route-meta"><span>${esc(from ? formatTime(prev.day, from) : "未定")} 発目安 · ${esc(formatTime(current.day, current.time))} 着予定</span><small>${r && info.source === "recorded" ? esc(info.minutes) + "分（登録済み）" : esc(buffer) + "分（計画仮枠・実測なし）"}</small></div>${r ? `<div class="route-details"><b>${esc(travelLabels[r.mode] || "交通手段未設定")}${r.line ? " · " + esc(r.line) : ""}</b>${r.fromStop || r.toStop ? `<div>${esc(r.fromStop || "未設定")} → ${esc(r.toStop || "未設定")}</div>` : ""}${r.transfer ? `<div>乗換：${esc(r.transfer)}</div>` : ""}${r.depart || r.arrive ? `<div>${esc(r.depart || "未定")} 発 → ${esc(r.arrive || "未定")} 着（入力値・現地時刻）</div>` : ""}${r.fare ? `<div>運賃：${esc(r.fare)}</div>` : ""}${r.note ? `<div>${esc(r.note)}</div>` : ""}</div>` : '<p class="muted">経路未確認。下の検索で候補を取得できます。</p>'}${routeLookup(t, prev, current)}${legLinks(t, a, b)}<button class="route-record" onclick="route('${a.id}','${b.id}','${current.day}','${from}','${current.time}')">${r ? "経路・時刻を編集" : "検索結果を記録"}</button>${r ? ` <button onclick="clearRoute('${a.id}','${b.id}')">記録を削除</button>` : ""}</div>`;
}
function planSettings() {
  let t = trip(),
    opt = t.plan?.options || {
      start: "09:00",
      end: "21:00",
      buffer: 30,
      order: "near",
      pace: "normal",
    };
  modal(
    "旅程を自動作成",
    `<p class="muted">日時未定のスポットも、旅行期間に収まるよう配置します。固定予定は動かしません。</p><div class="two">${field("start", "毎日の開始時刻", opt.start, "time")}${field("end", "毎日の終了時刻", opt.end, "time")}</div>` +
      field(
        "buffer",
        "未確認区間の移動仮枠（分）",
        opt.buffer,
        "number",
        true,
        'min="0" max="240"',
      ) +
      select("order", "訪問順の優先", opt.order, [
        ["near", "近いスポット優先（座標のある場合）"],
        ["registration", "登録順を優先"],
      ]) +
      select("pace", "旅程の余裕", opt.pace, [
        ["normal", "通常"],
        ["relaxed", "余裕あり（移動ごとに15分追加）"],
      ]) +
      `<p class="form-note">自動作成時はAPIを呼ばず計画仮枠を使用します。旅程を採用後、各区間または一括で実際の経路候補を検索できます。手動登録した時間は再計算に反映します。</p>`,
    (v) => {
      proposal = Planner.build(t, v);
      tab = "プラン";
      detail = true;
    },
    "プランを作成",
  );
}
function applyPlan() {
  if (!proposal) return;
  let t = trip();
  t.plan = proposal;
  t.stale = false;
  proposal = null;
  tab = "旅行";
  detail = true;
  save();
}
function formatPlan(t, p) {
  let all = p.assigned
    .map((r) => ({ ...r, spot: getSpot(t, r.id) }))
    .filter((r) => r.spot);
  return all
    .map(
      (r, i) =>
        `${!i || all[i - 1].day !== r.day ? `<h3 class="day">${esc(r.day)}</h3>` : ""}<div class="plan-row"><b>${esc(r.time)}</b><span>${esc(emoji(r.spot))} ${esc(r.spot.name)}<small>${r.fixed ? "固定 · " : ""}${r.spot.stay}分</small></span></div>`,
    )
    .join("");
}
function spotCard(t, s, i, context = "list", row = null) {
  return `<section class="spot-card">${row ? `<span class="spot-time">${esc(formatTime(row.day, row.time))}${row.fixed ? " · 固定予定" : " · 自動計画"}</span>` : `<small>${esc(preferred(s))}</small>`}<h2>${esc(emoji(s))} ${esc(s.name)}</h2>${s.area ? `<small>${esc(s.area)}</small>` : ""}${photoView(s)}${row ? `<small>滞在 ${esc(s.stay)}分${s.wantTime && !s.fixed ? " · 希望 " + esc(s.wantTime) : ""}</small>` : ""}<div class="row spot-actions"><button onclick="spot(${i})">編集</button>${context === "list" ? `<button onclick="move(${i},-1)" ${i === 0 ? "disabled" : ""}>↑</button><button onclick="move(${i},1)" ${i === t.spots.length - 1 ? "disabled" : ""}>↓</button>` : ""}<a class="link-btn" href="${esc(mapLink(t, s))}" target="_blank" rel="noopener">地図 ↗</a><button onclick="removeSpot(${i})">削除</button></div></section>`;
}
function itinerary(t) {
  if (!t.plan)
    return `<section class="empty"><h2>旅程はまだ未作成です</h2><p>行きたい場所を登録して、自動で訪問日・時刻を設定します。</p><button class="primary" onclick="planSettings()">旅程を自動作成</button></section>`;
  let all = t.plan.assigned.filter((r) => getSpot(t, r.id));
  let html = t.stale
    ? '<div class="warning">スポットまたは経路が変更されています。現在の旅程は前回計画です。<button onclick="planSettings()">再計算</button></div>'
    : "";
  html += routeBatch(t);
  if (t.plan.warnings?.length)
    html += `<div class="warning"><b>確認事項</b><ul>${t.plan.warnings.map((w) => "<li>" + esc(w) + "</li>").join("")}</ul></div>`;
  for (let i = 0; i < all.length; i++) {
    let r = all[i],
      sameDay = i > 0 && all[i - 1].day === r.day;
    const s = getSpot(t, r.id);
    if (!sameDay)
      html += `<h3 class="day">${esc(r.day)} <small>現地日付</small></h3>`;
    if (sameDay) html += routeCard(t, all[i - 1], r);
    html += spotCard(t, s, t.spots.indexOf(s), "timeline", r);
  }
  if (!all.length)
    html +=
      "<section><p>日程に配置できるスポットがありませんでした。</p></section>";
  return html;
}
function unassigned(t) {
  let assigned = new Set((t.plan?.assigned || []).map((r) => r.id));
  let list = t.spots.filter((s) => !assigned.has(s.id));
  if (!list.length) return "";
  return `<h2>未割当スポット <small>${list.length}件</small></h2><p class="muted">${t.plan ? "未設定または前回の旅程に収まらなかった場所です。" : "日時未設定でも登録できます。"}</p>${list.map((s) => spotCard(t, s, t.spots.indexOf(s))).join("")}`;
}
function reservationSection(t) {
  return `<h2>航空券・ホテル予約</h2><p class="muted">旅程に組み込む予約は、スポットとして日時固定で登録してください。</p><button onclick="reservation()">＋ 予約を登録</button>${t.reservations.map((r, i) => `<section><b>${esc(emoji(r))} ${esc(r.name)}</b><p>${esc(r.day)} ${esc(r.time || "時間未定")}</p><small>${esc(r.note)}</small>${photoView(r)}<div class="row"><button onclick="reservation(${i})">編集</button><button onclick="if(confirm('削除しますか？')){trip().reservations.splice(${i},1);save()}">削除</button></div></section>`).join("")}`;
}
function expensesSection(t) {
  let total = t.expenses.reduce((a, b) => a + Number(b.amount), 0);
  return `<h2>費用管理</h2><section><small>合計 / 予算</small><h2>${money(total)} / ${money(t.budget)}</h2><button onclick="expense()">＋ 費用</button>${t.expenses.map((e, i) => `<div class="row expense"><span>${esc(e.name)}<small> ${esc(e.category)}</small></span><b>${money(e.amount)}</b><button onclick="trip().expenses.splice(${i},1);save()">×</button></div>`).join("")}</section>`;
}
function render() {
  let t = trip(),
    h = "";
  syncRouteSession();
  $("nav").innerHTML = ["旅行", "スポット", "プラン", "設定"]
    .map(
      (x) =>
        `<button class="${tab === x ? "active" : ""}" onclick="tab='${x}';render()">${x}</button>`,
    )
    .join("");
  if (!t) {
    detail = false;
    data.selected = 0;
  }
  if (tab === "旅行" && !detail) {
    h =
      `<div class="row"><h1>My Trips</h1><button class="primary" onclick="newTrip()">＋ 新規</button></div>` +
      data.trips
        .map(
          (x, i) =>
            `<section class="trip-card">${hero(x)}<div class="row"><small>${x.spots.length} スポット</small><button onclick="data.selected=${i};detail=true;proposal=null;save()">旅程を開く ›</button><button onclick="cover(${i})">カバー写真</button></div></section>`,
        )
        .join("");
    if (!data.trips.length)
      h +=
        '<section class="empty"><h2>次の旅行を計画しよう</h2><p>日時が決まっていなくても、行きたいスポットから登録できます。</p><button onclick="loadedSample()">サンプル旅行を読み込む</button></section>';
  } else if (tab === "旅行" && t) {
    h = `<button class="back" onclick="detail=false;render()">‹ 旅行一覧</button>${hero(t)}<div class="row"><button onclick="newTrip(true)">旅行情報</button><button onclick="cover()">カバー写真</button><button onclick="data.clock=data.clock==='local'?'jp':'local';save()">${data.clock === "local" ? "現地時間" : "日本時間"} ⇄</button></div><div class="action-panel"><button class="primary" onclick="spot()">＋ スポット</button><button onclick="planSettings()">${t.plan ? "旅程を再計算" : "旅程を自動作成"}</button></div>${itinerary(t)}${unassigned(t)}${reservationSection(t)}${expensesSection(t)}${t.members.length ? `<h2>旧メンバー情報</h2><section><small>保存されているメンバー情報です。共同編集は未接続です。</small><p>${t.members.map((m) => esc(m.name) + "（" + esc(m.role) + "）").join("、")}</p></section>` : ""}<div class="row"><button onclick="window.print()">PDF / 印刷</button><button onclick="duplicateTrip()">旅程を複製</button><button onclick="deleteTrip()">旅行を削除</button></div>`;
  } else if (!t && (tab === "プラン" || tab === "スポット")) {
    h =
      '<h1>旅行を登録してください</h1><button onclick="newTrip()">＋ 新規旅行</button>';
  } else if (tab === "スポット") {
    h = `<div class="row"><h1>スポット</h1><button class="primary" onclick="spot()">＋ 登録</button></div><p class="muted">${esc(t.name)} · ${t.spots.length}件</p>${t.spots.map((s, i) => spotCard(t, s, i)).join("")}`;
  } else if (tab === "プラン") {
    h = `<h1>旅程を自動作成</h1><p class="muted">${esc(t.name)} · 端末内の計算（外部AI未使用）</p><section><p>希望日・時刻が未定のスポットを、固定予約や滞在時間を考慮して配置します。</p><button class="primary" onclick="planSettings()">プランを作成</button></section>`;
    if (proposal) {
      h += `<section><div class="row"><h2>提案された旅程</h2><small>${proposal.assigned.length} / ${t.spots.length}件</small></div>${formatPlan(t, proposal)}${proposal.warnings.length ? `<div class="warning"><b>確認事項</b><ul>${proposal.warnings.map((w) => "<li>" + esc(w) + "</li>").join("")}</ul></div>` : ""}${proposal.pending.length ? `<div class="warning"><b>未割当 ${proposal.pending.length}件</b>${proposal.pending.map((x) => `<p>${esc(getSpot(t, x.id)?.name)}：${esc(x.reason)}</p>`).join("")}</div>` : ""}<p class="muted">移動仮枠は実際の時刻表・所要時間ではありません。</p><button class="primary" onclick="applyPlan()">この旅程を採用</button> <button onclick="proposal=null;render()">取消</button></section>`;
    }
  } else {
    h = `<h1>設定</h1>${routeConfig()}<section><p>保存先：このブラウザのみ（ログイン・クラウド不要）</p>${select(
      "map",
      "地図サービス",
      data.map,
      [
        ["auto", "自動"],
        ["google", "Google Maps"],
        ["naver", "NAVER Maps"],
      ],
    ).replace(
      '<select name="map">',
      '<select name="map" onchange="data.map=this.value;save()">',
    )}<label class="check"><input type="checkbox" ${data.showPhotos ? "checked" : ""} onchange="data.showPhotos=this.checked;save()">写真を表示</label><p class="muted">クラウド同期なし。ブラウザのデータ消去に備えバックアップしてください。</p><div class="row"><button onclick="exportData()">JSONバックアップ</button><button onclick="$('backupFile').click()">JSON取込</button></div></section>`;
  }
  $("app").innerHTML = h;
}
$("backupFile").addEventListener("change", (e) => {
  let f = e.target.files[0];
  e.target.value = "";
  importBackup(f);
});
boot();
