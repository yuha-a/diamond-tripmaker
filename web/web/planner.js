// Pure local itinerary calculation. Travel slots are planning assumptions unless entered by the user.
const Planner = (() => {
  const min = (t) =>
    typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
      ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
      : null;
  const clock = (value) => {
    const m = Math.round(value);
    return Number.isFinite(m) && m >= 0 && m < 1440
      ? String(Math.floor(m / 60)).padStart(2, "0") +
          ":" +
          String(m % 60).padStart(2, "0")
      : "";
  };
  const dayOK = (d) =>
    typeof d === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    !Number.isNaN(Date.parse(d + "T00:00:00Z")) &&
    new Date(d + "T00:00:00Z").toISOString().slice(0, 10) === d;
  function days(start, end) {
    if (!dayOK(start) || !dayOK(end) || end < start)
      throw Error("旅行期間が正しくありません");
    let a = [];
    for (
      let n = Date.parse(start + "T00:00:00Z"),
        e = Date.parse(end + "T00:00:00Z");
      n <= e;
      n += 86400000
    ) {
      if (a.length >= 365) throw Error("旅行期間は365日以内です");
      a.push(new Date(n).toISOString().slice(0, 10));
    }
    return a;
  }
  function coords(s) {
    if (
      s.lat === undefined ||
      s.lng === undefined ||
      s.lat === "" ||
      s.lng === "" ||
      s.lat === null ||
      s.lng === null
    )
      return null;
    let lat = Number(s.lat),
      lng = Number(s.lng);
    return Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
      ? { lat, lng }
      : null;
  }
  function distance(a, b) {
    const x = coords(a),
      y = coords(b);
    if (!x || !y) return null;
    const rad = (n) => (n * Math.PI) / 180;
    const h =
      Math.sin(rad(y.lat - x.lat) / 2) ** 2 +
      Math.cos(rad(x.lat)) *
        Math.cos(rad(y.lat)) *
        Math.sin(rad(y.lng - x.lng) / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const key = (a, b) => a.id + "__" + b.id;
  function leg(t, a, b, buffer) {
    if (!a) return { minutes: 0, source: "none" };
    const r = t.legs?.[key(a, b)];
    if (
      r &&
      r.minutes !== "" &&
      r.minutes !== null &&
      r.minutes !== undefined &&
      Number.isFinite(Number(r.minutes)) &&
      Number(r.minutes) >= 0 &&
      Number(r.minutes) <= 1439
    )
      return { minutes: Math.round(Number(r.minutes)), source: "recorded" };
    return { minutes: buffer, source: "buffer" };
  }
  function build(t, opt = {}) {
    const calendar = days(t.start, t.end),
      start = min(opt.start || "09:00"),
      end = min(opt.end || "21:00"),
      buffer = Number(opt.buffer ?? 30),
      order = opt.order || "near",
      gap = opt.pace === "relaxed" ? 15 : 0;
    if (start === null || end === null || start >= end)
      throw Error("1日の開始時刻と終了時刻を確認してください");
    if (!Number.isInteger(buffer) || buffer < 0 || buffer > 240)
      throw Error("移動仮枠は0〜240分です");
    const inputs = t.spots.slice(),
      assigned = [],
      pending = [],
      warnings = [],
      todo = [];
    const stay = (s) =>
      Math.max(5, Math.min(720, Math.round(Number(s.stay) || 60)));
    const fixed = inputs.filter((s) => s.fixed),
      free = inputs.filter((s) => !s.fixed);
    for (const s of fixed) {
      if (!calendar.includes(s.wantDay) || min(s.wantTime) === null) {
        pending.push({ id: s.id, reason: "固定予定に日付・時刻が必要です" });
        warnings.push(s.name + "：固定予定の日時を確認してください");
      }
    }
    for (const s of free) {
      if (s.wantDay && !calendar.includes(s.wantDay)) {
        pending.push({ id: s.id, reason: "希望日が旅行期間外" });
        warnings.push(s.name + "：希望日が旅行期間外です");
      } else todo.push(s);
    }
    for (const day of calendar) {
      const anchors = fixed
        .filter((s) => s.wantDay === day && min(s.wantTime) !== null)
        .sort((a, b) => min(a.wantTime) - min(b.wantTime));
      let cursor = start,
        previous = null;
      function fill(limit, next) {
        while (todo.length) {
          const choices = [];
          for (const s of todo) {
            if (s.wantDay && s.wantDay !== day) continue;
            const travel = leg(t, previous, s, buffer),
              earliest = cursor + travel.minutes + (previous ? gap : 0),
              pref = min(s.wantTime);
            // Desired time is soft, date is a hard constraint; place as close to it as feasible.
            const latest =
              limit -
              stay(s) -
              (next ? leg(t, s, next, buffer).minutes + gap : 0);
            if (earliest > latest || earliest >= 1440) continue;
            const at =
              pref === null
                ? earliest
                : Math.max(earliest, Math.min(pref, latest));
            let score =
              (s.wantDay === day ? -10000 : 0) +
              (pref === null ? 0 : Math.abs(at - pref));
            if (order === "near" && previous) {
              const km = distance(previous, s);
              score += km === null ? 200 : Math.min(190, km * 4);
            } else if (order === "near" && next) {
              const km = distance(s, next);
              score += km === null ? 200 : Math.min(190, km * 4);
            }
            score += inputs.indexOf(s) / 1000;
            choices.push({ s, at, score, travel });
          }
          if (!choices.length) break;
          choices.sort((a, b) => a.score - b.score);
          const { s, at, travel } = choices[0];
          todo.splice(todo.indexOf(s), 1);
          assigned.push({
            id: s.id,
            day,
            time: clock(at),
            fixed: false,
            travel: previous ? travel : null,
          });
          cursor = at + stay(s);
          previous = s;
        }
      }
      for (const a of anchors) {
        const at = min(a.wantTime);
        fill(Math.min(end, at), a);
        const l = leg(t, previous, a, buffer);
        if (previous && cursor + l.minutes + (previous ? gap : 0) > at)
          warnings.push(
            day +
              " " +
              a.wantTime +
              " " +
              a.name +
              "：前の予定と移動時間が重複します",
          );
        if (at < start || at + stay(a) > end)
          warnings.push(day + " " + a.name + "：固定予定が1日の計画時間外です");
        assigned.push({
          id: a.id,
          day,
          time: a.wantTime,
          fixed: true,
          travel: previous ? l : null,
        });
        cursor = Math.max(cursor, at + stay(a));
        previous = a;
      }
      fill(end, null);
    }
    for (const s of todo)
      pending.push({
        id: s.id,
        reason:
          "旅行期間内に収まりません。日程・滞在時間・移動枠を調整してください",
      });
    return {
      assigned,
      pending,
      warnings,
      options: {
        start: clock(start),
        end: clock(end),
        buffer,
        order,
        pace: opt.pace || "normal",
      },
    };
  }
  function directions(t, a, b, travelmode = "transit") {
    const location = (s) =>
      coords(s)
        ? coords(s).lat + "," + coords(s).lng
        : [s.name, s.area || t.destination].filter(Boolean).join(", ");
    const u = new URL("https://www.google.com/maps/dir/");
    u.search = new URLSearchParams({
      api: "1",
      origin: location(a),
      destination: location(b),
      travelmode,
    }).toString();
    return u.href;
  }
  function spotSearch(t, s, naver = false) {
    const query = [s.name, s.area || t.destination].filter(Boolean).join(" ");
    return naver
      ? "https://map.naver.com/p/search/" + encodeURIComponent(query)
      : "https://www.google.com/maps/search/?" +
          new URLSearchParams({ api: "1", query }).toString();
  }
  function naver(t, a, b, appname, mode = "public") {
    const x = coords(a),
      y = coords(b);
    if (!x || !y) return null;
    return (
      "nmap://route/" +
      mode +
      "?" +
      new URLSearchParams({
        slat: x.lat,
        slng: x.lng,
        sname: a.name,
        dlat: y.lat,
        dlng: y.lng,
        dname: b.name,
        appname,
      }).toString()
    );
  }
  return {
    min,
    clock,
    dayOK,
    days,
    coords,
    distance,
    key,
    leg,
    build,
    directions,
    spotSearch,
    naver,
  };
})();
if (typeof module !== "undefined") module.exports = Planner;
