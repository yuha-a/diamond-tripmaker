const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  { webcrypto } = require("node:crypto"),
  path = require("node:path");
const nodes = new Map(),
  store = new Map(),
  session = new Map();
let calls = 0,
  lastReq;
const el = (id) => {
  if (!nodes.has(id))
    nodes.set(id, { innerHTML: "", textContent: "", addEventListener() {} });
  return nodes.get(id);
};
const storage = (m) => ({
  getItem: (k) => m.get(k) ?? null,
  setItem: (k, v) => m.set(k, v),
  removeItem: (k) => m.delete(k),
});
const ctx = {
  console,
  crypto: webcrypto,
  Date,
  Intl,
  URL,
  URLSearchParams,
  Blob,
  location: {
    protocol: "https:",
    hostname: "example.test",
    href: "https://example.test",
  },
  setTimeout,
  clearTimeout,
  confirm: () => true,
  alert: (m) => {
    throw Error(m);
  },
  localStorage: storage(store),
  sessionStorage: storage(session),
};
ctx.document = {
  getElementById: el,
  createElement: () => el("node"),
  head: {
    appendChild(script) {
      assert.equal(new URL(script.src).origin, "https://maps.googleapis.com");
      ctx.google = {
        maps: {
          importLibrary: async (name) => {
            assert.equal(name, "routes");
            return {
              Route: {
                computeRoutes: async (req) => {
                  calls++;
                  lastReq = req;
                  const start = req.departureTime || req.arrivalTime;
                  return {
                    routes: [
                      {
                        durationMillis: 40 * 60000,
                        localizedValues: { transitFare: "350 Ft" },
                        legs: [
                          {
                            steps: [
                              {
                                travelMode: "WALKING",
                                staticDurationMillis: 180000,
                                distanceMeters: 300,
                              },
                              {
                                travelMode: "TRANSIT",
                                transitDetails: {
                                  departureTime: new Date(+start + 180000),
                                  arrivalTime: new Date(+start + 2100000),
                                  departureStop: { name: "テスト乗車駅" },
                                  arrivalStop: { name: "テスト降車駅" },
                                  transitLine: {
                                    shortName: "M2",
                                    name: "<script>Test</script>",
                                    vehicle: { name: "地下鉄" },
                                    agencies: [
                                      { name: "BKK", url: "https://bkk.hu/" },
                                    ],
                                  },
                                },
                              },
                            ],
                          },
                        ],
                      },
                      { durationMillis: 50 * 60000, legs: [] },
                    ],
                  };
                },
              },
            };
          },
        },
      };
      ctx.diamondMapsReady();
    },
  },
};
vm.createContext(ctx);
const run = (code) => vm.runInContext(code, ctx);
for (let f of ["planner.js", "photos.js", "routes.js", "route-ui.js", "app.js"])
  run(fs.readFileSync(path.join(__dirname, "../web", f), "utf8"));
(async () => {
  run(`Routes.saveKey('AIzaTESTKEY_012345678901234567890'); Routes.setLimit(localStorage,3);
 let d=new Date(Date.now()+86400000).toISOString().slice(0,10);
 data=normalizeBackup({schema:2,trips:[{name:'Test trip',destination:'Budapest, Hungary',zone:'Europe/Budapest',start:d,end:d,spots:[{id:'a',name:'A',stay:15},{id:'b',name:'B',stay:15},{id:'c',name:'C',stay:15}]}]});
 detail=true;tab='旅行';proposal=Planner.build(trip(),{start:'09:00',end:'21:00',buffer:30,order:'registration'});applyPlan()`);
  assert.equal(calls, 0);
  assert(el("app").innerHTML.includes("未取得の全区間を検索"));
  await run("searchRoute('a__b')");
  assert.equal(calls, 1);
  assert.equal(lastReq.travelMode, "TRANSIT");
  assert(el("app").innerHTML.includes("テスト乗車駅"));
  assert(el("app").innerHTML.includes("350 Ft"));
  assert(el("app").innerHTML.includes("候補 2"));
  assert(el("app").innerHTML.includes("移動枠（30分）を超えています"));
  assert(el("app").innerHTML.includes("&lt;script&gt;Test&lt;/script&gt;"));
  assert(!el("app").innerHTML.includes("<script>Test</script>"));
  const before = lastReq.departureTime.getTime();
  run("changeRouteTime('a__b',15)");
  assert.equal(calls, 1);
  assert(!el("app").innerHTML.includes("テスト乗車駅"));
  await run("searchRoute('a__b')");
  assert.equal(calls, 2);
  assert.equal(lastReq.departureTime.getTime(), before + 900000);
  await run("searchAllRoutes()");
  assert.equal(calls, 3);
  assert(el("app").innerHTML.includes("一括検索終了"));
  await run("searchRoute('a__b')");
  assert.equal(calls, 3);
  assert(el("app").innerHTML.includes("月間検索上限に達しました"));
  assert(
    ![...store.values()].some(
      (x) => x.includes("テスト乗車駅") || x.includes("AIzaTESTKEY"),
    ),
  );
  run(
    "data=normalizeBackup(JSON.parse(localStorage.getItem(LOCAL_KEY)));render()",
  );
  assert(!el("app").innerHTML.includes("テスト乗車駅"));
  assert.equal(run("Routes.usage(localStorage)"), 3);
  console.log(
    "PASS: mocked SDK load, search, alternatives, time changes, bulk, limit, no key/response in backup, escaped route text.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
