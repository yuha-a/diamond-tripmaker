const assert = require("node:assert/strict");
global.Planner = require("../web/planner.js");
const Routes = require("../web/routes.js");
const store = new Map(),
  storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
assert.equal(
  Routes.localDate("2027-05-29", "09:30", "Europe/Budapest").toISOString(),
  "2027-05-29T07:30:00.000Z",
);
assert.equal(
  Routes.localDate("2027-01-10", "09:30", "Europe/Budapest").toISOString(),
  "2027-01-10T08:30:00.000Z",
);
assert.equal(
  Routes.localDate("2027-01-10", "09:30", "Asia/Seoul").toISOString(),
  "2027-01-10T00:30:00.000Z",
);
assert.throws(
  () => Routes.localDate("2027-03-28", "02:30", "Europe/Budapest"),
  /存在しない/,
);
assert.throws(
  () => Routes.localDate("2027-10-31", "02:30", "Europe/Budapest"),
  /2回/,
);
assert.deepEqual(Routes.shiftWall("2027-01-01", "00:00", -15), {
  day: "2026-12-31",
  time: "23:45",
});
const now = new Date("2026-12-25T00:00:00Z");
const trip = { zone: "Asia/Tokyo", destination: "Tokyo, Japan" },
  a = { name: "A", lat: 35, lng: 139 },
  b = { name: "B", area: "Shibuya" };
const request = Routes.request(
  trip,
  a,
  b,
  { day: "2026-12-26", time: "09:00", mode: "departure" },
  +now,
);
assert.equal(request.departureTime.toISOString(), "2026-12-26T00:00:00.000Z");
assert.deepEqual(request.origin, { lat: 35, lng: 139 });
assert.equal(request.destination, "B, Shibuya, Tokyo, Japan");
assert.equal(request.travelMode, "TRANSIT");
assert.equal(request.computeAlternativeRoutes, true);
assert(!("arrivalTime" in request));
assert(!("routingPreference" in request));
assert.equal(
  Routes.request(
    trip,
    a,
    b,
    { day: "2026-12-26", time: "11:00", mode: "arrival" },
    +now,
  ).arrivalTime.toISOString(),
  "2026-12-26T02:00:00.000Z",
);
assert.throws(
  () =>
    Routes.request(
      trip,
      a,
      b,
      { day: "2027-05-27", time: "10:00", mode: "departure" },
      +now,
    ),
  /100日先/,
);
assert.equal(Routes.limit(storage), 300);
Routes.setLimit(storage, 2);
assert.equal(Routes.reserve(storage, now), 1);
assert.equal(Routes.reserve(storage, now), 2);
assert.throws(() => Routes.reserve(storage, now), /上限/);
assert.equal(Routes.usage(storage, new Date("2027-01-01Z")), 0);
Routes.setLimit(storage, 0);
assert.throws(() => Routes.reserve(storage, now), /上限/);
assert.throws(() => Routes.setLimit(storage, 9001), /上限/);
const route = Routes.normalize({
  durationMillis: 2100000,
  distanceMeters: 6900,
  localizedValues: { transitFare: "350 Ft" },
  legs: [
    {
      steps: [
        {
          travelMode: "WALKING",
          staticDurationMillis: 180000,
          distanceMeters: 150,
        },
        {
          travelMode: "TRANSIT",
          transitDetails: {
            departureStop: { name: "A駅" },
            arrivalStop: { name: "B駅" },
            departureTime: new Date("2026-12-25T10:00Z"),
            arrivalTime: new Date("2026-12-25T10:15Z"),
            transitLine: {
              shortName: "M2",
              name: "Metro",
              vehicle: { name: "地下鉄" },
              agencies: [{ name: "BKK", url: new URL("https://bkk.hu") }],
            },
            stopCount: 4,
          },
        },
        {
          travelMode: "TRANSIT",
          transitDetails: {
            transitLine: { shortName: "7", vehicle: { name: "バス" } },
            departureStop: { name: "B駅" },
          },
        },
      ],
    },
  ],
});
assert.equal(route.minutes, 35);
assert.equal(route.fare, "350 Ft");
assert.equal(route.transfers, 1);
assert.equal(route.steps[0].minutes, 3);
assert.equal(route.steps[1].line, "M2 / Metro");
assert.equal(route.steps[1].depart, Date.parse("2026-12-25T10:00Z"));
assert.equal(route.steps[1].agencies[0].url, "https://bkk.hu/");
assert.equal(route.steps[2].arrive, null);
assert.equal(Routes.normalize({ legs: [] }).fare, "");
assert.equal(Routes.normalize({ legs: [] }).minutes, null);
console.log(
  "PASS: DST/zone conversion, time window, request schema, quota, transit data and missing-field handling.",
);
