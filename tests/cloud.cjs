// Exercise the actual save controller against an isolated Firestore transaction adapter.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const moduleSource = html.split('<script type="module">')[1].split('</script>')[0];
const records = new Map(), auth = {}, db = {}, dialog = {open:false, close(){this.open=false;}};
let authChanged;
const snap = key => ({data:() => records.get(key)});
const env = {
  initializeApp(){}, getAuth:()=>auth, getFirestore:()=>db,
  onAuthStateChanged(_, cb){authChanged=cb;},
  doc:(_, collection, id) => collection + '/' + id,
  getDocFromServer: async key => snap(key),
  runTransaction:async (_, cb) => cb({
    get:async key => snap(key),
    set(key, fields, options){
      assert.equal(options.merge, true);
      records.set(key, {...records.get(key), ...structuredClone(fields)});
    }
  }),
  $:()=>dialog, show(){dialog.open=true;}, hud(){}, hint(){},
  fresh:()=>({coins:150}), localStorage:{getItem:()=>null},
  locked:false, s:{}, uid:null, dirty:false, setTimeout
};
env.window=env;
vm.runInNewContext(moduleSource.replace(/^import .*;$/gm,''),env);
const settled=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  const key='players/test';
  records.set(key,{legacy:'keep',whRevision:4,wildHeritage:{coins:99}});
  auth.currentUser={uid:'test'};
  await authChanged(auth.currentUser);
  assert.equal(env.s.coins,99);
  env.s.coins=94;
  env.cloud(); await settled();
  assert.equal(records.get(key).whRevision,5);
  assert.equal(records.get(key).legacy,'keep');
  assert.equal(records.get(key).wildHeritage.coins,94);
  records.set(key,{...records.get(key),whRevision:6,wildHeritage:{coins:87}});
  env.s.coins=92; env.cloud(); await settled();
  assert.equal(env.locked,true);
  assert.equal(records.get(key).wildHeritage.coins,87);
  env.reloadFarm(); await settled();
  assert.equal(env.locked,false);
  assert.equal(env.s.coins,87);
  await authChanged(null); await authChanged(auth.currentUser);
  assert.equal(env.s.coins,87);
  console.log('PASS: save, conflict recovery, sign-out and reload in isolated storage');
})().catch(err=>{console.error(err);process.exitCode=1;});
