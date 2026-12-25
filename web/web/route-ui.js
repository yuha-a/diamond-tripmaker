// Search controls and results only in the active page. They are never put into data or JSON.
let routeSession = {
  trip: null,
  plan: null,
  items: new Map(),
  busy: false,
  stop: false,
  notice: "",
};
function syncRouteSession() {
  const t = trip(),
    p = t?.plan;
  if (
    routeSession.trip !== t ||
    routeSession.plan !== p ||
    (t?.stale && routeSession.items.size)
  ) {
    routeSession.stop = true;
    routeSession = {
      trip: t,
      plan: p,
      items: new Map(),
      busy: false,
      stop: false,
      notice: "",
    };
  }
}
function routeSegments(t) {
  const list = t?.plan?.assigned || [],
    out = [];
  for (let i = 1; i < list.length; i++) {
    const prev = list[i - 1],
      next = list[i],
      a = getSpot(t, prev.id),
      b = getSpot(t, next.id);
    if (!a || !b || prev.day !== next.day) continue;
    const from = Planner.clock(Planner.min(prev.time) + a.stay);
    if (from) out.push({ a, b, prev, next, from, key: Planner.key(a, b) });
  }
  return out;
}
function routeItem(seg) {
  let item = routeSession.items.get(seg.key);
  if (!item) {
    item = {
      query: { day: seg.prev.day, time: seg.from, mode: "departure" },
      state: "idle",
      results: [],
      message: "",
    };
    routeSession.items.set(seg.key, item);
  }
  return item;
}
function updateRouteQuery(key, name, value) {
  if (routeSession.busy || !["day", "time", "mode"].includes(name)) return;
  const item = routeSession.items.get(key);
  if (!item) return;
  item.query[name] = value;
  item.results = [];
  item.state = "idle";
  item.message = "";
  // Do not re-render on typing; clear the previous display and preserve the active date/time picker.
  const result = $("api-result-" + key);
  if (result) result.innerHTML = "";
}
function changeRouteTime(key, amount) {
  if (routeSession.busy) return;
  const item = routeSession.items.get(key);
  if (!item) return;
  try {
    Object.assign(
      item.query,
      Routes.shiftWall(item.query.day, item.query.time, amount),
    );
    item.results = [];
    item.state = "idle";
    item.message = "";
    render();
  } catch (e) {
    alert(e.message);
  }
}
function routeStamp(ms, t) {
  if (ms == null) return "時刻情報なし";
  try {
    const p = Routes.parts(ms, data.clock === "jp" ? "Asia/Tokyo" : t.zone);
    return p.day.slice(5).replace("-", "/") + " " + p.time;
  } catch {
    return "時刻情報なし";
  }
}
function cleanError(e) {
  // Do not echo a full SDK error that could include a request/key.
  const msg = String(e?.message || e || "");
  if (
    /permission.denied|REQUEST_DENIED|API_KEY|RefererNotAllowed|UNAUTHENTICATED|BillingNotEnabled|PERMISSION_DENIED|not authorized/i.test(
      msg,
    )
  )
    return "Google Maps認証エラー：APIキー制限、許可サイト、APIの有効化、請求先を確認し、ページを再読み込みしてください。";
  if (/RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|quota/i.test(msg))
    return "Google側の利用上限に達しました。クォータと請求設定を確認してください。";
  if (/ZERO_RESULTS|NOT_FOUND/i.test(msg))
    return "経路が見つかりません。日時・地点の住所や座標を確認してください。";
  if (/INVALID_ARGUMENT|INVALID_REQUEST/i.test(msg))
    return "Googleが検索条件を受け付けませんでした。検索日時と地点を確認してください。";
  if (
    /現在から7日前|夏時間切替|検索日と時刻|検索条件が不正|地点名がありません|旅行先、住所|月間検索上限|利用回数|ブラウザ用APIキー|APIキーを登録|HTTPS|再読み込み|Google Maps認証エラー|Google Maps SDK|タイムアウト/.test(
      msg,
    ) &&
    !/https?:\/\//.test(msg)
  )
    return msg;
  return "経路検索に失敗しました。通信状況、APIキー、Google Cloudの有効化・請求設定を確認してください。";
}
function quotaText() {
  try {
    return (
      Routes.usage(localStorage) +
      " / " +
      Routes.limit(localStorage) +
      "回（今月・このブラウザ）"
    );
  } catch {
    return "利用回数を確認できません";
  }
}
function routeConfig() {
  const key = Routes.getKey();
  let limit = Routes.DEFAULT_LIMIT;
  try {
    limit = Routes.limit(localStorage);
  } catch {}
  return `<section><h2>公共交通 API</h2><p class="muted">Google Maps Routes API（Maps JavaScript API経由）</p><p><b>${key ? "APIキー設定済み" : "未設定"}</b> · ${esc(quotaText())}</p><button onclick="configureRoutes()">APIキー・利用上限を設定</button> <a class="link-btn" href="https://console.cloud.google.com/google/maps-apis/credentials" target="_blank" rel="noopener">Google Cloud ↗</a><p class="muted">キーはこのタブのセッションに保持します。検索は操作時のみ。出発地・目的地・日時がGoogleに送信されます。結果はJSON・端末保存の対象外です。アプリ内上限は端末ごとであり、Googleの課金上限ではありません。</p>${!Routes.supportedHost() ? '<div class="form-note">ファイル直開きの場合はAPI検索できません。GitHub PagesなどのHTTPSまたはlocalhostで開いてください。</div>' : ""}</section>`;
}
function configureRoutes() {
  let cap = Routes.DEFAULT_LIMIT;
  try {
    cap = Routes.limit(localStorage);
  } catch {}
  modal(
    "Google Maps Routes API",
    `<p class="muted">Google Cloudで Maps JavaScript API と Routes API を有効化し、ウェブサイト制限付きのキーを作成してください。キーはZIPやJSONには入りません。</p>${field("key", "ブラウザ用APIキー（空欄で解除）", Routes.getKey(), "password", false, 'autocomplete="off" spellcheck="false"')}${field("limit", "月間検索上限（このブラウザ）", cap, "number", true, 'min="0" max="9000" step="1"')}<p class="form-note">既定300回。検索失敗も1回と数えます。UTC月初にリセット。Googleのクォータと予算通知も設定してください。</p>`,
    (v) => {
      if (routeSession.busy) throw Error("検索終了後に設定してください");
      if (v.key.trim() && !Routes.supportedHost())
        throw Error("HTTPSのページかlocalhost上で設定してください");
      if (
        !Number.isInteger(Number(v.limit)) ||
        v.limit === "" ||
        Number(v.limit) < 0 ||
        Number(v.limit) > Routes.MAX_LIMIT
      )
        throw Error("月間上限は0〜9,000の整数です");
      Routes.saveKey(v.key);
      Routes.setLimit(localStorage, v.limit);
      routeSession.items.clear();
      routeSession.notice = "";
    },
  );
}
function routeStep(step, t) {
  const elapsed = step.minutes !== null ? step.minutes + "分" : "所要時間不明";
  if (step.mode === "TRANSIT") {
    const agency = step.agencies
      .map((a) =>
        a.url
          ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a>`
          : esc(a.name),
      )
      .join("、");
    return `<li class="api-step"><div><b>${esc(step.vehicle || "公共交通")}${step.line ? " · " + esc(step.line) : ""}</b>${step.toward ? `<small>${esc(step.toward)} 方面</small>` : ""}${step.trip ? `<small>便名：${esc(step.trip)}</small>` : ""}</div><div class="api-station"><b>${esc(routeStamp(step.depart, t))}</b> ${esc(step.from || "乗車駅不明")}</div><div class="api-station"><b>${esc(routeStamp(step.arrive, t))}</b> ${esc(step.to || "降車駅不明")}</div>${step.stops !== null ? `<small>${esc(step.stops)}停留所</small>` : ""}${agency ? `<small>運行：${agency}</small>` : ""}</li>`;
  }
  const modes = {
    WALK: "徒歩",
    WALKING: "徒歩",
    DRIVE: "車",
    DRIVING: "車",
    BICYCLE: "自転車",
  };
  const distance =
    step.distance === null
      ? ""
      : step.distance >= 1000
        ? " · " + (step.distance / 1000).toFixed(1) + "km"
        : " · " + step.distance + "m";
  return `<li class="api-walk">${esc(modes[step.mode] || "移動")} · ${esc(elapsed + distance)}${step.instructions ? `<small>${esc(step.instructions)}</small>` : ""}</li>`;
}
function routeResults(item, seg, t) {
  if (item.state === "loading")
    return '<p role="status" class="muted">Google Mapsで検索中…</p>';
  if (item.state === "error" || item.state === "empty")
    return `<p class="form-note" role="alert">${esc(item.message)}</p>`;
  if (item.state !== "done") return "";
  const gap = Planner.min(seg.next.time) - Planner.min(seg.from);
  return `<div class="api-response"><div class="row"><b>${item.results.length}件の候補</b><span class="google-attribution" translate="no">Google Maps</span></div><small>検索：${esc(item.query.day)} ${esc(item.query.time)} ${item.query.mode === "arrival" ? "到着指定" : "出発指定"}（現地） · 表示：${data.clock === "jp" ? "日本時間" : "現地時間"}</small>${item.query.day !== seg.prev.day ? `<p class="form-note">旅程日と異なる参考日の検索です。</p>` : ""}${item.results.map((r, i) => `<details class="api-candidate" ${i === 0 ? "open" : ""}><summary><b>候補 ${i + 1} · ${r.minutes === null ? "時間不明" : esc(r.minutes) + "分"}</b><small>${r.transfers !== null ? "乗換 " + r.transfers + "回" : "公共交通の詳細なし"} · ${esc(r.fare || "運賃未提供")}</small></summary>${r.minutes !== null && item.query.day === seg.prev.day && item.query.time === seg.from && item.query.mode === "departure" && r.minutes > gap ? `<p class="warning">旅程の移動枠（${gap}分）を超えています。次の予定を見直してください。</p>` : ""}<ol class="api-steps">${r.steps.map((s) => routeStep(s, t)).join("") || "<li>詳細情報がありません</li>"}</ol></details>`).join("")}<small>発着時刻はGoogleが提供する見込みです。運休・遅延・時刻変更は運行会社でも確認してください。検索結果は保存されません。</small></div>`;
}
function routeLookup(t, prev, next) {
  if (t.stale)
    return '<p class="muted">旅程を再計算するとAPI検索できます。</p>';
  const a = getSpot(t, prev.id),
    b = getSpot(t, next.id),
    from = Planner.clock(Planner.min(prev.time) + a.stay);
  if (!from)
    return '<p class="muted">日付をまたぐ移動は地図アプリで確認してください。</p>';
  const seg = { a, b, prev, next, from, key: Planner.key(a, b) },
    item = routeItem(seg),
    k = seg.key,
    q = item.query,
    disabled = routeSession.busy ? "disabled" : "";
  return `<div class="api-lookup"><div class="row"><b>🚆 公共交通を検索</b><small>現地時間で指定</small></div>
 <div class="two"><label>日付<input aria-label="検索日" type="date" value="${esc(q.day)}" onchange="updateRouteQuery('${k}','day',this.value)" ${disabled}></label><label>時刻<input aria-label="検索時刻" type="time" value="${esc(q.time)}" onchange="updateRouteQuery('${k}','time',this.value)" ${disabled}></label></div>
 <div class="api-controls"><button onclick="changeRouteTime('${k}',-15)" ${disabled}>−15分</button><select aria-label="検索条件" onchange="updateRouteQuery('${k}','mode',this.value)" ${disabled}><option value="departure" ${q.mode === "departure" ? "selected" : ""}>出発</option><option value="arrival" ${q.mode === "arrival" ? "selected" : ""}>到着</option></select><button onclick="changeRouteTime('${k}',15)" ${disabled}>＋15分</button></div>
 <button class="primary api-search" onclick="searchRoute('${k}')" ${disabled}>${Routes.getKey() ? "経路候補を取得" : "APIを設定して検索"}</button><div id="api-result-${k}" aria-live="polite">${routeResults(item, seg, t)}</div></div>`;
}
async function callOne(session, seg) {
  const item = routeItem(seg);
  item.state = "loading";
  item.message = "";
  item.results = [];
  render();
  try {
    const req = Routes.request(session.trip, seg.a, seg.b, item.query);
    const result = await Routes.compute(req, localStorage);
    if (session !== routeSession || session.stop) return;
    item.results = result;
    item.state = result.length ? "done" : "empty";
    item.message = result.length
      ? ""
      : "経路が見つかりません。日時・地点を変更するか外部地図をご利用ください。";
  } catch (e) {
    if (session === routeSession && !session.stop) {
      item.state = "error";
      item.message = cleanError(e);
    }
  } finally {
    if (session === routeSession) {
      if (session.stop && item.state === "loading") item.state = "idle";
      render();
    }
  }
}
function readiness() {
  if (!Routes.getKey()) {
    configureRoutes();
    return false;
  }
  if (!Routes.supportedHost()) {
    alert("API検索はHTTPSまたはlocalhostで開いてください");
    return false;
  }
  if (routeSession.busy || trip()?.stale) return false;
  return true;
}
async function searchRoute(key) {
  syncRouteSession();
  if (!readiness()) return;
  const seg = routeSegments(trip()).find((s) => s.key === key);
  if (!seg) return;
  const session = routeSession;
  session.busy = true;
  session.stop = false;
  session.notice = "";
  try {
    await callOne(session, seg);
  } finally {
    session.busy = false;
    if (session === routeSession) render();
  }
}
async function searchAllRoutes() {
  syncRouteSession();
  if (!readiness()) return;
  const session = routeSession,
    segments = routeSegments(trip()).filter(
      (seg) => routeItem(seg).state !== "done",
    );
  if (!segments.length) {
    session.notice =
      "全区間に検索結果があります。再検索は各カードから行えます。";
    render();
    return;
  }
  let available;
  try {
    available = Routes.limit(localStorage) - Routes.usage(localStorage);
  } catch (e) {
    alert(cleanError(e));
    return;
  }
  if (available <= 0) {
    alert("このブラウザの検索上限に達しました");
    return;
  }
  const valid = [],
    invalid = [];
  for (const seg of segments) {
    try {
      Routes.request(session.trip, seg.a, seg.b, routeItem(seg).query);
      valid.push(seg);
    } catch (e) {
      invalid.push(seg);
      const item = routeItem(seg);
      item.state = "error";
      item.message = cleanError(e);
      item.results = [];
    }
  }
  const batch = valid.slice(0, Math.min(available, 50));
  if (!batch.length) {
    session.notice =
      "検索可能な区間がありません。検索日や地点を確認してください。";
    render();
    return;
  }
  if (
    !confirm(
      batch.length +
        "区間を順番に検索します（最大" +
        batch.length +
        "回のAPI呼び出し）。検索範囲外の" +
        invalid.length +
        "区間は除外します。続けますか？",
    )
  ) {
    render();
    return;
  }
  session.busy = true;
  session.stop = false;
  session.notice = "";
  try {
    for (let i = 0; i < batch.length; i++) {
      if (session !== routeSession || session.stop || trip()?.stale) break;
      session.notice = "一括検索 " + (i + 1) + " / " + batch.length;
      await callOne(session, batch[i]);
      if (session !== routeSession || session.stop) break;
      if (
        routeItem(batch[i]).state === "error" &&
        /認証エラー|利用上限|検索上限|タイムアウト|通信状況|読み込めません/.test(
          routeItem(batch[i]).message,
        )
      )
        break;
    }
  } finally {
    session.busy = false;
    if (session === routeSession) {
      session.notice = session.stop
        ? "一括検索を中止しました。"
        : "一括検索終了。各区間の候補・確認事項をご覧ください。" +
          (valid.length > batch.length ? " 未実行区間があります。" : "");
      render();
    }
  }
}
function routeBatch(t) {
  if (t.stale || !routeSegments(t).length) return "";
  return `<section class="api-batch"><div class="row"><b>公共交通の経路候補</b><small>${esc(quotaText())}</small></div><p class="muted">同じ日の移動区間をまとめて検索します。旅程を変更しても自動再検索はしません。</p><button class="primary" onclick="searchAllRoutes()" ${routeSession.busy ? "disabled" : ""}>${Routes.getKey() ? "未取得の全区間を検索" : "APIを設定する"}</button> ${routeSession.busy ? '<button onclick="routeSession.stop=true;this.disabled=true">中止</button>' : ""}${routeSession.notice ? `<p role="status">${esc(routeSession.notice)}</p>` : ""}</section>`;
}
