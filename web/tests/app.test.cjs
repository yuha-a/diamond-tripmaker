const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  { webcrypto } = require("node:crypto"),
  path = require("node:path");
const nodes = new Map(),
  store = new Map();
const el = (id) => {
  if (!nodes.has(id))
    nodes.set(id, { innerHTML: "", textContent: "", addEventListener() {} });
  return nodes.get(id);
};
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
  confirm: () => true,
  alert: (m) => {
    throw Error(m);
  },
  document: { getElementById: el, createElement: () => el("node") },
  localStorage: {
    getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, v),
  },
};
vm.createContext(ctx);
const run = (code) => vm.runInContext(code, ctx);
for (let f of ["planner.js", "photos.js", "routes.js", "route-ui.js", "app.js"])
  run(fs.readFileSync(path.join(__dirname, "../web", f), "utf8"));
assert(el("app").innerHTML.includes("次の旅行"));
run(
  'loadedSample(); proposal=Planner.build(trip(),{start:"09:00",end:"21:00",buffer:30}); applyPlan()',
);
assert(el("app").innerHTML.includes("公共交通"));
assert(el("app").innerHTML.includes("計画仮枠"));
assert(!el("app").innerHTML.includes("約25分"));
run(
  `let rows=trip().plan.assigned;let i=rows.findIndex((x,j)=>j>0&&x.day===rows[j-1].day);let key=Planner.key(getSpot(trip(),rows[i-1].id),getSpot(trip(),rows[i].id));trip().legs[key]={minutes:42,mode:'transit',line:'テスト路線',fromStop:'A駅',toStop:'B駅',transfer:'X駅',depart:'09:15',arrive:'09:57'};save()`,
);
assert(el("app").innerHTML.includes("テスト路線"));
assert(el("app").innerHTML.includes("42分（登録済み）"));
run(
  "data=normalizeBackup(JSON.parse(localStorage.getItem(LOCAL_KEY)));detail=true;render()",
);
assert(el("app").innerHTML.includes("テスト路線"));
run(
  `let old=normalizeBackup({trips:[{name:'古い旅行',start:'2027-05-27',end:'2027-05-28',spots:[{name:'ホテル',day:'2027-05-27',time:'14:00',fixed:true,route:'電車 · 約25分'}],expenses:[],reservations:[]}]});if(old.trips[0].plan.assigned[0].time!=='14:00'||Object.keys(old.trips[0].legs).length)throw Error('old import')`,
);
console.log(
  "PASS: local boot, sample, plan preview/apply, route rendering, local persistence, legacy import without false transport.",
);
