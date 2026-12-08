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
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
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
assert.equal(run('cx'), run('-iso(60,40)[0]*scale'));
assert.equal(run('cy'), run('-iso(60,40)[1]*scale'));
frameCallback(200);
assert.notEqual(run('mapCamera'), '');
run('focusTile(35,18)');
assert.equal(run('cx'), run('-iso(35,18)[0]*scale'));
element('mapClose').onclick();
assert.equal(element('mapPanel').hidden, true);
// Create, plant, harvest and sell a crop.
run(`let testPlot; for(let y=24;y<44&&!testPlot;y++)for(let x=24;x<44&&!testPlot;x++)if(!obj(x,y)&&!terrain(x,y)&&!s.plots[key(x,y)])testPlot=[x,y]; mode='plot';clickTile(...testPlot); mode='use';plant(...testPlot,'wheat');`);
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
console.log('PASS: desktop seed tool, bulk sow/harvest, production dashboard, eligibility and persistence');
console.log('PASS: game startup, drawing calls, CC0 assets, minimap, crop cycle, legacy objects, production, local saves and quality settings');
