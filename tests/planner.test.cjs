const assert = require("node:assert/strict"),
  Planner = require("../web/planner.js");
const mk = (id, opts = {}) => ({
  id,
  name: id,
  stay: 60,
  wantDay: "",
  wantTime: "",
  fixed: false,
  ...opts,
});
const trip = (spots, legs = {}) => ({
  start: "2027-05-27",
  end: "2027-05-28",
  destination: "Budapest, Hungary",
  spots,
  legs,
});
const opt = { start: "09:00", end: "18:00", buffer: 30, order: "near" };
let t = trip([
  mk("A"),
  mk("B", { wantDay: "2027-05-27", wantTime: "14:00", fixed: true }),
  mk("C", { wantDay: "2027-05-28" }),
  mk("D", { wantTime: "11:00" }),
]);
let p = Planner.build(t, opt);
assert.equal(p.assigned.length, 4);
assert.equal(p.assigned.find((x) => x.id === "B").time, "14:00");
assert.equal(p.assigned.find((x) => x.id === "C").day, "2027-05-28");
assert.equal(t.spots[0].wantTime, "");
assert.equal(p.pending.length, 0);
t = trip([
  mk("A", { wantDay: "2027-05-27", wantTime: "10:00", fixed: true }),
  mk("B", { wantDay: "2027-05-27", wantTime: "10:30", fixed: true }),
]);
p = Planner.build(t, opt);
assert.equal(p.assigned[0].time, "10:00");
assert.equal(p.assigned[1].time, "10:30");
assert(p.warnings.some((w) => w.includes("重複")));
t = trip(
  [
    mk("A", {
      wantDay: "2027-05-27",
      wantTime: "09:00",
      fixed: true,
      stay: 60,
    }),
    mk("B", { wantDay: "2027-05-27", stay: 60 }),
  ],
  { A__B: { minutes: 45 } },
);
p = Planner.build(t, opt);
assert.equal(p.assigned[1].time, "10:45");
assert.equal(p.assigned[1].travel.source, "recorded");
p = Planner.build(
  trip([mk("long", { stay: 720, wantDay: "2027-05-27" })]),
  opt,
);
assert.equal(p.pending.length, 1);
p = Planner.build(trip([mk("invalid", { fixed: true })]), opt);
assert.equal(p.pending.length, 1);
const a = mk("A", { name: "Central & Station" }),
  b = mk("B", { name: "Museum" });
let u = new URL(Planner.directions(trip([]), a, b));
assert.equal(
  u.searchParams.get("origin"),
  "Central & Station, Budapest, Hungary",
);
assert.equal(u.searchParams.get("destination"), "Museum, Budapest, Hungary");
assert.equal(u.searchParams.get("travelmode"), "transit");
assert.equal(Planner.naver(trip([]), a, b, "https://example.com"), null);
assert(
  Planner.naver(
    trip([]),
    { ...a, lat: 37.5, lng: 127 },
    { ...b, lat: 37.6, lng: 127.1 },
    "https://example.com",
  ).startsWith("nmap://route/public?"),
);
assert(
  Planner.distance({ ...a, lat: 0, lng: 0 }, { ...b, lat: 0, lng: 1 }) > 100,
);
console.log(
  "PASS: optional date/time, fixed anchors, overlap warnings, date preference, stored route duration, capacity, transit links, NAVER coordinates.",
);
