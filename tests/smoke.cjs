const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict"),
  { webcrypto } = require("node:crypto");
const nodes = new Map(),
  storage = new Map();
function el(id) {
  if (!nodes.has(id))
    nodes.set(id, {
      innerHTML: "",
      textContent: "",
      hidden: false,
      open: false,
      addEventListener() {},
      append() {},
      click() {},
      close() {
        this.open = false;
      },
      showModal() {
        this.open = true;
      },
    });
  return nodes.get(id);
}
const ctx = {
  console,
  crypto: webcrypto,
  TextEncoder,
  Uint8Array,
  atob,
  btoa,
  Blob,
  setTimeout,
  clearTimeout,
  structuredClone,
  Intl,
  confirm: () => true,
  alert: (msg) => {
    throw Error(msg);
  },
  document: { getElementById: el, createElement: () => el("new") },
  localStorage: {
    getItem: (k) => storage.get(k) || null,
    setItem: (k, v) => storage.set(k, v),
  },
  window: { addEventListener() {} },
  FileReader: class {
    async readAsDataURL(b) {
      this.result =
        "data:" +
        b.type +
        ";base64," +
        Buffer.from(await b.arrayBuffer()).toString("base64");
      this.onload();
    }
  },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("public/app.js", "utf8"), ctx);
vm.runInContext(
  fs
    .readFileSync("public/firebase-sync.js", "utf8")
    .replace(/boot\(\);\s*$/, ""),
  ctx,
);
(async () => {
  const test = async (code) => vm.runInContext(code, ctx);
  await test(
    "localPreview(); if(mode!=='local'||!data.trips[0].name.includes('Budapest'))throw Error('local preview'); detail=true; render()",
  );
  assert(el("app").innerHTML.includes("空港"));
  await test(
    "data.trips[0].coverPhoto='https://example.test/test.jpg';save();if(!localStorage.getItem(LOCAL_KEY))throw Error('local save');leave()",
  );
  assert.equal(el("workspace").hidden, true);
  await test(`
const memory=new Map(), photos=new Map();
const mockU={signOut:async()=>cloud.changeUser(null)};
const mockD={
  doc:(_, ...parts)=>parts.join('/'), serverTimestamp:()=>1,
  getDocFromServer:async(k)=>({exists:()=>memory.has(k),data:()=>structuredClone(memory.get(k))}),
  runTransaction:async(_,fn)=>{const changes=[];await fn({get:mockD.getDocFromServer,set:(k,v)=>changes.push([k,structuredClone(v)]),delete:k=>changes.push([k])});for(const [k,v]of changes){if(v===undefined)memory.delete(k);else memory.set(k,v)}}
};
const mockS={ref:(_,path)=>path,uploadBytes:async(path,arr,meta)=>photos.set(path,new Blob([arr],{type:meta.contentType})),getBlob:async path=>photos.get(path)};
cloud=new CloudSync(mockU,mockD,mockS,{},{},{},{});
(async()=>{
  await cloud.changeUser({uid:'a',email:'a@example.test'});
  if(mode!=='cloud'||data.trips.length)throw Error('new account is not empty');
  data.trips=sampleData().trips;
  data.trips[0].spots[0].photo='data:image/jpeg;base64,AQIDBA==';
  save(); await cloud.running;
  if(cloud.dirty||cloud.revision!==1||photos.size!==1)throw Error('cloud save failed: '+$('syncStatus').textContent);
  if(![...memory.values()].some(v=>v.trip?.spots[0].photo.startsWith('storage:')))throw Error('photo not converted');
  const ownerId=data.trips[0].id;
  await cloud.logout(); if(mode!=='locked'||data.trips.length)throw Error('logout data retention');
  await cloud.changeUser({uid:'b',email:'b@example.test'});
  if(data.trips.length)throw Error('account separation');
  await cloud.changeUser({uid:'a',email:'a@example.test'});
  if(data.trips[0].id!==ownerId||data.trips[0].spots[0].photo!=='data:image/jpeg;base64,AQIDBA==')throw Error('cloud load / rehydrate');
  let old=JSON.stringify(sampleData()); readImported(old); await cloud.running;
  if(data.trips.length!==2||data.trips[0].id===data.trips[1].id)throw Error('import');
  // check cloud copy gets a new ID
  duplicateTrip(); await cloud.running;
  if(data.trips.length!==3||new Set(data.trips.map(t=>t.id)).size!==3)throw Error('duplicate');
  const m=memory.get('users/a/private/state');m.revision++;
  data.trips[0].name='conflicting update';save();await cloud.running;
  if(!cloud.reloadRequired||!cloud.dirty)throw Error('conflict undetected');
  await cloud.reload();
  if(data.trips[0].name==='conflicting update'||cloud.dirty)throw Error('reload did not recover');
  data.selected=0;deleteTrip();await cloud.running;
  if(memory.has('users/a/trips/'+ownerId)||data.trips.length!==2)throw Error('delete');
  console.log('PASS: startup/local save, cloud login/load/save, photo conversion and rehydrate, logout, account B isolation, import/duplicate/delete, revision conflict/reload (mock Firebase).');
})()
`);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
