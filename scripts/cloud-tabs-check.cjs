// Cloud sync joined to the running game in a real browser, with a pretend store: node scripts/cloud-tabs-check.cjs
// Two devices and two tabs, the page hidden and shown, the network gone, a tab closed in the middle of a save, and a
// count of the requests made. Nothing is sent anywhere: names do not resolve and every request is answered here.
const { chromium } = require('playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = path.join(__dirname, '..');
const GAME = 'https://game.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const ok = (yes, what) => { if (!yes) throw new Error(`FAILED: ${what}`); console.log(`ok  ${what}`); };

async function make() {
  const { build } = await import('vite');
  // Without the real thing: its own engine, with nobody signed in, would share the save with the pretend one.
  process.env.VITE_PUTER_APP = '';
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deadhand-cloud-'));
  await build({
    root, logLevel: 'error', build: { outDir: out, emptyOutDir: true },
    plugins: [{
      name: 'test-hook',
      transform: (code, id) => (id.endsWith('/src/main.ts')
        ? `${code}\nwindow.loadCloud = () => Promise.all([import('./cloud'), import('./cloud/store')]);` : null),
    }],
  });
  return out;
}

/** The one document of the pretend account, and every request made for it. */
const cloud = { doc: null, before: null, offline: false, holdWrites: false, held: [], calls: [] };
async function answer(device, method, arg) {
  cloud.calls.push(`${device} ${method}`);
  if (cloud.offline) return { kind: 'offline' };
  if (method === 'who') return { value: { id: 'ann', name: 'Ann', guest: false } };
  if (method === 'read') return { value: cloud.doc };
  if (method === 'write') {
    if (cloud.holdWrites) await new Promise((r) => cloud.held.push(r));
    cloud.doc = arg;
  }
  if (method === 'writeBefore') cloud.before = arg;
  return { value: null };
}

async function device(browser, dist, name, errors) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 900, height: 600 }, deviceScaleFactor: 0.5 });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const file = path.join(dist, url.pathname === '/' ? 'index.html' : url.pathname);
    if (url.origin !== GAME || !fs.existsSync(file)) { errors.push(`unexpected request ${url.href}`); return route.abort(); }
    return route.fulfill({ contentType: TYPES[path.extname(file)] ?? 'text/plain', body: fs.readFileSync(file) });
  });
  await ctx.exposeFunction('cloudCall', (method, arg) => answer(name, method, arg));
  await ctx.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const f of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
        if (gl && gl.prototype[f]) gl.prototype[f] = () => {};
      }
    }
  });
  await ctx.clock.install();
  const tab = async () => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
    await page.goto(`${GAME}/?debug=1`);
    await page.waitForFunction(() => window.deadhand && window.loadCloud, null, { timeout: 30000 });
    await page.evaluate(async () => {
      const [{ connect }, { StoreError }] = await window.loadCloud();
      const call = async (method, arg) => {
        const got = await window.cloudCall(method, arg);
        if (got.kind) throw new StoreError(got.kind);
        return got.value;
      };
      window.sync = connect(window.deadhand, {
        storage: localStorage, random: () => crypto.randomUUID(),
        store: {
          who: () => call('who'), read: () => call('read'), write: (d) => call('write', d), writeBefore: (d) => call('writeBefore', d),
          remove: () => call('remove'),
        },
      });
    });
    return page;
  };
  return { ctx, tab, page: await tab() };
}

const status = (page) => page.evaluate(() => window.sync.status.value);
const settled = async (page) => {
  await page.waitForFunction(() => window.sync.status.value.state !== 'working', null, { timeout: 10000 });
  // A change pokes the sync a turn later.
  await new Promise((r) => setTimeout(r, 150));
  await page.waitForFunction(() => window.sync.status.value.state !== 'working', null, { timeout: 10000 });
  return status(page);
};
/** Minutes of the page's own time, half a minute at a jump, which is how often the sync looks. */
async function pass(page, minutes) {
  for (let i = 0; i < minutes * 2; i++) {
    await page.clock.fastForward(30000);
    await settled(page);
  }
}
const hide = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const progress = (page) => page.evaluate(() => {
  const meta = JSON.parse(localStorage.getItem('deadhand.meta') ?? 'null');
  const run = JSON.parse(localStorage.getItem('deadhand.run') ?? 'null');
  return { runs: meta?.runs ?? 0, markers: meta?.markers ?? 0, run: run && { seed: run.seed, visited: run.visited.length } };
});

/** A run begun and its first room won through the game's own frames, with the enemies made of paper. */
const room = (page) => page.evaluate(() => {
  const d = window.deadhand;
  d.startRun({ character: 'gunslinger', stake: 0, seed: `CLOUD-${Date.now()}` });
  const run = d.run.value;
  d.chooseNode(run.map.nodes.find((n) => n.row === 0).id);
  for (let i = 0; i < 6000 && d.screen.value.id === 'combat'; i++) {
    const w = d.world;
    if (w.status === 'fighting') {
      w.burst = 1;
      w.player.invuln = 1;
      w.obstacles = [];
      if (w.rule?.id === 'obj:hold') Object.assign(w.player, { x: w.director.sx, y: w.director.sy });
      Object.assign(w.player.stats, { gunInterval: 0.05, gunDamage: 1e7 });
      w.enemies.forEach((e, n) => { e.spawnT = 0; e.shielded = false; e.x = w.player.x + 80 + (n % 5); e.y = w.player.y; });
    }
    d.frame(0.05);
  }
  // What the room paid is shown before anything else can be done.
  for (let i = 0; i < 200; i++) d.frame(0.05);
  if (d.screen.value.id === 'combat') throw new Error('the room was not won');
  return d.screen.value.id;
});
const quit = (page) => page.evaluate(() => { window.deadhand.abandonRun(); window.deadhand.goto('title'); });

(async () => {
  const dist = await make();
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  const errors = [];
  try {
    const a = await device(browser, dist, 'a', errors);
    await settled(a.page);
    ok(cloud.calls.length === 0, 'connected and not turned on: nothing is asked');
    await room(a.page);
    await quit(a.page);
    await a.page.evaluate(() => window.sync.start());
    await settled(a.page);
    ok((await status(a.page)).state === 'saved' && cloud.doc, 'turned on, the save goes up');
    let at = cloud.calls.length;
    await pass(a.page, 10);
    ok(cloud.calls.length === at, `ten minutes idle after a save: ${cloud.calls.length - at} requests`);

    const b = await device(browser, dist, 'b', errors);
    await b.page.evaluate(() => window.sync.start());
    await settled(b.page);
    ok((await progress(b.page)).runs === (await progress(a.page)).runs, 'a new device takes it');
    at = cloud.calls.length;
    await pass(b.page, 10);
    ok(cloud.calls.length === at, `ten minutes idle after taking it, with the game reading it again: ${cloud.calls.length - at} requests`);

    // Hidden in the middle of a run, shown on the other.
    await pass(a.page, 3);
    await room(a.page);
    await a.page.evaluate(() => window.deadhand.goto('title'));
    await pass(a.page, 3);
    await hide(a.page, true);
    await settled(a.page);
    await hide(b.page, false);
    await settled(b.page);
    let [pa, pb] = [await progress(a.page), await progress(b.page)];
    ok(pb.run && pa.run.seed === pb.run.seed && pa.run.visited === pb.run.visited, 'the run goes across when one is hidden and the other shown');

    // Offline and back.
    cloud.offline = true;
    await pass(a.page, 3);
    await hide(a.page, false);
    await quit(a.page);
    await settled(a.page);
    ok((await status(a.page)).reason === 'offline', 'offline, it says so and the game goes on');
    at = cloud.calls.length;
    await pass(a.page, 60);
    const tries = cloud.calls.length - at;
    ok(tries <= 4, `an hour offline: ${tries} tries`);
    cloud.offline = false;
    await pass(a.page, 31);
    ok((await status(a.page)).state === 'saved', 'back online, it is saved without being asked');
    await hide(b.page, false);
    await settled(b.page);
    ok((await progress(b.page)).runs === (await progress(a.page)).runs, 'and reaches the other');

    // Two tabs of b: one on the title, one playing.
    await pass(a.page, 3);
    await room(a.page);
    await pass(a.page, 3);
    await pass(b.page, 3);
    await hide(b.page, false);
    await settled(b.page);
    ok((await progress(b.page)).run, 'b has the run');
    const playing = await b.ctx.newPage();
    playing.on('pageerror', (e) => errors.push(`playing: ${e.message}`));
    await playing.goto(`${GAME}/?debug=1`);
    await playing.waitForFunction(() => window.deadhand);
    await playing.evaluate(() => window.deadhand.continueRun());
    const where = await playing.evaluate(() => window.deadhand.screen.value.id);
    const stored = await b.page.evaluate(() => localStorage.getItem('deadhand.run'));
    await a.page.evaluate(() => window.deadhand.continueRun());
    await quit(a.page);
    await pass(a.page, 3);
    ok((await status(a.page)).state === 'saved', 'a ends that run');
    await hide(b.page, false);
    await settled(b.page);
    ok((await status(b.page)).reason === 'play', 'b\'s title tab waits while its other tab plays');
    ok(await b.page.evaluate(() => localStorage.getItem('deadhand.run')) === stored, 'the run stored is left as it is');
    at = cloud.calls.length;
    await pass(b.page, 5);
    ok(cloud.calls.length === at, `and asks nothing while it waits: ${cloud.calls.length - at} requests`);
    ok(await playing.evaluate(() => window.deadhand.screen.value.id) === where, 'the playing tab stays where it was');
    await playing.evaluate(() => window.deadhand.goto('title'));
    await pass(b.page, 1);
    pb = await progress(b.page);
    ok(pb.runs === (await progress(a.page)).runs && !pb.run, 'once that tab leaves the run, the news comes in');
    ok(await playing.evaluate(() => window.deadhand.screen.value.id) === 'title' && !(await playing.evaluate(() => window.deadhand.hasSave?.value)), 'and the other tab knows');

    // A playing tab that is closed holds nothing back.
    await pass(a.page, 3);
    await room(a.page);
    await a.page.evaluate(() => window.deadhand.goto('title'));
    await pass(a.page, 3);
    await hide(a.page, true);
    await settled(a.page);
    await pass(b.page, 3);
    await hide(b.page, false);
    await settled(b.page);
    await playing.evaluate(() => window.deadhand.continueRun());
    await room(a.page);
    await pass(a.page, 3);
    await hide(b.page, false);
    await settled(b.page);
    ok((await status(b.page)).reason === 'play', 'waiting again');
    await playing.close();
    await pass(b.page, 1);
    ok((await progress(b.page)).run.visited === (await progress(a.page)).run.visited, 'the playing tab closed: the news comes in');

    // A tab closed in the middle of writing.
    await quit(a.page);
    await pass(a.page, 3);
    await hide(b.page, false);
    await settled(b.page);
    const second = await b.tab();
    await settled(second);
    await pass(second, 3);
    await room(second);
    await quit(second);
    cloud.holdWrites = true;
    await second.clock.fastForward(180000);
    for (let i = 0; i < 100 && !cloud.held.length; i++) await new Promise((r) => setTimeout(r, 50));
    ok(cloud.held.length > 0, 'a write is under way');
    const mine = await progress(second);
    await second.close();
    cloud.holdWrites = false;
    // It reaches the store after all, with no one left to hear that it did. (The clock is the browser context's, so the
    // other tab may be waiting on a write of its own.)
    cloud.held.splice(0).forEach((go) => go());
    await pass(b.page, 5);
    ok((await status(b.page)).state === 'saved', `the tab closed mid write: the other finishes the job (${JSON.stringify(await status(b.page))})`);
    ok((await progress(b.page)).runs === mine.runs, 'with nothing lost');
    await hide(a.page, false);
    await settled(a.page);
    ok((await progress(a.page)).runs === mine.runs, 'and it reaches the other device once');

    // Ten minutes of play on one device: a room every half minute, a run ended every third.
    await pass(a.page, 3);
    at = cloud.calls.length;
    for (let i = 0; i < 20; i++) {
      await room(a.page);
      if (i % 3 === 2) await quit(a.page);
      else await a.page.evaluate(() => window.deadhand.goto('title'));
      await a.page.clock.fastForward(30000);
      await settled(a.page);
    }
    const made = cloud.calls.slice(at).map((c) => c.split(' ')[1]);
    const count = (m) => made.filter((x) => x === m).length;
    console.log(`note  ten minutes of play: ${made.length} requests (who ${count('who')}, read ${count('read')}, write ${count('write')}, writeBefore ${count('writeBefore')})`);
    ok(made.length <= 30, 'no more than a save every two minutes');

    ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
  } finally {
    await browser.close();
    fs.rmSync(dist, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
