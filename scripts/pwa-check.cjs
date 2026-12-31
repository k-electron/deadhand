// The installed-app checks, against a finished build: node scripts/pwa-check.cjs [dist]
// Installable, plays with the server gone, updates without mixing versions, moves progress, wakes sound by touch.
const { chromium, devices } = require('playwright');
const { noPuter } = require('./device-only.cjs');
const fs = require('fs'), http = require('http'), path = require('path');
const dist = path.resolve(process.argv[2] ?? 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/manifest+json' };
const ok = (yes, what) => { if (!yes) throw new Error(`FAILED: ${what}`); console.log(`ok  ${what}`); };

/** Serves files, with a chance to answer differently, and can go away like a lost connection. */
async function serve() {
  const s = { swap: {}, down: false };
  const server = http.createServer((req, res) => {
    if (s.down) { req.socket.destroy(); return; }
    let p = new URL(req.url, 'http://x').pathname;
    if (p === '/') p = '/index.html';
    const file = path.join(dist, p);
    const body = s.swap[p] ?? (fs.existsSync(file) ? fs.readFileSync(file) : null);
    res.writeHead(body === null ? 404 : 200, { 'content-type': TYPES[path.extname(p)] ?? 'text/plain', 'cache-control': 'max-age=0' });
    res.end(body ?? 'none');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  s.url = `http://localhost:${server.address().port}/`;
  s.stop = () => server.close();
  return s;
}
const phone = { ...devices['Pixel 7 landscape'], deviceScaleFactor: 1 };
const settled = (page) => page.waitForFunction(() => navigator.serviceWorker.controller && window.deadhand, null, { timeout: 15000 });
/** Playwright does not wait for an async test inside waitForFunction. */
const until = async (page, test, what) => {
  for (const end = Date.now() + 20000; Date.now() < end; await page.waitForTimeout(200)) if (await page.evaluate(test).catch(() => false)) return;
  throw new Error(`timed out waiting until ${what}`);
};
const text = (file) => fs.readFileSync(path.join(dist, file), 'utf8');

async function offline(browser) {
  const site = await serve();
  const ctx = await browser.newContext(phone);
  await noPuter(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${site.url}?debug`);
  await settled(page);
  site.down = true;
  await page.goto(`${site.url}?debug`);
  await page.waitForFunction(() => window.deadhand);
  await page.evaluate(() => {
    const d = window.deadhand;
    d.startRun({ character: 'gunslinger', stake: 0, seed: 'OFFLINE' });
    d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id);
  });
  await page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
  await page.waitForTimeout(500);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').length);
  ok(fonts === 0 && errors.length === 0, `starts and fights with the server gone ${errors.join('; ')}`);
  await ctx.close();
  site.stop();
}

/** Needs a lasting profile: a private window refuses before it reads the manifest. */
async function installable() {
  const site = await serve();
  const ask = async () => {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'deadhand-'));
    const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium' });
    const page = await ctx.newPage();
    await page.goto(site.url);
    await page.waitForTimeout(800);
    const { installabilityErrors } = await (await ctx.newCDPSession(page)).send('Page.getInstallabilityErrors');
    await ctx.close();
    fs.rmSync(dir, { recursive: true, force: true });
    return installabilityErrors.map((e) => e.errorId);
  };
  const real = await ask();
  site.swap['/manifest.json'] = '{}';
  const broken = await ask();
  ok(real.length === 0 && broken.length > 0, `the browser would install it, and would not with an empty manifest ${JSON.stringify([real, broken])}`);
  site.stop();
}

/** Two tabs, a full disk, and a second thought. */
async function safety(browser) {
  const site = await serve();
  const save = JSON.parse(fs.readFileSync(path.join(__dirname, '../tests/fixtures/v2-save.json'), 'utf8'));
  const ctx = await browser.newContext(phone);
  await noPuter(ctx);
  const a = await ctx.newPage();
  await a.goto(`${site.url}?debug`);
  await a.waitForFunction(() => window.deadhand);
  await a.evaluate(() => window.deadhand.startRun({ character: 'gunslinger', stake: 0, seed: 'OLD-TAB' }));
  const other = await browser.newContext({ ...phone, permissions: ['clipboard-read', 'clipboard-write'] });
  await noPuter(other);
  const from = await other.newPage();
  await from.goto(site.url);
  await from.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, save);
  await from.reload();
  const panel = async (page) => {
    await page.getByRole('button', { name: 'Settings' }).tap();
    await page.getByRole('button', { name: 'Move progress' }).tap();
  };
  await panel(from);
  await from.waitForFunction(() => document.querySelector('.transfer input.code')?.value.length > 100);
  const code = await from.locator('.transfer input.code').inputValue();
  const b = await ctx.newPage();
  await b.goto(`${site.url}?debug`);
  await b.waitForFunction(() => window.deadhand);
  await panel(b);
  await b.getByLabel(/Or paste/).fill(code);
  await b.getByRole('button', { name: 'Use this code' }).tap();
  await Promise.all([b.waitForEvent('load'), b.getByRole('button', { name: 'Replace', exact: true }).tap()]);
  await b.waitForFunction(() => window.deadhand);
  const seed = () => b.evaluate(() => JSON.parse(localStorage.getItem('deadhand.run')).seed);
  const moved = await seed();
  await a.evaluate(() => { const d = window.deadhand; if (d.run.value) d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id); });
  await a.waitForTimeout(300);
  ok(moved !== 'OLD-TAB' && await seed() === moved, 'a run open in another tab cannot write over moved progress');
  await panel(b);
  await b.getByRole('button', { name: 'Undo the last move' }).tap();
  await b.getByText('From before the move').waitFor();
  await Promise.all([b.waitForEvent('load'), b.getByRole('button', { name: 'Swap back' }).tap()]);
  ok(await seed() === 'OLD-TAB', 'undo asks first, and swaps back');

  const full = await browser.newContext(phone);
  await noPuter(full);
  await full.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  const c = await full.newPage();
  await c.goto(site.url);
  await panel(c);
  await c.getByLabel(/Or paste/).fill(code);
  await c.getByRole('button', { name: 'Use this code' }).tap();
  ok(/not saving anything/.test(await c.locator('.transfer [role=alert]').innerText()), 'a full device says so instead of pretending');
  await Promise.all([ctx, other, full].map((x) => x.close()));
  site.stop();
}

async function offSwitch(browser) {
  const site = await serve();
  const ctx = await browser.newContext(phone);
  await noPuter(ctx);
  const page = await ctx.newPage();
  await page.goto(`${site.url}?debug`);
  await settled(page);
  site.swap['/index.html'] = text('index.html').replace('<title>Deadhand', '<title>Deadhand rescued');
  site.swap['/sw.js'] = fs.readFileSync(path.join(__dirname, '../src/sw-off.js'));
  await page.goto(`${site.url}?debug`);
  await until(page, async () => (await caches.keys()).length === 0, 'the offline copies are gone');
  await page.goto(`${site.url}?debug`);
  await page.waitForFunction(() => window.deadhand);
  ok(await page.title() === 'Deadhand rescued', 'the off switch clears a bad offline copy within one visit');
  await ctx.close();
  site.stop();
}

async function updates(browser) {
  const site = await serve();
  const ctx = await browser.newContext(phone);
  await noPuter(ctx);
  const page = await ctx.newPage();
  const next = (n) => {
    site.swap['/index.html'] = text('index.html').replace('<title>Deadhand', `<title>Deadhand ${n}`);
    site.swap['/sw.js'] = text('sw.js').replace(/VERSION = '/, `VERSION = '${n}`);
  };
  // Only what a player does: open the page again.
  const visit = () => page.goto(`${site.url}?debug`);
  await page.goto(`${site.url}?debug`);
  await settled(page);

  next('two');
  await visit();
  const button = page.getByRole('button', { name: /New version ready/ });
  await button.waitFor();
  ok(await page.title() === 'Deadhand', 'a new version waits and does not interrupt');
  await Promise.all([page.waitForEvent('load'), button.tap()]);
  await settled(page);
  ok(await page.title() === 'Deadhand two', 'the title offers it, and one tap switches over');

  next('three');
  await visit();
  await button.waitFor();
  await page.goto('about:blank');
  await page.goto(`${site.url}?debug`);
  await page.waitForFunction(() => document.title === 'Deadhand three' && window.deadhand, null, { timeout: 15000 });
  ok(true, 'otherwise the next launch takes it by itself');

  next('four');
  site.swap['/index.html'] = '<title>stale page</title><script src="/assets/index-gone.js"></script>';
  await visit();
  await page.waitForTimeout(1200);
  await page.goto(`${site.url}?debug`);
  await page.waitForFunction(() => window.deadhand);
  ok(await page.title() === 'Deadhand three', 'a half-finished deploy is refused and the old version keeps working');
  site.swap = {};
  await ctx.close();

  // A copy that cannot start at all has no title screen to offer an update from.
  const bad = await browser.newContext(phone);
  await noPuter(bad);
  const stuck = await bad.newPage();
  site.swap['/index.html'] = text('index.html').replace('id="stage"', 'id="gone"').replace('<title>Deadhand', '<title>Deadhand broken');
  site.swap['/sw.js'] = text('sw.js').replace(/VERSION = '/, "VERSION = 'bad");
  await stuck.goto(site.url);
  await until(stuck, async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated', 'the broken copy is in charge');
  site.swap = {};
  await stuck.goto(`${site.url}?debug`);
  await stuck.waitForFunction(() => window.deadhand && document.title === 'Deadhand', null, { timeout: 15000 });
  ok(true, 'a version that cannot start replaces itself with a working one');
  await bad.close();
  site.stop();
}

async function progress(browser) {
  const site = await serve();
  const save = JSON.parse(fs.readFileSync(path.join(__dirname, '../tests/fixtures/v2-save.json'), 'utf8'));
  const open = async (setup) => {
    const ctx = await browser.newContext({ ...devices['iPhone 15 landscape'], defaultBrowserType: undefined, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] });
    await noPuter(ctx);
    if (setup) await ctx.addInitScript(([s]) => {
      if (localStorage.getItem('deadhand.meta')) return;
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }, [setup]);
    const page = await ctx.newPage();
    await page.goto(`${site.url}?debug`);
    await page.waitForFunction(() => window.deadhand);
    return { ctx, page };
  };
  const panel = async (page) => {
    await page.getByRole('button', { name: 'Settings' }).tap();
    await page.getByRole('button', { name: 'Move progress' }).tap();
  };
  const totals = (page) => page.evaluate(() => { const m = window.deadhand.meta.value; return [m.runs, m.wins, m.markers, window.deadhand.hasSavedRun.value].join(); });
  const a = await open(save);
  // While cloud save has the title's one offer, the home screen is reached the other way, through Settings.
  const add = a.page.getByRole('button', { name: 'Add to home screen' });
  const away = !(await add.count());
  if (away) await a.page.getByRole('button', { name: 'Settings' }).tap();
  await add.tap();
  ok(await a.page.getByText('does not follow by itself').isVisible(), 'iPhones get their own steps, and a warning about progress');
  if (process.env.SHOTS) await a.page.screenshot({ path: path.join(process.env.SHOTS, 'install-ios.png') });
  await a.page.getByRole('button', { name: 'Close' }).last().tap();
  if (away) await a.page.getByRole('button', { name: 'Close' }).last().tap();
  await panel(a.page);
  await a.page.getByRole('button', { name: 'Copy my code' }).tap();
  await a.page.getByText('Copied.').waitFor();
  const code = await a.page.evaluate(() => navigator.clipboard.readText());
  const b = await open();
  await panel(b.page);
  await b.page.getByLabel(/Or paste/).fill('nonsense');
  await b.page.getByRole('button', { name: 'Use this code' }).tap();
  ok(await b.page.getByRole('alert').innerText().then((t) => /not a Deadhand code/.test(t)), 'a wrong code is refused with a reason');
  await b.page.getByLabel(/Or paste/).fill(code);
  if (process.env.SHOTS) await b.page.screenshot({ path: path.join(process.env.SHOTS, 'transfer.png') });
  await b.page.getByRole('button', { name: 'Use this code' }).tap();
  await Promise.all([b.page.waitForEvent('load'), b.page.getByRole('button', { name: 'Replace', exact: true }).tap()]);
  await b.page.waitForFunction(() => window.deadhand);
  const [from, to] = [await totals(a.page), await totals(b.page)];
  ok(from === to, `progress moves whole (${code.length} characters): ${from} = ${to}`);
  await a.ctx.close();
  await b.ctx.close();
  site.stop();
}

async function phoneManners(browser) {
  const site = await serve();
  const ctx = await browser.newContext(phone);
  await noPuter(ctx);
  await ctx.addInitScript(() => {
    window.contexts = []; window.locks = 0; window.freed = 0;
    const Real = window.AudioContext;
    // As iPhones do: only a lifted finger counts, both for starting and for resuming.
    const resume = Real.prototype.resume;
    let lifted = false;
    window.AudioContext = class extends Real {
      constructor(...a) {
        super(...a);
        this.blocked = !lifted;
        window.contexts.push(this);
      }
      get state() { return this.blocked ? 'suspended' : super.state; }
    };
    for (const t of ['pointerup', 'touchend', 'click']) window.addEventListener(t, () => { lifted = true; setTimeout(() => { lifted = false; }); }, true);
    Real.prototype.resume = function () { if (!lifted) return Promise.reject(new Error('not a gesture')); this.blocked = false; return resume.call(this); };
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.locks++; const s = new EventTarget(); s.release = async () => { window.freed++; s.dispatchEvent(new Event('release')); }; return s; } } });
  });
  const page = await ctx.newPage();
  await page.goto(`${site.url}?debug`);
  await page.waitForFunction(() => window.deadhand);
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => window.contexts.length === 1 && window.contexts[0].state === 'running'), 'one tap starts the sound');
  await page.evaluate(() => {
    const d = window.deadhand;
    d.startRun({ character: 'gunslinger', stake: 0, seed: 'AWAKE' });
    d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id);
  });
  await page.waitForFunction(() => window.locks === 1, null, { timeout: 7000 });
  await page.evaluate(() => window.deadhand.abandonRun());
  await page.waitForFunction(() => window.freed === 1, null, { timeout: 7000 });
  ok(true, 'the screen is kept lit in a fight and let go after it');
  await ctx.close();
  site.stop();
}

(async () => {
  const icons = JSON.parse(text('manifest.json')).icons;
  for (const i of icons) {
    const png = fs.readFileSync(path.join(dist, i.src));
    ok(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}` === i.sizes, `${i.src} is ${i.sizes}`);
  }
  const browser = await chromium.launch();
  const parts = [installable, offline, updates, safety, offSwitch, progress, phoneManners];
  const results = [];
  // Two at a time: more than that and a small machine times out for no fault of the game's.
  await Promise.all([0, 1].map(async () => {
    for (let f = parts.shift(); f; f = parts.shift()) results.push(await f(browser).then(() => ({ status: 'fulfilled' }), (reason) => ({ status: 'rejected', reason })));
  }));
  await browser.close();
  for (const r of results) if (r.status === 'rejected') console.error(r.reason);
  const failed = results.filter((r) => r.status === 'rejected').length;
  console.log(failed ? `${failed} parts failed` : 'pwa check passed');
  process.exit(failed ? 1 : 0);
})();
