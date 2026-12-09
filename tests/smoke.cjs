// Dependency-free smoke checks for the inline game script.
// Canvas and the DOM are simulated; this does not replace a real browser or Firebase test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)];
const source = scripts[0][1];
const noop = () => {};
const gradient = { addColorStop: noop };
const drawing = () => new Proxy({}, {
  get(target, name) {
    if (name === 'createLinearGradient' || name === 'createRadialGradient') return () => gradient;
    return target[name] ?? noop;
  }
});
const elements = new Map();
function element(id) {
  if (!elements.has(id)) {
    const attrs = new Map(), context = drawing(), handlers = new Map();
    elements.set(id, {
      style: { setProperty: noop }, width: id === 'miniMap' ? 240 : 0, height: 240,
      hidden: id === 'mapPanel', open: false, offsetHeight: 100, textContent: '',
      setPointerCapture: noop, getContext: () => context,
      showModal() { this.open = true; }, close() { this.open = false; },
      querySelector: () => ({ insertAdjacentHTML: noop }),
      setAttribute: (name, value) => attrs.set(name, value),
      getAttribute: name => attrs.get(name),
      addEventListener: (name, handler) => handlers.set(name, handler),
      dispatch: (name, event) => handlers.get(name)?.(event),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 240, height: 240 })
    });
  }
  return elements.get(id);
}
const data = new Map();
let frameCallback, canvasCounter = 0;
const context = vm.createContext({
  document: { getElementById: element, createElement: () => element('generated-' + (++canvasCounter)),
    querySelector: element, documentElement: element('root'), hidden: false, addEventListener: noop },
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, URLSearchParams,
  addEventListener: noop, requestAnimationFrame: callback => { frameCallback = callback; },
  localStorage: { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) },
  Image: class { constructor() { this.complete = true; this.naturalWidth = this.naturalHeight = 64; } },
  setTimeout: noop, setInterval: noop, clearInterval: noop, console
});
context.window = context;
const run = code => vm.runInContext(code, context);
run(source);
frameCallback(100);
assert.equal(run('lastFrame'), 100);
assert.equal(run('s.coins'), 150);
// All referenced, preloaded CC0 sprite files exist.
for (const image of Object.values(run('farmImages'))) assert.ok(fs.existsSync(path.join(root, image.src)), image.src);
assert.match(fs.readFileSync(path.join(root, 'assets/kenney-farm/License.txt'), 'utf8'), /CC0/);
// Opening the map, clicking and the station shortcut centre the requested tile.
element('mapToggle').onclick();
assert.equal(element('mapPanel').hidden, false);
element('miniMap').dispatch('click', { clientX: 180, clientY: 120 });
assert.equal(run('cx'), run('-iso(62,30)[0]*scale'));
assert.equal(run('cy'), run('-iso(62,30)[1]*scale'));
frameCallback(200);
assert.notEqual(run('mapCamera'), '');
run('focusTile(35,18)');
assert.ok(Math.abs(run('cx')-run('-iso(35,18)[0]*scale'))<1e-8);
element('mapClose').onclick();
assert.equal(element('mapPanel').hidden, true);
// Create, plant, harvest and sell a crop.
run(`let testPlot; for(let y=24;y<44&&!testPlot;y++)for(let x=24;x<44&&!testPlot;x++)if(!obj(x,y)&&!terrain(x,y)&&!s.plots[key(x,y)]&&!yardSite(x,y))testPlot=[x,y]; mode='plot';clickTile(...testPlot); mode='use';plant(...testPlot,'wheat');`);
assert.equal(run('s.seeds.wheat'), 7);
run('s.plots[key(...testPlot)].end=Date.now()-1;clickTile(...testPlot);sell("wheat")');
assert.equal(run('s.coins'), 162);
assert.equal(run('s.harvest'), 1);
// No new construction on tracks. Legacy objects on terrain remain accessible.
run("mode='plot';clickTile(38,21)");
assert.equal(run("s.plots['38,21']"), undefined);
run("mode='use';s.plots['29,29']={crop:'wheat',end:Date.now()-1};clickTile(29,29)");
assert.equal(run('s.harvest'), 2);
run("s.buildings={'29,31':{type:'coop',end:0}};clickTile(29,31)");
assert.match(element('dlg').innerHTML, /Курятник/);
run("s.stock.wheat=2;produce('29,31');s.buildings['29,31'].end=Date.now()-1;collectProduct('29,31')");
assert.equal(run('s.stock.egg'), 2);
assert.equal(run('s.stock.wheat'), 0);
assert.equal(JSON.parse(data.get('wildHeritage1')).stock.egg, 2);
run("cancelPlacement();setQuality('low')");
frameCallback(300);
assert.equal(element('workMode').getAttribute('aria-pressed'), 'true');
assert.equal(run('pixelRatio'), .85);
run("setQuality('high');focusTile(60,40)");
frameCallback(400);
assert.ok(run('Number.isFinite(cx)&&Number.isFinite(cy)'));
// The desktop toolbelt supports both selected seed and bulk work without spending twice.
run("s=fresh();hud();");
assert.equal(run("clearedForCampaign()"), 0);
assert.equal(run("chapterProgress(0)[0]"), 0);
assert.equal(run("level()"), 1);
run("s.xp=xpForLevel(3)");
assert.equal(run("level()"), 3);
run("selectSeed('wheat');clickTile(31,33)");
assert.equal(run("s.plots['31,33'].crop"), 'wheat');
assert.equal(run("s.seeds.wheat"), 7);
run("cancelPlacement();bulkSow('wheat')");
assert.equal(run("s.seeds.wheat"), 0);
assert.equal(run("cropCounts().growing"), 8);
run("for(const p of Object.values(s.plots))if(p.crop)p.end=Date.now()-1;harvestReady()");
assert.equal(run("s.stock.wheat"), 8);
assert.equal(run("s.harvest"), 8);
run("s.buildings={'30,28':{type:'coop',end:Date.now()-1},'31,28':{type:'mill',end:Date.now()+10000}};collectAllProducts()");
assert.equal(run("s.stock.egg"), 2);
assert.equal(run("s.produced"), 1);
assert.equal(run("factoryCounts().growing"), 1);
run("sellGood('egg');sellGood('egg')");
assert.equal(run("chapters[3][2]()"), true);
run("collectAllProducts()");
assert.equal(run("s.produced"), 1);
assert.equal(run("JSON.parse(localStorage.getItem('wildHeritage1')).produced"), 1);
run("locked=true;bulkSow('wheat');collectAllProducts()");
assert.equal(run("s.produced"), 1);
run("locked=false;productionBoard()");
assert.match(element('dlg').innerHTML, /Мастерские усадьбы/);
// The four uploaded CC0 atlases are present and each packed rectangle is within bounds.
const atlasMeta=run('frontierRects'), atlasSizes=run('frontierSizes');
assert.equal(Object.keys(atlasMeta).length,65);
for(const [name,[group,x,y,w,h,ax,ay,pxm]] of Object.entries(atlasMeta)){
  assert.ok(fs.existsSync(path.join(root,'assets/estate/frontier-'+group+'.webp')),group);
  assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=atlasSizes[group][0]&&y+h<=atlasSizes[group][1]&&pxm>0,name);
}
assert.match(fs.readFileSync(path.join(root,'assets/estate/frontier-licenses.txt'),'utf8'), /CC0/);
assert.match(run("modelPicture('Station_Building')"), /frontier-rail.webp/);
assert.match(run("itemPicture('carrot')"), /frontier-food.webp/);
assert.match(run("modelPicture(modelForFacility.saw)"), /frontier-town.webp/);
assert.equal(run("Boolean(yardSite(49,62))"), false);
run("s.zones.town=true;showTown()");
assert.equal(run("yardSite(49,62)[0]"),'Inn');
assert.equal(run("terrain(50,64)"),'road');
run("s.plots['50,64']={};");
assert.notEqual(run("terrain(50,64)"),'road');
run("delete s.plots['50,64']");
run("s.plots['49,62']={};");
assert.equal(run("Boolean(yardSite(49,62))"), false);
run("delete s.plots['49,62'];s.rail=1;focusTile(35,21);draw()");
assert.ok(run("spriteHits.some(h=>h.pack==='rail')"));
run("s.rail=0;focusTile(30,30);draw()");
assert.ok(run("trainFrame204.size>0"));
assert.ok(run("spriteHits.some(h=>h.pack==='town')"));
console.log('PASS: desktop seed tool, bulk sow/harvest, production dashboard, eligibility and persistence');
console.log('PASS: game startup, drawing calls, CC0 assets, minimap, crop cycle, legacy objects, production, local saves and quality settings');
run("s=fresh();hud();s.coins=1000;s.wood=50;s.stone=50;let target205;for(let y=24;y<44&&!target205;y++)for(let x=24;x<44&&!target205;x++)if(free205(x,y))target205=[x,y];chooseDecor205('pond');clickTile(...target205)");
assert.equal(run("s.decorations[key(...target205)].type"),'pond');
run("cancelPlacement();restore205('26,29')");
assert.equal(run("s.estateObjects['26,29'].stage"),1);
run("move205('estateObjects','26,29');let next205;for(let y=24;y<44&&!next205;y++)for(let x=24;x<44&&!next205;x++)if(free205(x,y))next205=[x,y];clickTile(...next205)");
assert.equal(run("s.estateObjects[key(...next205)].stage"),1);
assert.equal(run("s.estateObjects['26,29']"),undefined);
assert.equal(run("obj(30,30)"),'house');
assert.equal(run("zone(15,-10).id"),'highlands');
assert.equal(run("cachedTileIndex(MIN,MIN)"),0);
assert.equal(run("cachedTileIndex(MAX-1,MAX-1)"),128*128-1);
run("scale=.01;cx=99999;cy=-99999;boundCamera()");
assert.ok(run("(()=>{const m=ww/(2*W*scale)+hh/(2*H*scale),x=-cx/(W*scale)-cy/(H*scale),y=cx/(W*scale)-cy/(H*scale);return x-m>=MIN-.500001&&y-m>=MIN-.500001&&x+m<=MAX-.499999&&y+m<=MAX-.499999})()"));
console.log('PASS: estate restoration, movable structures, ponds, fixed estate, extended regions and strict camera bounds');
run("s=fresh();hud();let dest206;for(let y=24;y<44&&!dest206;y++)for(let x=24;x<44&&!dest206;x++)if(free205(x,y))dest206=[x,y];s.buildings['36,32']={type:'coop',rank:2,end:123456};inspect206(owned206(36,32));");
assert.match(element('inspector206').innerHTML,/уровень 2/);
assert.equal(run("relocate206(selected206,...dest206)"),true);
assert.equal(run("buildings()[key(...dest206)].end"),123456);
assert.equal(run("buildings()[key(...dest206)].rank"),2);
assert.equal(run("relocate206(selected206,30,30)"),false);
run("closeInspector206();orders()");
assert.match(element('dlg').innerHTML,/Заявка № 1/);
console.log('PASS: context inspector, direct move preserves active production, fixed manor, graphical orders');
run("s=fresh();hud();s.xp=xpForLevel(25);s.coins=10000;s.wood=1000;s.stone=1000;s.claimed.crop=true;let parcel207=parcels207.find(p=>p.id==='forest'&&!p.special),neighbor207=parcels207.find(p=>p.id==='forest'&&p.parcel!==parcel207.parcel);");
assert.equal(run("openZone(parcel207)"),false);
run("purchase207(parcel207.parcel)");
assert.equal(run("openZone(zone(parcel207.x,parcel207.y))"),true);
assert.equal(run("openZone(neighbor207)"),false);
const money207=run("s.coins");run("purchase207(parcel207.parcel)");assert.equal(run("s.coins"),money207);
run("let pier207=parcels207.find(p=>p.special==='pier');purchase207(pier207.parcel);work207(pier207.parcel);s.specialHarvest[pier207.parcel].end=Date.now()-1;work207(pier207.parcel)");
assert.equal(run("s.stock.fish"),3);
run("newspaper207();buyWholesale207('fish',5)");
assert.equal(run("s.stock.fish"),8);
assert.match(element('dlg').innerHTML,/На складе/);
assert.match(element('dlg').innerHTML,/Рыба/);
run("s.zones.forest=true");assert.equal(run("openZone(neighbor207)"),true);
console.log('PASS: independent land purchases, no double spending, pier fishing, wholesale inventory, legacy land ownership');
assert.equal(run("dailyStatus208(null,100).slot"),1);
assert.equal(run("dailyStatus208({day:100,streak:1},100).ready"),false);
assert.equal(run("dailyStatus208({day:100,streak:1},101).slot"),2);
assert.equal(run("dailyStatus208({day:100,streak:5},102).slot"),1);
assert.equal(run("dailyStatus208({day:100,streak:7},101).slot"),1);
assert.equal(run("dailyStatus208({day:100,streak:7},99).ready"),false);
run("s=fresh();hud();grantDaily208()");assert.equal(run("s.coins"),175);
run("grantDaily208()");assert.equal(run("s.coins"),175);
run("s.dailyLogin={day:dailyDay208()-1,streak:1};grantDaily208()");assert.equal(run("s.wood"),8);
run("s.dailyLogin={day:dailyDay208()-2,streak:4};grantDaily208()");assert.equal(run("s.coins"),200);assert.equal(run("s.dailyLogin.streak"),1);
run("dailyCalendar208()");assert.match(element('dlg').innerHTML,/День 7/);
assert.equal(JSON.parse(data.get('wildHeritage1')).dailyLogin.streak,1);
console.log('PASS: daily reward, same-day duplicate protection, consecutive streak, missed-day reset, seven-day cycle, local persistence');
run("s=fresh();hud();s.buildings={'32,32':{type:'brick',rank:2,end:0},'33,32':{type:'bakery',end:0}};s.stock.ore=2;s.wood=1;produce('32,32','metal')");
assert.equal(run("s.stock.ore"),0);
assert.equal(run("s.wood"),0);
assert.equal(run("buildings()['32,32'].job.out"),'ingot');
run("produce('32,32','base');buildings()['32,32'].end=Date.now()-1;collectAllProducts()");
assert.equal(run("s.stock.ingot"),3);
assert.equal(run("s.stock.brick||0"),0);
run("collectAllProducts()");assert.equal(run("s.stock.ingot"),3);
run("s.rail=1;let railTest209=railOffers209()[0];for(const [k,n] of Object.entries(railTest209.cargo))s.stock[k]=n;let coins209=s.coins;railDispatch209(railTest209.id)");
assert.equal(run("s.coins-coins209"),run("railTest209.reward"));
assert.equal(run("s.shipments"),1);
run("railDispatch209(railTest209.id)");assert.equal(run("s.shipments"),1);
assert.ok(run("Object.keys(railTest209.cargo).every(k=>amount(k)===0)"));
console.log('PASS: multi-input production, immutable output, duplicate protection, daily rail cargo and rewards');
const normalSaved210=data.get('wildHeritage1');
const sandboxContext210=vm.createContext({...context,location:{search:'?sandbox=1'},window:null});
sandboxContext210.window=sandboxContext210;
vm.runInContext(source,sandboxContext210);
const sb210=code=>vm.runInContext(code,sandboxContext210);
assert.ok(sb210('sandbox210&&level()>=100&&s.coins>=1000000&&s.rail===1&&s.house===3'));
assert.ok(sb210('Object.keys(goods).every(k=>s.stock[k]>=1000000)'));
assert.ok(sb210('zones.every(z=>s.zones[z.id])'));
sb210('s.coins=1;s.stock.fish=1;save()');
assert.equal(sb210('s.coins'),1000000);
assert.equal(sb210('s.stock.fish'),1000000);
assert.equal(data.get('wildHeritage1'),normalSaved210);
assert.ok(data.get('wildHeritageSandbox210'));
console.log('PASS: sandbox resources refill, all zones unlocked, separate storage, normal progress untouched');
run("s=fresh();hud()");
assert.equal(run("terrain(43,40)"),'road');
assert.equal(run("terrain(64,40)"),'water');
assert.equal(run("terrain(7,54)"),'water');
assert.ok(run("riverEdges211(40).join(',')!==riverEdges211(53).join(',')"));
assert.ok(run("!perimeter211(43,40).includes('e')"));
run("editFence211(24,25,'w',false)");
assert.equal(run("s.removedFence211['24,25:w']"),true);
run("restoreFence211(24,25)");
assert.equal(run("s.removedFence211['24,25:w']"),undefined);
run("s.plots['7,54']={}");
assert.notEqual(run("terrain(7,54)"),'water');
console.log('PASS: connected bridge approach, varied banks, ponds, editable fence and protected existing plots');
