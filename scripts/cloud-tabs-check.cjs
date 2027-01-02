// Cloud sync joined to the running game in a real browser, with a pretend store: node scripts/cloud-tabs-check.cjs
// Two devices and two tabs, the page hidden and shown, the network gone, a tab closed in the middle of a save, and a
// count of the requests made; then two tabs on two profiles (journeys 16, 27 and 28 of tests/cloud-profiles.test.ts).
// Nothing is sent anywhere: names do not resolve and every request is answered here.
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
        ? `${code}\nwindow.loadCloud = () => Promise.all([import('./cloud'), import('./cloud/store'), import('./run/profiles'), import('./cloud/doc')]);` : null),
    }],
  });
  return out;
}

/** The documents of the pretend account, one for each profile, and every request made for them. */
const cloud = { doc: null, second: null, before: null, offline: false, holdWrites: false, held: [], calls: [] };
async function answer(device, id, method, arg) {
  cloud.calls.push(`${device} ${method}${id === 2 ? '.2' : ''}`);
  if (cloud.offline) return { kind: 'offline' };
  const key = id === 2 ? 'second' : 'doc';
  if (method === 'who') return { value: { id: 'ann', name: 'Ann', guest: false } };
  if (method === 'read') return { value: cloud[key] };
  if (method === 'write') {
    if (cloud.holdWrites) await new Promise((r) => cloud.held.push(r));
    cloud[key] = arg;
  }
  if (method === 'writeBefore' && id === 1) cloud.before = arg;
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
  await ctx.exposeFunction('cloudCall', (id, method, arg) => answer(name, id, method, arg));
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
      const [{ connect }, { StoreError }, { activeProfile }] = await window.loadCloud();
      const store = (id) => {
        const call = async (method, arg) => {
          const got = await window.cloudCall(id, method, arg);
          if (got.kind) throw new StoreError(got.kind);
          return got.value;
        };
        return {
          who: () => call('who'), read: () => call('read'), write: (d) => call('write', d), writeBefore: (d) => call('writeBefore', d),
          remove: () => call('remove'),
        };
      };
      window.clouds = connect(window.deadhand, {
        base: localStorage, profile: activeProfile(), store, random: () => crypto.randomUUID(), otherApplied: () => {},
      });
      // The engine of the profile on screen.
      window.sync = window.clouds.open;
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
/** No round of either profile under way on these pages: one would meet the next step's round half way. */
const quiet = async (...pages) => {
  for (let i = 0; i < 2; i++) {
    for (const page of pages) {
      // A round holds its turn from before it says "working" until after.
      await page.waitForFunction(() => [window.clouds.first, window.clouds.second].every((e) => e.status.value.state !== 'working')
        && !localStorage.getItem('deadhand.sync.lease') && !localStorage.getItem('deadhand2.sync.lease'), null, { timeout: 10000 });
    }
    await new Promise((r) => setTimeout(r, 150));
  }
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
const progress = (page, own = 'deadhand.') => page.evaluate((p) => {
  const meta = JSON.parse(localStorage.getItem(`${p}meta`) ?? 'null');
  const run = JSON.parse(localStorage.getItem(`${p}run`) ?? 'null');
  return { runs: meta?.runs ?? 0, markers: meta?.markers ?? 0, run: run && { seed: run.seed, visited: run.visited.length } };
}, own);
/** The seeds of the runs in an uploaded document, the one waiting included. */
const seeds = (page, raw) => page.evaluate(async (text) => {
  const [, , , { decodeDoc }] = await window.loadCloud();
  const got = await decodeDoc(text, 99);
  if (got.state !== 'ok') return [];
  const meta = JSON.parse(got.doc.bundle['deadhand.meta'] ?? 'null');
  const run = JSON.parse(got.doc.bundle['deadhand.run'] ?? 'null');
  return [...(meta?.history ?? []).map((r) => r.seed), ...(run ? [run.seed] : [])];
}, raw);

/** A run begun and its first room won through the game's own frames, with the enemies made of paper. */
const room = (page, mark = 'CLOUD') => page.evaluate((m) => {
  const d = window.deadhand;
  d.startRun({ character: 'gunslinger', stake: 0, seed: `${m}-${Date.now()}` });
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
}, mark);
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
    // The title tab sends what the playing tab changed. That is to land before a plays: a would otherwise hold it until
    // its own run is left, and send nothing of the room meanwhile.
    await pass(b.page, 3);
    await hide(a.page, false);
    await settled(a.page);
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

    // A device with a tab on each profile. The switch itself loads the page again, as a new tab does here.
    const open2 = async (dev) => {
      await dev.page.evaluate(() => localStorage.setItem('deadhand2.active', '2'));
      const page = await dev.tab();
      await page.evaluate(() => localStorage.setItem('deadhand2.active', '1'));
      return page;
    };
    const c = await device(browser, dist, 'c', errors);
    await c.page.evaluate(() => window.clouds.start());
    await settled(c.page);
    const two = await open2(c);
    await settled(two);
    ok(await two.evaluate(() => window.sync === window.clouds.second) && !cloud.second, 'the second tab is on Profile 2, which is empty and not sent');

    // 27: one on each, both playing and both syncing.
    for (let i = 0; i < 3; i++) {
      await pass(c.page, 3);
      await room(c.page, 'ONE');
      await quit(c.page);
      await room(two, 'TWO');
      await quit(two);
      await pass(c.page, 3);
    }
    await hide(c.page, true);
    await hide(two, true);
    await pass(c.page, 5);
    await settled(two);
    // A round that met the other tab's looks again at the next tick.
    await quiet(c.page, two);
    await pass(c.page, 1);
    await quiet(c.page, two);
    const [ones, twos] = [await seeds(c.page, cloud.doc), await seeds(c.page, cloud.second)];
    ok(ones.filter((x) => x.startsWith('ONE')).length === 3 && !ones.some((x) => x.startsWith('TWO')), '27: Profile 1\'s document has its own three runs and none of Profile 2\'s');
    ok(twos.length === 3 && twos.every((x) => x.startsWith('TWO')), '27: Profile 2\'s has its own three and no other');
    for (const page of [c.page, two]) {
      const both = await page.evaluate(() => [window.clouds.first.status.value.state, window.clouds.second.status.value.state]);
      ok(both.every((x) => x === 'saved'), `27: neither is left waiting (${both})`);
    }
    ok(await c.page.evaluate(() => !localStorage.getItem('deadhand.sync.lease') && !localStorage.getItem('deadhand2.sync.lease')), '27: no turn is left taken');

    // 16: Profile 2's run is played in one tab while the other, on Profile 1, is given news of it.
    await hide(two, false);
    await room(two, 'SHARED');
    await two.evaluate(() => window.deadhand.goto('title'));
    await pass(two, 3);
    const d = await device(browser, dist, 'd', errors);
    await d.page.evaluate(() => window.clouds.start());
    await settled(d.page);
    const theirs = await open2(d);
    await settled(theirs);
    await two.evaluate(() => window.deadhand.continueRun());
    // What that tab changed is sent before the other device ends the run: sent after, it would put the run back.
    await pass(two, 3);
    await quiet(two);
    await theirs.evaluate(() => { window.deadhand.continueRun(); window.deadhand.abandonRun(); window.deadhand.goto('title'); });
    await pass(theirs, 3);
    ok((await seeds(theirs, cloud.second)).length === 4, '16: another device ends the run of Profile 2');
    // The playing tab hears of it first: its own round, woken by the title tab's writes, would otherwise meet that one.
    await two.evaluate(() => window.clouds.second.sync('launch'));
    await quiet(c.page, two);
    const held = await c.page.evaluate(() => localStorage.getItem('deadhand2.run'));
    await c.page.evaluate(() => window.clouds.second.sync('launch'));
    await settled(c.page);
    ok(await c.page.evaluate(() => window.clouds.second.status.value.reason) === 'play', '16: it waits while the other tab is on that run');
    at = cloud.calls.length;
    await pass(c.page, 3);
    ok(await c.page.evaluate(() => localStorage.getItem('deadhand2.run')) === held, '16: and the run is left as it is');
    ok(!cloud.calls.slice(at).some((x) => x.startsWith('c ') && x.endsWith('.2')), '16: asking nothing meanwhile');
    await two.evaluate(() => window.deadhand.goto('title'));
    await pass(c.page, 1);
    ok((await progress(c.page, 'deadhand2.')).run === null && (await progress(c.page, 'deadhand2.')).runs === 4, '16: once that tab is at the title, the 30-second look takes it');

    // 28: what it costs.
    await hide(theirs, true);
    await hide(d.page, true);
    await two.close();
    await pass(c.page, 5);
    at = cloud.calls.length;
    await hide(c.page, false);
    await settled(c.page);
    let cost = cloud.calls.slice(at).filter((x) => x.startsWith('c '));
    ok(cost.join() === 'c who,c read', `28: coming back costs the open profile's two requests (${cost})`);
    at = cloud.calls.length;
    await pass(c.page, 1);
    ok(cloud.calls.length === at, `28: a minute idle costs none (${cloud.calls.length - at})`);

    ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
  } finally {
    await browser.close();
    fs.rmSync(dist, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
