// Google Maps JavaScript Routes Library adapter. No REST secret, no stored route response.
const Routes = (() => {
  const USAGE_KEY = "diamond-trip-routes-attempts-v1",
    SETTINGS_KEY = "diamond-trip-routes-limit-v1",
    KEY_NAME = "diamond-trip-routes-browser-key";
  const DEFAULT_LIMIT = 300,
    MAX_LIMIT = 9000,
    DAY = 86400000;
  const validKey = (k) =>
    typeof k === "string" && /^[A-Za-z0-9_-]{20,200}$/.test(k);
  const period = (now = new Date()) => now.toISOString().slice(0, 7); // UTC; app-local counter, not GCP billing
  function limit(storage) {
    const raw = storage.getItem(SETTINGS_KEY);
    if (raw === null) return DEFAULT_LIMIT;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= MAX_LIMIT ? n : DEFAULT_LIMIT;
  }
  function setLimit(storage, n) {
    n = Number(n);
    if (!Number.isInteger(n) || n < 0 || n > MAX_LIMIT)
      throw Error("月間上限は0〜9,000の整数です");
    storage.setItem(SETTINGS_KEY, String(n));
  }
  function usage(storage, now = new Date()) {
    const raw = storage.getItem(USAGE_KEY);
    if (!raw) return 0;
    let x;
    try {
      x = JSON.parse(raw);
    } catch {
      throw Error("利用回数を読み込めません。検索を停止しました");
    }
    if (
      !x ||
      typeof x.period !== "string" ||
      !Number.isInteger(x.count) ||
      x.count < 0
    )
      throw Error("利用回数の形式が不正です。検索を停止しました");
    return x.period === period(now) ? x.count : 0;
  }
  function reserve(storage, now = new Date()) {
    const count = usage(storage, now),
      cap = limit(storage);
    if (count >= cap)
      throw Error(
        "このブラウザの月間検索上限に達しました。外部地図検索をご利用ください",
      );
    storage.setItem(
      USAGE_KEY,
      JSON.stringify({ period: period(now), count: count + 1 }),
    );
    return count + 1;
  }
  function parts(ms, zone) {
    const format = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const p = Object.fromEntries(
      format.formatToParts(ms).map((x) => [x.type, x.value]),
    );
    return {
      day: p.year + "-" + p.month + "-" + p.day,
      time: p.hour + ":" + p.minute,
      seconds: p.second,
    };
  }
  // Resolve a local wall time independently of device zone, including DST gaps/folds.
  function localDate(day, time, zone) {
    if (!Planner.dayOK(day) || Planner.min(time) === null)
      throw Error("検索日と時刻を正しく入力してください");
    const wall = Date.parse(day + "T" + time + ":00Z");
    const candidates = new Set();
    for (const offset of [-36, -24, -12, 0, 12, 24, 36]) {
      const probe = wall + offset * 3600000,
        p = parts(probe, zone),
        shift =
          Date.parse(p.day + "T" + p.time + ":" + p.seconds + "Z") - probe;
      const target = wall - shift,
        actual = parts(target, zone);
      if (actual.day === day && actual.time === time) candidates.add(target);
    }
    if (!candidates.size)
      throw Error(
        "現地の夏時間切替で存在しない時刻です。別の時刻を指定してください",
      );
    if (candidates.size > 1)
      throw Error(
        "現地の夏時間切替で同じ時刻が2回あります。別の時刻を指定してください",
      );
    return new Date([...candidates][0]);
  }
  function shiftWall(day, time, minutes) {
    if (!Planner.dayOK(day) || Planner.min(time) === null)
      throw Error("先に有効な日付・時刻を指定してください");
    let s = new Date(
      Date.parse(day + "T" + time + ":00Z") + minutes * 60000,
    ).toISOString();
    return { day: s.slice(0, 10), time: s.slice(11, 16) };
  }
  function checkWindow(dt, now = Date.now()) {
    const n = dt.getTime();
    if (n < now - 7 * DAY || n > now + 100 * DAY)
      throw Error(
        "Googleの検索可能範囲は現在から7日前〜100日先です。旅程日に未対応の場合は、参考日で検索してください",
      );
  }
  function point(t, s) {
    return (
      Planner.coords(s) ||
      [s.name, s.area, t.destination].filter(Boolean).join(", ")
    );
  }
  function request(t, a, b, query, now = Date.now()) {
    if (!["departure", "arrival"].includes(query.mode))
      throw Error("検索条件が不正です");
    if (!a.name.trim() || !b.name.trim()) throw Error("地点名がありません");
    if (
      (!Planner.coords(a) && !a.area && !t.destination) ||
      (!Planner.coords(b) && !b.area && !t.destination)
    )
      throw Error(
        "旅行先、住所、または座標を入力して検索地点を明確にしてください",
      );
    const date = localDate(query.day, query.time, t.zone);
    checkWindow(date, now);
    return {
      origin: point(t, a),
      destination: point(t, b),
      travelMode: "TRANSIT",
      computeAlternativeRoutes: true,
      [query.mode === "arrival" ? "arrivalTime" : "departureTime"]: date,
      fields: [
        "durationMillis",
        "distanceMeters",
        "legs",
        "localizedValues",
        "travelAdvisory",
      ],
    };
  }
  function mins(ms) {
    return typeof ms === "number" && Number.isFinite(ms) && ms >= 0
      ? Math.ceil(ms / 60000)
      : null;
  }
  function stamp(value) {
    if (!value) return null;
    let n = new Date(value).getTime();
    return Number.isFinite(n) ? n : null;
  }
  function text(v) {
    return typeof v === "string" ? v : "";
  }
  function link(v) {
    try {
      const u = new URL(String(v));
      return /^https?:$/.test(u.protocol) ? u.href : "";
    } catch {
      return "";
    }
  }
  function normalize(route) {
    const steps = (route.legs || [])
      .flatMap((leg) => leg.steps || [])
      .map((s) => {
        const d = s.transitDetails,
          l = d?.transitLine,
          v = l?.vehicle;
        if (d)
          return {
            mode: "TRANSIT",
            line: [text(l?.shortName), text(l?.name)]
              .filter((x, i, a) => x && a.indexOf(x) === i)
              .join(" / "),
            vehicle: text(v?.name) || text(v?.type),
            toward: text(d.headsign),
            trip: text(d.tripShortText),
            from: text(d.departureStop?.name),
            to: text(d.arrivalStop?.name),
            depart: stamp(d.departureTime),
            arrive: stamp(d.arrivalTime),
            stops: Number.isFinite(d.stopCount) ? d.stopCount : null,
            minutes: mins(s.staticDurationMillis ?? s.durationMillis),
            agencies: (l?.agencies || [])
              .map((a) => ({ name: text(a.name), url: link(a.url) }))
              .filter((a) => a.name),
          };
        return {
          mode: text(s.travelMode) || "UNKNOWN",
          minutes: mins(s.staticDurationMillis ?? s.durationMillis),
          distance: Number.isFinite(s.distanceMeters) ? s.distanceMeters : null,
          instructions: text(s.instructions),
        };
      });
    let fare = text(route.localizedValues?.transitFare);
    const m = route.travelAdvisory?.transitFare;
    if (
      !fare &&
      m?.currencyCode &&
      (m.units !== undefined || m.nanos !== undefined)
    ) {
      const amount = Number(m.units || 0) + Number(m.nanos || 0) / 1e9;
      if (Number.isFinite(amount))
        try {
          fare = new Intl.NumberFormat("ja-JP", {
            style: "currency",
            currency: m.currencyCode,
          }).format(amount);
        } catch {}
    }
    const count = steps.filter((s) => s.mode === "TRANSIT").length;
    return {
      minutes: mins(route.durationMillis),
      distance: Number.isFinite(route.distanceMeters)
        ? route.distanceMeters
        : null,
      fare,
      steps,
      transfers: count ? count - 1 : null,
    };
  }
  let loader = null,
    loadedKey = "";
  function getKey() {
    try {
      return sessionStorage.getItem(KEY_NAME) || "";
    } catch {
      return "";
    }
  }
  function saveKey(key) {
    key = key.trim();
    if (key && !validKey(key))
      throw Error("Google Mapsのブラウザ用APIキーを入力してください");
    if (loadedKey && loadedKey !== key)
      throw Error("キー変更はページを再読み込みしてから行ってください");
    if (key) sessionStorage.setItem(KEY_NAME, key);
    else sessionStorage.removeItem(KEY_NAME);
  }
  function supportedHost() {
    return (
      location.protocol === "https:" ||
      (location.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname))
    );
  }
  async function library(key) {
    if (!supportedHost())
      throw Error(
        "API検索はHTTPSの公開ページ、またはlocalhostで開いてください",
      );
    if (!validKey(key))
      throw Error("設定でGoogle Mapsのブラウザ用APIキーを登録してください");
    if (loader && loadedKey !== key)
      throw Error("APIキーを変更する場合はページを再読み込みしてください");
    if (loader) return loader;
    loadedKey = key;
    loader = (async () => {
      if (!globalThis.google?.maps?.importLibrary) {
        await new Promise((resolve, reject) => {
          let done = false;
          const finish = (e) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (e) reject(e);
            else resolve();
          };
          const timer = setTimeout(
            () =>
              finish(
                Error(
                  "Google Mapsの読み込みがタイムアウトしました。通信・API設定を確認してください",
                ),
              ),
            20000,
          );
          globalThis.diamondMapsReady = () => finish();
          globalThis.gm_authFailure = () =>
            finish(
              Error(
                "Google Maps認証エラー：APIキー、許可サイト、請求先を確認してください",
              ),
            );
          const script = document.createElement("script");
          script.async = true;
          script.referrerPolicy = "strict-origin-when-cross-origin";
          const url = new URL("https://maps.googleapis.com/maps/api/js");
          url.search = new URLSearchParams({
            key,
            v: "weekly",
            loading: "async",
            callback: "diamondMapsReady",
            language: "ja",
          }).toString();
          script.src = url.href;
          script.onerror = () =>
            finish(
              Error(
                "Google Maps SDKを読み込めません。通信環境を確認してください",
              ),
            );
          document.head.appendChild(script);
        });
      }
      return await globalThis.google.maps.importLibrary("routes");
    })();
    return loader;
  }
  async function compute(req, storage) {
    // Count attempts, including failed requests; never retry automatically.
    const key = getKey();
    if (!validKey(key)) throw Error("設定でAPIキーを登録してください");
    if (!supportedHost())
      throw Error("API検索はHTTPSまたはlocalhostで利用してください");
    if (usage(storage) >= limit(storage))
      throw Error("このブラウザの月間検索上限に達しました");
    const { Route } = await library(key);
    reserve(storage);
    const response = await Route.computeRoutes(req);
    return (response.routes || []).map(normalize);
  }
  return {
    DEFAULT_LIMIT,
    MAX_LIMIT,
    period,
    limit,
    setLimit,
    usage,
    reserve,
    localDate,
    shiftWall,
    checkWindow,
    point,
    request,
    normalize,
    parts,
    getKey,
    saveKey,
    supportedHost,
    compute,
  };
})();
if (typeof module !== "undefined") module.exports = Routes;
