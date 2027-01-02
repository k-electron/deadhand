// The cloud save screens in a real browser, with everything at Puter pretended:
//   node scripts/cloud-check.cjs [shotDir] [sizes] [only]
// Builds the game with a test app id and answers every request itself. Nothing is sent to Puter, or anywhere: names do
// not resolve, and whatever no pretend address below answers is refused and counted. It goes through what a player can
// meet, and asserts on what is written on the screen and on what is stored, here and in the pretend account.
// `sizes` is a comma list of 1280x720, 1024x600, 956x440, 667x375 (the last two are phones); `only` part of a name.
const { chromium } = require('playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const APP = 'app-00000000-0000-4000-8000-000000000001';
const GAME = 'https://game.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const shots = process.argv[2] && process.argv[2] !== '-' ? path.resolve(process.argv[2]) : null;
const SIZES = (process.argv[3] || '1280x720,956x440').split(',');
const only = process.argv[4];
if (shots) fs.mkdirSync(shots, { recursive: true });

let checks = 0;
const ok = (yes, what) => { if (!yes) throw new Error(`FAILED: ${what}`); checks++; if (process.env.VERBOSE) console.log(`  ok  ${what}`); };

async function make(app) {
  const { build } = await import('vite');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deadhand-cloud-'));
  process.env.VITE_PUTER_APP = app;
  await build({ root, logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  return out;
}

// ---------- The pretend Puter ----------

function puter() {
  const world = {
    accounts: {
      ann: { uuid: 'u-ann', username: 'ann', temp: false, store: {} },
      bob: { uuid: 'u-bob', username: 'bob', temp: false, store: {} },
    },
    tokens: new Map(),
    next: 0,
    /** Whom the sign-in window signs in, and how it behaves: 'ok', 'close' or 'hang'. */
    who: 'ann',
    popup: 'ok',
    offline: false,
    /** An error code to answer writes with, or every call with. */
    failWrite: '',
    fail: '',
    calls: [],
    stray: [],
    token(name) {
      const t = `test.token.${name}.${++world.next}`;
      world.tokens.set(t, name);
      return t;
    },
    revoke: () => world.tokens.clear(),
  };
  return world;
}

const popupPage = (world) => `<!doctype html><title>pretend Puter</title><body>Pretend Puter sign-in<script>
const id = new URL(location.href).searchParams.get('msg_id');
let to = null;
const how = ${JSON.stringify(world.popup)};
addEventListener('message', (e) => {
  if (e.source !== opener || e.data.msg !== 'originResponse' || to) return;
  to = e.origin;
  if (how === 'ok') { opener.postMessage({ msg: 'puter.token', msg_id: id, success: true, token: ${JSON.stringify(world.popup === 'ok' ? world.token(world.who) : '')} }, to); close(); }
});
if (how === 'close') close(); else opener.postMessage({ msg: 'requestOrigin' }, '*');
</script>`;

async function api(route, world) {
  const req = route.request();
  const url = new URL(req.url());
  const cors = { 'access-control-allow-origin': GAME, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
  if (world.offline) return route.abort();
  const h = await req.allHeaders();
  const body = req.postData() ? JSON.parse(req.postData()) : null;
  const token = body?.auth_token ?? h.authorization?.replace('Bearer ', '');
  const what = url.pathname === '/whoami' ? 'who' : body.method;
  world.calls.push(what);
  const reply = (json, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(json) });
  const name = world.tokens.get(token);
  if (!name) return reply({ code: 'token_auth_failed' }, 401);
  if (world.fail) return reply({ code: world.fail }, 403);
  const account = world.accounts[name];
  if (what === 'who') return reply({ username: account.username, uuid: account.uuid, is_temp: account.temp, app_name: world.app ?? APP });
  const { method, args } = body;
  if (method === 'get') return reply({ success: true, result: account.store[args.key] ?? null });
  if (world.failWrite) return reply({ code: world.failWrite }, 402);
  if (method === 'set') account.store[args.key] = args.value; else delete account.store[args.key];
  return reply({ success: true, result: true });
}

/** What an account holds under `key`, unpacked. */
function held(world, name = 'ann', key = 'save') {
  const raw = world.accounts[name].store[key];
  if (!raw) return null;
  const doc = JSON.parse(zlib.gunzipSync(Buffer.from(raw, 'base64')).toString());
  return { doc, meta: JSON.parse(doc.bundle['deadhand.meta']), run: JSON.parse(doc.bundle['deadhand.run'] ?? 'null') };
}
const pack = (doc) => zlib.gzipSync(JSON.stringify(doc)).toString('base64');

// ---------- A device ----------

const career = (o = {}) => ({
  version: 3, characters: ['gunslinger', 'counter'], contracts: [], seenVices: [], runs: 57, wins: 9, markers: 4321,
  history: [{ seed: 'CLOUD', character: 'counter', stake: 0, won: true, act: 3, rooms: 21, bestHit: 100, vices: [], daily: false, weekly: false, at: Date.UTC(2026, 0, 3, 14, 5) }],
  ...o,
});

let size, phone, label, shotNumber;

async function device(browser, dist, world, { meta, userAgent, standalone, pad, init } = {}) {
  const [width, height] = size.split('x').map(Number);
  const ctx = await browser.newContext({
    serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: 1, userAgent,
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === GAME) {
      const file = path.join(dist, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!fs.existsSync(file) || world.lose?.(file)) return route.fulfill({ status: 404, body: 'none' });
      if (world.slow?.(file)) await new Promise((done) => setTimeout(done, 4000));
      return route.fulfill({ contentType: TYPES[path.extname(file)] ?? 'text/plain', body: fs.readFileSync(file) });
    }
    if (url.origin === 'https://api.puter.com') return api(route, world);
    if (url.origin === 'https://puter.com' && url.pathname === '/action/sign-in') return route.fulfill({ contentType: 'text/html', body: popupPage(world) });
    if (world.frame && url.origin === 'https://desktop.puter.com') {
      return route.fulfill({ contentType: 'text/html', headers: { 'referrer-policy': 'strict-origin-when-cross-origin' }, body: world.frame });
    }
    world.stray.push(route.request().url());
    return route.abort();
  });
  // Nothing under test is drawn on the canvas, and software GL is the slowest thing here.
  await ctx.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[n]) gl.prototype[n] = () => {};
    }
  });
  if (meta) {
    await ctx.addInitScript((m) => {
      if (location.origin !== 'https://game.test' || localStorage.getItem('test.seeded')) return;
      localStorage.setItem('test.seeded', '1');
      localStorage.setItem('deadhand.meta', JSON.stringify(m));
    }, meta);
  }
  if (standalone) await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  if (pad) {
    await ctx.addInitScript(() => {
      const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
      const gp = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: 0 };
      navigator.getGamepads = () => [gp];
      window.padButton = (i, down) => { buttons[i] = { pressed: down, touched: down, value: down ? 1 : 0 }; gp.timestamp = performance.now(); };
    });
  }
  if (init) await ctx.addInitScript(init);
  let windows = 0;
  ctx.on('page', () => { windows++; });
  const page = await ctx.newPage();
  windows = 0;
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|focus-without-user-activation/.test(m.text())) errors.push(m.text()); });
  const d = new Device(ctx, page, errors, world);
  d.windows = () => windows;
  return d;
}

class Device {
  constructor(ctx, page, errors, world) { Object.assign(this, { ctx, page, errors, world }); }
  async open(query = '') {
    await this.page.goto(`${GAME}/?debug=1${query}`);
    await this.page.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
    return this;
  }
  async reload() {
    await this.page.reload();
    await this.page.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
  }
  press(name, scope = '.deadhand > .layer:not([inert])') {
    const b = this.page.locator(scope).getByRole('button', { name }).first();
    return phone ? b.tap() : b.click();
  }
  /** Waits for the words, on the topmost layer. */
  async says(words, what = String(words)) {
    const top = this.page.locator('.deadhand > .layer:not([inert])').last();
    try {
      // Headings are drawn as lettering, so a sheet's own name counts too.
      await top.getByText(words).or(top.getByRole('dialog', { name: words })).first().waitFor({ state: 'visible' });
    } catch {
      throw new Error(`FAILED: the screen should say ${what}. It says: ${await top.innerText()}`);
    }
    checks++;
  }
  text() { return this.page.locator('.deadhand > .layer:not([inert])').last().innerText(); }
  sign() { return this.page.locator('.cloud-title').innerText(); }
  async signSays(words) {
    try {
      await this.page.locator('.cloud-title').getByText(words).first().waitFor();
    } catch {
      throw new Error(`FAILED: the sign should say ${words}. It says: ${await this.page.locator('.cloud-title').allInnerTexts()}`);
    }
    checks++;
  }
  async sheet() {
    await this.press('Settings');
    await this.press('Cloud save');
    await this.page.locator('.modal.cloud').waitFor();
  }
  /** Presses the button of just this name. */
  tapName(name) { const b = this.button(name); return phone ? b.tap() : b.click(); }
  /** Moves the ring, by `step`, until it is on `want`. */
  async reach(step, want, dirs) {
    for (let i = 0; i < 60; i++) {
      if (want.test((await this.focus()).trim())) return;
      await step(dirs[Math.floor(i / 8) % dirs.length]);
    }
    throw new Error(`FAILED: could not reach ${want}; on ${await this.focus()}`);
  }
  /** The card, where one shows: the title's or the end screen's. */
  card() { return this.page.locator('.invite-card:visible'); }
  async cardSays(words) {
    try {
      await this.card().getByText(words).first().waitFor();
    } catch {
      throw new Error(`FAILED: the card should say ${words}. It says: ${await this.card().allInnerTexts()}`);
    }
    checks++;
  }
  async noCard(what) { ok(await this.card().count() === 0, `${what}: no card (${await this.card().allInnerTexts()})`); }
  /** A button by its whole name, anywhere it can be pressed. */
  button(name) { return this.page.locator('.deadhand > .layer:not([inert])').last().getByRole('button', { name, exact: true }); }
  async has(name) { return await this.button(name).count() > 0; }
  async onScreen(id) {
    try {
      await this.page.waitForFunction((s) => window.deadhand.screen.value.id === s, id);
    } catch {
      throw new Error(`FAILED: should be on ${id}, is on ${await this.page.evaluate(() => window.deadhand.screen.value.id)}: ${await this.text()}`);
    }
    checks++;
  }
  /** The good moment, which takes no press. */
  async moment(words) {
    try {
      await this.page.locator('.invite-moment').getByText(words).waitFor();
    } catch {
      throw new Error(`FAILED: the good moment should say ${words}. It says: ${await this.page.locator('.invite-moment').innerText()}`);
    }
    checks++;
  }
  /** Whether the first button that signs in can be pressed yet. */
  async ready(name) {
    await this.button(name).and(this.page.locator(':not(.off)')).waitFor();
  }
  focus() { return this.page.evaluate(() => (document.activeElement === document.body ? '' : (document.activeElement?.getAttribute('aria-label') || document.activeElement?.querySelector('[aria-label]')?.getAttribute('aria-label') || document.activeElement?.textContent || ''))); }
  /** Plays a run to its death, with whatever `gain` puts on it first. */
  async die(gain = '') {
    await this.page.evaluate(() => {
      const d = window.deadhand;
      d.startRun({ character: 'gunslinger', stake: 0, seed: 'END' });
      d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id);
    });
    await this.page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
    await this.page.evaluate((code) => {
      const d = window.deadhand;
      new Function('d', code)(d);
      d.world.player.hp = 1;
      for (let i = 0; i < 4000 && d.world && d.world.status === 'fighting'; i++) {
        const w = d.world;
        w.burst = 1;
        for (const e of w.enemies) { e.spawnT = 0; e.hp = e.maxHp; e.x = w.player.x; e.y = w.player.y; }
        w.player.stats.gunDamage = 0;
        d.frame(0.05);
      }
      for (let i = 0; i < 60 && d.screen.value.id === 'combat'; i++) d.frame(0.05);
    }, gain);
    await this.page.locator('.screen-end').waitFor();
    // A screen just arrived at ignores presses for a moment.
    await this.page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
  }
  /** Back to the bare title. */
  async home() {
    for (let i = 0; i < 4 && await this.page.locator('.deadhand > .layer').count() > 1; i++) await this.page.keyboard.press('Escape');
    await this.page.locator('.screen-title').waitFor();
  }
  async signIn(name = 'ann') {
    this.world.who = name;
    this.world.popup = 'ok';
    await this.press('Sign in with Puter');
  }
  stored(key) { return this.page.evaluate((k) => localStorage.getItem(k), key); }
  async meta(key = 'deadhand.meta') { return JSON.parse(await this.stored(key)); }
  async before() { return JSON.parse(JSON.parse(await this.stored('deadhand.before-move'))['deadhand.meta']); }
  async state() { return JSON.parse(await this.stored('deadhand.sync')); }
  /** Changes what is stored, as play on this device would, then starts the game again. */
  async played(change) {
    await this.page.evaluate((c) => {
      const m = JSON.parse(localStorage.getItem('deadhand.meta'));
      for (const [k, v] of Object.entries(c)) m[k] = typeof v === 'number' ? (m[k] ?? 0) + v : v;
      localStorage.setItem('deadhand.meta', JSON.stringify(m));
    }, change);
    await this.reload();
  }
  async syncNow() {
    await this.home();
    await this.sheet();
    await this.press(/^Sync now/);
  }
  async saved() {
    await this.syncNow();
    await this.says('Saved to the cloud just now.');
    await this.home();
  }
  async run(character, seed) {
    await this.page.evaluate(([c, s]) => {
      const d = window.deadhand;
      d.startRun({ character: c, stake: 0, seed: s });
      d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id);
    }, [character, seed]);
    await this.page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
    await this.page.evaluate(() => window.deadhand.goto('title'));
    await this.page.locator('.screen-title').waitFor();
  }
  /** A screenshot, after checking that nothing of cloud saves is cut off or spills sideways. */
  async shot(name) {
    await this.page.waitForTimeout(150);
    const wrong = await this.page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('.cloud-title *, .modal.cloud, .modal.cloud *, .invite-new *, .invite-card, .invite-card *, .invite-sign, .invite-moment .sheet, .invite-ask *')) {
        if (el.closest('[inert]') || el.closest('svg') || !el.getClientRects().length) continue;
        const r = el.getBoundingClientRect();
        if (r.right > innerWidth + 1 || r.left < -1) out.push(`${el.tagName}.${el.className} runs off the side`);
        const s = getComputedStyle(el);
        if (s.display !== 'inline' && el.scrollWidth > el.clientWidth + 2 && s.overflowX === 'visible' && el.clientWidth) out.push(`${el.tagName}.${el.className} "${el.textContent.slice(0, 30)}" is wider than its box`);
      }
      const title = document.querySelector('.cloud-title');
      if (title && !title.closest('[inert]')) {
        const a = title.getBoundingClientRect();
        for (const other of document.querySelectorAll('.screen-title .menu, .screen-title .fan, .screen-title .tagline, .screen-title .wordmark')) {
          const b = other.getBoundingClientRect();
          if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) out.push(`the sign lies on ${other.className}`);
        }
        if (a.bottom > innerHeight + 1) out.push('the sign is below the fold');
      }
      const apart = (a, b) => a.right <= b.left + 2 || b.right <= a.left + 2 || a.bottom <= b.top + 2 || b.bottom <= a.top + 2;
      const menu = document.querySelector('.screen-title .menu');
      // Where the menu or the corner carries something of the offer.
      if (menu && !menu.closest('[inert]') && document.querySelector('.invite-new, .invite-card, .invite-sign')) {
        const m = menu.getBoundingClientRect();
        if (m.bottom > innerHeight + 1 || m.top < -1) out.push(`the menu does not fit (${Math.round(m.top)} to ${Math.round(m.bottom)})`);
        for (const card of document.querySelectorAll('.invite-card, .invite-sign')) {
          const c = card.getBoundingClientRect();
          if (!apart(c, m)) out.push(`${card.className} lies on the menu`);
          if (c.bottom > innerHeight + 1 || c.top < -1) out.push(`${card.className} does not fit (${Math.round(c.top)} to ${Math.round(c.bottom)})`);
        }
      }
      for (const card of document.querySelectorAll('.invite-card.end-card')) {
        if (!card.getClientRects().length) continue;
        // On a phone what the run gave comes first, and the card may be a scroll away: it has to be whole once there.
        const done = document.querySelector('.screen-end .done-list');
        if (done && done.getBoundingClientRect().bottom > card.getBoundingClientRect().top + 1) out.push('the end card stands before what the run gave');
        let box = card.parentElement;
        while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        const from = box?.scrollTop ?? 0;
        if (card.matches('.at-news')) card.scrollIntoView({ block: 'center', behavior: 'instant' });
        const c = card.getBoundingClientRect();
        if (box) setTimeout(() => { box.scrollTop = from; });
        if (c.bottom > innerHeight + 1) out.push('the end card cannot be reached');
        for (const other of document.querySelectorAll('.screen-end .end-actions, .screen-end .killer, .screen-end h1')) {
          if (!apart(c, other.getBoundingClientRect())) out.push(`the end card lies on ${other.className || other.tagName}`);
        }
      }
      const modal = [...document.querySelectorAll('.modal.cloud')].pop();
      for (const b of document.querySelectorAll('.layer:not([inert]) .choice .foot .btn')) {
        const r = b.getBoundingClientRect();
        if (r.bottom > innerHeight || !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) out.push(`"${b.textContent}" is out of sight`);
      }
      return { out, scrolls: modal && !modal.closest('[inert]') ? Math.max(0, modal.scrollHeight - modal.clientHeight) : 0 };
    });
    ok(!wrong.out.length, `${name} at ${size}: ${wrong.out.join('; ')}`);
    if (wrong.scrolls > 4) console.log(`  note ${name} at ${size}: the sheet scrolls by ${wrong.scrolls}px`);
    if (shots) await this.page.screenshot({ path: path.join(shots, `${label}-${String(++shotNumber).padStart(2, '0')}-${name}.png`) });
  }
  async done(what) {
    ok(!this.errors.length, `${what}: no errors (${this.errors.join('; ')})`);
    ok(!this.world.stray.length, `${what}: nothing asked of anyone else (${this.world.stray.join(' ')})`);
    await this.ctx.close();
  }
}

/** The file of the part that is fetched once cloud save is wanted. */
const partOf = (dist) => fs.readdirSync(path.join(dist, 'assets')).find((f) => f.endsWith('.js') && fs.readFileSync(path.join(dist, 'assets', f), 'utf8').includes('Delete the cloud copy?'));

/** A device on `meta`, signed in to `name`. */
async function linked(browser, dist, world, meta, name = 'ann') {
  const d = await (await device(browser, dist, world, { meta })).open();
  await d.sheet();
  await d.signIn(name);
  await d.page.waitForFunction(() => JSON.parse(localStorage.getItem('deadhand.sync') ?? '{}').at, null, { timeout: 8000 });
  return d;
}

// ---------- The journeys ----------

const JOURNEYS = {
  async 'without an app id'(browser, dist, bare) {
    const world = puter();
    const d = await (await device(browser, bare, world, { meta: career() })).open('&puter.auth.token=left.alone');
    ok(d.page.url().includes('left.alone'), 'with no app id the address is left alone');
    await d.press('Settings');
    ok(!/cloud/i.test(await d.text()), 'no cloud save in Settings');
    await d.home();
    ok(await d.page.locator('.cloud-title').count() === 0, 'no sign on the title');
    await d.noCard('no app id');
    ok(!world.calls.length, 'nothing asked of Puter');
    const all = fs.readdirSync(path.join(bare, 'assets')).map((f) => fs.readFileSync(path.join(bare, 'assets', f), 'utf8')).join('');
    ok(!/Puter|cloud-sign|Cloud save|invite-|Sign in and play|this device only/.test(all), 'the build without an app id carries nothing of cloud saves');
    await d.done('without an app id');

    // Today's way to the first fight, which the build with cloud save must not make longer.
    const e = await (await device(browser, bare, puter())).open();
    ok(!(await e.has('Sign in and play')) && !(await e.has('Play on this device only')), 'a newcomer is offered Play, as ever');
    await e.press('Play');
    await e.onScreen('setup');
    await e.press('Start run');
    await e.onScreen('map');
    const node = e.page.locator('button.node.open').first();
    await (phone ? node.tap() : node.click());
    await e.onScreen('combat');
    await e.done('today');
  },

  async 'sign in and first upload'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world, { meta: career() })).open();
    await d.page.waitForTimeout(300);
    ok(await d.page.locator('.cloud-sign').count() === 0 && !world.calls.length, 'off: no sign, and nothing asked of Puter');
    await d.sheet();
    await d.says(/keeps a copy of your save in your own free Puter account/);
    await d.says(/Puter is a separate company/);
    await d.says(/your save stays on this device/);
    ok(!world.calls.length, 'opening the sheet asks nothing of Puter');
    await d.shot('off');

    world.popup = 'hang';
    let opening = d.ctx.waitForEvent('page');
    await d.press('Sign in with Puter');
    let popup = await opening;
    await d.says(/Finish in the Puter window/);
    await d.shot('signing-in');
    await d.press('Cancel');
    await d.says(/window closed before sign-in finished. Nothing has changed/);
    ok(popup.isClosed() || await popup.waitForEvent('close').then(() => true), 'cancel closes the window');
    await d.shot('closed');

    world.popup = 'hang';
    opening = d.ctx.waitForEvent('page');
    await d.press('Sign in with Puter');
    popup = await opening;
    await popup.close();
    await d.says(/window closed before sign-in finished/);
    ok(!/home screen/.test(await d.text()), 'the home screen advice is for the iPhone app alone');

    await d.page.evaluate(() => { window.realOpen = window.open; window.open = () => null; });
    await d.press('Sign in with Puter');
    await d.says(/stopped the Puter window from opening. Allow pop-ups/);
    await d.shot('blocked');
    await d.page.evaluate(() => { window.open = window.realOpen; });

    await d.page.clock.install();
    world.popup = 'hang';
    opening = d.ctx.waitForEvent('page');
    await d.press('Sign in with Puter');
    await opening;
    await d.page.clock.fastForward('05:01');
    await d.says(/Sign-in took too long, so it was stopped/);
    await d.shot('timed-out');
    await d.page.clock.resume();
    ok(!world.calls.length, 'no sign-in, no calls');
    ok((await d.state()) === null, 'and nothing stored about the cloud');

    await d.signIn();
    await d.says('Saved to the cloud just now.');
    await d.says(/Signed in to Puter as/);
    await d.says('ann');
    await d.moment(/Your progress is in the cloud. Sign in to the same Puter account on any device to pick it up/);
    await d.shot('saved');
    const up = held(world);
    ok(up && up.meta.runs === 57 && up.meta.markers === 4321, 'the career is in the account');
    ok(!Object.keys(world.accounts.ann.store).includes('save.2'), 'and nothing is made for a Profile 2 nobody has played');
    ok(!['deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.hints'].some((k) => k in up.doc.bundle), 'without this device settings');
    await d.home();
    await d.signSays('Cloud save: saved');
    await d.shot('title-saved');

    // Nothing at all during fights: no sign, and no calls.
    const before = world.calls.length;
    await d.page.evaluate(() => {
      const g = window.deadhand;
      g.startRun({ character: 'gunslinger', stake: 0, seed: 'FIGHT' });
      g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id);
    });
    await d.page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
    await d.page.waitForTimeout(800);
    ok(await d.page.locator('.cloud-title, .modal.cloud').count() === 0, 'nothing of cloud saves in a fight');
    ok(world.calls.length === before, 'and nothing asked of Puter in a fight');
    await d.done('sign in');
  },

  async 'second device with the same account'(browser, dist) {
    const world = puter();
    const a = await linked(browser, dist, world, career({ markers: 50 }));
    const b = await (await device(browser, dist, world)).open();
    await b.sheet();
    await b.signIn();
    await b.says('Saved to the cloud just now.');
    ok((await b.meta()).runs === 57, 'a new device takes the cloud copy without asking');
    await b.home();
    await b.says('57');

    // Both play on, and both spend the same markers.
    await a.home();
    await a.played({ runs: 2, wins: 1, rooms: ['gunsmith'], markers: -45 });
    await a.saved();
    await b.played({ runs: 3, perks: { old_flame: 1 }, markers: -40 });
    await b.saved();
    await a.saved();
    for (const d of [a, b]) {
      const m = await d.meta();
      ok(m.runs === 62 && m.wins === 10, `both devices count every run (${m.runs}, ${m.wins})`);
    }
    ok(held(world).meta.runs === 62, 'and so does the account');
    await b.says(/Two devices spent the same markers, so Old Flame was sold back/);
    await b.shot('sold-back');
    await b.press('Got it');
    ok(!/sold back/.test(await b.text()), 'the message can be closed');
    await a.done('device a');
    await b.done('device b');
  },

  async 'two careers'(browser, dist) {
    for (const [which, button] of [['here', "Keep only this device's save"], ['cloud', 'Keep only the cloud save'], ['later', 'Decide later'], ['stop', 'Turn cloud save off']]) {
      const world = puter();
      const a = await linked(browser, dist, world, career());
      await a.done('a');
      const cloud = world.accounts.ann.store.save;
      const b = await (await device(browser, dist, world, { meta: career({ runs: 3, wins: 0, markers: 77, characters: ['gunslinger', 'widow'] }) })).open();
      await b.sheet();
      await b.signIn();
      // The player's own sign-in: the question comes straight up.
      await b.says('Which save do you want?');
      await b.says(/Nothing changes until you choose/);
      const cards = await b.page.locator('.cloud-card').allInnerTexts();
      ok(/On this device/.test(cards[0]) && /3 runs/.test(cards[0]) && /0 wins/.test(cards[0]) && /77 markers/.test(cards[0]) && /Widow/.test(cards[0]), `this device's card: ${cards[0]}`);
      ok(/In the cloud/.test(cards[1]) && /57 runs/.test(cards[1]) && /9 wins/.test(cards[1]) && /4321 markers/.test(cards[1]) && /Card Counter/.test(cards[1]) && /3 Jan/.test(cards[1]), `the cloud's card: ${cards[1]}`);
      ok(await b.page.evaluate(() => document.activeElement?.textContent) === (phone ? undefined : 'Decide later') || phone, 'no choice that loses anything holds the ring');
      ok(world.accounts.ann.store.save === cloud && (await b.meta()).runs === 3, 'nothing changes before an answer');
      if (which === 'here') await b.shot('question-first');
      if (which === 'cloud') {
        // An answer that cannot get through says so, changes nothing, and is asked again.
        world.offline = true;
        await b.press(button);
        await b.says(/Your choice could not be finished. If you are asked again, choose again/);
        await b.shot('answer-failed');
        ok((await b.meta()).runs === 3 && world.accounts.ann.store.save === cloud, 'nothing changed');
        world.offline = false;
        await b.press('Close');
        await b.press(/^Sync now/);
        await b.says('Which save do you want?');
      }
      await b.press(button);
      if (which === 'here') {
        await b.page.waitForFunction(() => !document.querySelector('.modal.choice'));
        await b.says('Saved to the cloud just now.');
        ok((await b.meta()).runs === 3 && held(world).meta.runs === 3, 'this device kept, here and in the account');
        ok((await b.before()).runs === 57, 'the cloud save is set aside on this device, as the screen said');
        ok((await b.meta()).characters.includes('counter'), 'characters are kept from both');
        ok(held(world, 'ann', 'save.before')?.meta.runs === 57, 'and in the account');
      } else if (which === 'cloud') {
        await b.page.waitForFunction(() => !document.querySelector('.modal.choice'));
        await b.page.waitForFunction(() => JSON.parse(localStorage.getItem('deadhand.meta')).runs === 57);
        ok((await b.before()).runs === 3, "this device's save is set aside, as the screen said");
        ok((await b.meta()).characters.includes('widow'), 'characters are kept from both');
      } else if (which === 'later') {
        await b.home();
        await b.signSays('Cloud save needs your choice');
        ok((await b.meta()).runs === 3 && world.accounts.ann.store.save === cloud, 'deciding later changes nothing');
        await b.shot('title-question');
        await b.reload();
        await b.signSays('Cloud save needs your choice');
        ok(await b.page.locator('.modal').count() === 0, 'it is not put up unasked');
        await b.press('Cloud save needs your choice');
        await b.says('Which save do you want?');
        await b.press('Decide later');
        await b.sheet();
        await b.says(/Nothing is copied until you choose/);
        await b.shot('ask-in-sheet');
      } else {
        await b.page.waitForFunction(() => !document.querySelector('.modal.choice'));
        await b.says('Sign out');
        ok((await b.state()).on === false && (await b.meta()).runs === 3 && world.accounts.ann.store.save === cloud, 'turned off, and neither copy touched');
        await b.home();
        ok(await b.page.locator('.cloud-sign').count() === 0, 'no sign once it is off');
      }
      await b.done(`two careers, ${which}`);
    }
  },

  async 'two different runs'(browser, dist) {
    for (const choice of ['here', 'cloud']) {
      const world = puter();
      const a = await linked(browser, dist, world, career());
      const b = await (await device(browser, dist, world)).open();
      await b.sheet();
      await b.signIn();
      await b.says('Saved to the cloud just now.');
      await b.home();
      await a.home();
      await a.run('gunslinger', 'AAAA');
      await a.saved();
      await b.run('counter', 'BBBB');
      // Either the game has already looked and the sign asks, or it has not yet and Sync now brings the question.
      await b.page.waitForTimeout(600);
      if (/needs your choice/.test(await b.sign())) await b.press('Cloud save needs your choice');
      else await b.syncNow();
      await b.says('Which run do you finish?');
      const cards = await b.page.locator('.cloud-card').allInnerTexts();
      ok(/Card Counter, act 1/.test(cards[0]) && /Gunslinger, act 1/.test(cards[1]), `each card names its run: ${cards.join(' | ')}`);
      if (choice === 'here') await b.shot('question-runs');
      await b.press(choice === 'here' ? 'Finish this run' : 'Finish the cloud run');
      await b.page.waitForFunction(() => !document.querySelector('.modal.choice'));
      const want = choice === 'here' ? 'counter' : 'gunslinger';
      await b.page.waitForFunction((c) => JSON.parse(localStorage.getItem('deadhand.run')).character === c, want);
      // The title itself can add to what there is to copy (a word met in the Codex), so either is right.
      await b.signSays(/Cloud save: (saved|copying shortly)/);
      ok(held(world).run.character === want, 'the account holds the run chosen');
      ok((await b.meta()).runs === 58, `the other run is booked once (${(await b.meta()).runs})`);
      const aside = JSON.parse(await b.stored('deadhand.before-move'))['deadhand.run'];
      ok(aside?.includes(choice === 'cloud' ? 'BBBB' : 'AAAA'), `the side not chosen is set aside, as the screen said (${choice})`);
      await a.done('runs a');
      await b.done('runs b');
    }
  },

  async 'another account'(browser, dist) {
    for (const [hasSave, button] of [[true, /^Use that account/], [true, /^Copy this save to/], [false, /^Copy this save to/]]) {
      const world = puter();
      world.accounts.bob.username = 'Robert-with-a-very-long-name-<img src=x>-‮indeed';
      if (hasSave) { const other = await linked(browser, dist, world, career({ runs: 12, markers: 5 }), 'bob'); await other.done('bob'); }
      const theirs = world.accounts.bob.store.save;
      const d = await linked(browser, dist, world, career());
      await d.says('Saved to the cloud just now.');
      await d.press('Sign out');
      await d.says(/You are signed out of Puter/);
      if (!hasSave) await d.shot('signed-out');
      ok((await d.meta()).runs === 57, 'signing out keeps the save');
      await d.signIn('bob');
      await d.says('A different Puter account');
      await d.says(/Last time you were signed in to Puter as ann\. You are now signed in as Robert-with-a-very-long…(?!\.)/);
      ok(await d.page.locator('.modal img').count() === 0, "an account's name is shown as text");
      if (hasSave) await d.says(/12 runs/); else await d.says('No save yet.');
      await d.shot(hasSave ? 'question-account' : 'question-account-empty');
      if (String(button).includes('Use')) {
        // The copy that is linked is in the other account: nothing is deleted, and the reason is said.
        await d.press('Decide later');
        const mine = world.accounts.ann.store.save;
        await d.press('Delete the cloud copy');
        await d.press('Delete the cloud copy');
        await d.says(/Nothing was deleted. This copy is in another Puter account than the one you are signed in to. To delete it, sign out, then sign in as ann\./);
        await d.shot('delete-other-account');
        ok(world.accounts.ann.store.save === mine && world.accounts.bob.store.save === theirs, 'nothing was deleted');
        await d.press('Choose which save to keep');
      }
      await d.press(button);
      await d.page.waitForFunction(() => !document.querySelector('.modal.choice'));
      await d.says('Saved to the cloud just now.');
      if (String(button).includes('Use')) {
        ok((await d.meta()).runs === 12 && (await d.before()).runs === 57, "the account's save is here, and this device's set aside");
        ok(world.accounts.bob.store.save === theirs, 'the account is left as it was');
      } else {
        ok((await d.meta()).runs === 57 && held(world, 'bob').meta.runs === 57, "this device's save is in the account");
      }
      ok(held(world).meta.runs === 57, 'the first account is left alone');
      await d.done('another account');
    }
  },

  async 'a save with nothing in it, another account'(browser, dist) {
    const world = puter();
    const other = await linked(browser, dist, world, career({ runs: 12, markers: 5 }), 'bob');
    await other.done('bob');
    const d = await linked(browser, dist, world, career({ runs: 0, wins: 0, markers: 0, history: [] }));
    await d.press('Sign out');
    // With an earlier copy set aside, the engine does not let an empty save push it out.
    await d.page.evaluate(() => localStorage.setItem('deadhand.before-move', JSON.stringify({ 'deadhand.meta': '{"version":3,"runs":9}' })));
    await d.signIn('bob');
    await d.says('A different Puter account');
    await d.says(/You are now signed in as bob\./);
    await d.says(/This device has no finished run or purchase yet, so no copy of it is kept/);
    await d.press(/^Use that account/);
    await d.page.waitForFunction(() => JSON.parse(localStorage.getItem('deadhand.meta')).runs === 12);
    ok((await d.before()).runs === 9, 'and the earlier copy is still the one set aside');
    await d.done('nothing to keep');
  },

  async 'offline, allowance, expired, email, newer'(browser, dist) {
    const world = puter();
    const d = await linked(browser, dist, world, career());
    await d.says('Saved to the cloud just now.');

    world.offline = true;
    await d.home();
    await d.played({ runs: 1 });
    await d.signSays('Cloud save: waiting for a connection');
    await d.shot('title-offline');
    await d.sheet();
    await d.says(/Puter cannot be reached just now. Your progress is saved on this device/);
    await d.shot('offline');
    world.offline = false;
    await d.press(/^Sync now/);
    await d.says('Saved to the cloud just now.');
    ok(held(world).meta.runs === 58, 'back online, it is copied');

    world.failWrite = 'insufficient_funds';
    await d.home();
    await d.played({ runs: 1 });
    await d.syncNow();
    await d.says(/run out of room or allowance/);
    await d.shot('allowance');
    ok(held(world).meta.runs === 58 && (await d.meta()).runs === 59, 'nothing lost on either side');
    await d.home();
    await d.signSays('Cloud save: puter account is full');
    world.failWrite = '';

    world.fail = 'email_confirmation_required';
    await d.syncNow();
    await d.says(/confirm your email|wants your email address confirmed first/);
    await d.shot('email');
    await d.home();
    await d.signSays('Cloud save: confirm your email');
    world.fail = '';
    world.app = 'app-some-other';
    await d.syncNow();
    await d.says(/this sign-in is for a different app/);
    world.app = undefined;
    world.fail = 'some_refusal';
    await d.syncNow();
    await d.says(/Puter would not take the save just now/);
    world.fail = '';

    world.revoke();
    await d.syncNow();
    await d.says(/You are signed out of Puter/);
    await d.shot('expired');
    await d.home();
    // Back on the title with the session over, the card asks, where the sign was.
    await d.cardSays('Sign in again to keep saving to the cloud.');
    await d.shot('title-signed-out');
    await d.sheet();
    await d.signIn();
    await d.says('Saved to the cloud just now.');
    ok(held(world).meta.runs === 59, 'signed in again, it goes on');

    const keep = world.accounts.ann.store.save;
    world.accounts.ann.store.save = pack({ ...held(world).doc, format: 2 });
    const newer = world.accounts.ann.store.save;
    await d.home();
    await d.syncNow();
    await d.says(/This copy of Deadhand is older than your save/);
    await d.shot('newer');
    ok(world.accounts.ann.store.save === newer, 'the newer copy is left alone');
    await d.home();
    await d.signSays('Cloud save: stopped until the game is updated');
    await d.shot('title-newer');
    world.accounts.ann.store.save = keep;
    await d.done('troubles');
  },

  async 'broken, gone, moved'(browser, dist) {
    const world = puter();
    const d = await linked(browser, dist, world, career());
    await d.says('Saved to the cloud just now.');

    world.accounts.ann.store.save = 'not a save';
    await d.syncNow();
    await d.says('The cloud copy is broken');
    await d.says('Cannot be read.');
    await d.shot('question-damaged');
    await d.press('Replace it with this save');
    await d.page.waitForFunction(() => !document.querySelector('.modal.choice'));
    await d.says('Saved to the cloud just now.');
    ok(held(world).meta.runs === 57, 'replaced with this device');

    delete world.accounts.ann.store.save;
    await d.home();
    await d.reload();
    await d.signSays('Cloud save: checking the cloud copy');
    await d.sheet();
    await d.says(/seems to be missing/);
    await d.shot('checking');
    await d.press(/^Sync now/);
    await d.says('The cloud copy is gone');
    await d.says('Nothing there.');
    await d.shot('question-gone');
    await d.press('Make a new cloud copy');
    await d.page.waitForFunction(() => !document.querySelector('.modal.choice'));
    await d.says('Saved to the cloud just now.');
    ok(held(world)?.meta.runs === 57, 'a new copy is made');

    // The first time round, the save brought in is kept; the second, another is brought in and turned down.
    for (const [button, brought] of [['Keep the save that is here', 30], ['Go back to the cloud save', 8]]) {
      // As Move progress does it: what was here is set aside and the code's save takes its place.
      await d.home();
      await d.page.evaluate((runs) => {
        const m = JSON.parse(localStorage.getItem('deadhand.meta'));
        localStorage.setItem('deadhand.before-move', JSON.stringify({ 'deadhand.meta': JSON.stringify(m), 'test.mark': String(Math.random()) }));
        localStorage.setItem('deadhand.meta', JSON.stringify({ ...m, runs }));
      }, brought);
      await d.reload();
      await d.press('Cloud save needs your choice');
      await d.says('Which save stays?');
      if (brought === 30) await d.shot('question-moved');
      await d.press(button);
      await d.page.waitForFunction(() => !document.querySelector('.modal.choice'));
      await d.page.waitForFunction(() => JSON.parse(localStorage.getItem('deadhand.meta')).runs === 30);
      ok(held(world).meta.runs === 30, 'the account and this device agree');
      if (brought === 8) ok((await d.before()).runs === 8, 'the save turned down is set aside, as the screen said');
    }
    await d.done('broken, gone, moved');
  },

  async 'guest, turn off, sign out, delete'(browser, dist) {
    const world = puter();
    world.accounts.ann.temp = true;
    const d = await linked(browser, dist, world, career());
    await d.says(/You are a guest at Puter. This cloud copy is lost when your guest visit ends/);
    await d.says(/full account at puter.com/);
    await d.shot('guest');
    await d.home();
    await d.signSays('Cloud save: saved for this guest visit only');
    await d.shot('title-guest');
    world.accounts.ann.temp = false;

    await d.sheet();
    await d.press('Turn cloud save off');
    await d.says(/Turn on cloud save/);
    ok((await d.state()).on === false && !!world.accounts.ann.store.save, 'off: the copy stays in the account');
    const calls = world.calls.length;
    await d.home();
    await d.reload();
    await d.page.waitForTimeout(600);
    ok(world.calls.length === calls && await d.page.locator('.cloud-sign').count() === 0, 'off stays off, and asks nothing');
    // Turning it off does not silence the card, and what it says is true of a copy left in the account.
    await d.cardSays('Cloud save is off, so new progress is kept only on this device.');
    await d.cardSays(/You have 57 runs, 9 wins and 4321 markers here/);
    await d.shot('card-off');
    await d.sheet();
    await d.shot('off-signed-in');
    await d.press('Turn on cloud save');
    await d.says('Saved to the cloud just now.');
    // Profile 2's round comes after Profile 1's. Over before a copy of its own is put in the account, or it takes it.
    for (let seen = -1; seen !== world.calls.length;) { seen = world.calls.length; await d.page.waitForTimeout(500); }
    await d.page.waitForFunction(() => !localStorage.getItem('deadhand2.sync.lease'));

    // Every key the account can hold, Profile 2's as an earlier visit elsewhere would have left them.
    const keys = ['save', 'save.before', 'save.2', 'save.2.before'];
    for (const k of keys.slice(1)) world.accounts.ann.store[k] ??= world.accounts.ann.store.save;
    await d.press('Delete the cloud copy');
    await d.says('Delete the cloud copy?');
    await d.says(/The save on this device stays/);
    await d.shot('delete');
    await d.press('Keep the cloud copy');
    ok(!!world.accounts.ann.store.save, 'kept');
    world.offline = true;
    await d.press('Delete the cloud copy');
    await d.press('Delete the cloud copy');
    await d.says(/The cloud copy was not deleted. Try again later/);
    ok(!!world.accounts.ann.store.save && (await d.state()).on === true, 'nothing changed');
    world.offline = false;
    // Another tab in the middle of a round: it would write the copy back.
    await d.page.evaluate(() => localStorage.setItem('deadhand.sync.lease', JSON.stringify({ tab: 'another', until: Date.now() + 50_000 })));
    await d.press('Delete the cloud copy');
    await d.press('Delete the cloud copy');
    await d.says(/Another tab of the game is using cloud save, so nothing was deleted/);
    ok(!!world.accounts.ann.store.save, 'nothing was deleted');
    await d.page.evaluate(() => localStorage.removeItem('deadhand.sync.lease'));
    await d.press('Delete the cloud copy');
    await d.press('Delete the cloud copy');
    await d.says(/The cloud copy is deleted and cloud save is off. Your save is still on this device/);
    await d.shot('deleted');
    ok(keys.every((k) => !world.accounts.ann.store[k]), 'every copy of both profiles is gone from the account');
    ok((await d.meta()).runs === 57 && (await d.state()) === null, 'and the save is still here');

    await d.press('Sign out');
    await d.says('Sign in with Puter');
    ok(await d.stored('puter.deadhand.token') === null, 'signing out forgets the sign-in');
    await d.done('guest and leaving');
  },

  async 'launched by Puter'(browser, dist) {
    const world = puter();
    const token = world.token('ann');
    const src = `${GAME}/?debug=1&puter.app_instance_id=i-1&puter.app.id=${APP}&puter.auth.token=${token}`;
    world.frame = `<!doctype html><body style="margin:0"><iframe style="border:0;width:100vw;height:100vh" allow="screen-wake-lock; autoplay; gamepad" src="${src.replace(/&/g, '&amp;')}"
      sandbox="allow-forms allow-modals allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts"></iframe>`;
    const d = await device(browser, dist, world);
    await d.page.goto('https://desktop.puter.com/');
    const frame = await (await d.page.waitForSelector('iframe')).contentFrame();
    await frame.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
    await frame.locator('.cloud-title', { hasText: 'Cloud save: saved' }).waitFor();
    ok(await frame.locator('.invite-card, .invite-new').count() === 0, 'signed in already: nothing is offered inside Puter');
    ok(!frame.url().includes('puter.auth.token'), 'the token is out of the address');
    ok(!!world.accounts.ann.store.save, 'on without being asked, inside Puter');
    await d.shot('puter-frame');

    // Turned off there, it stays off at the next launch.
    await frame.getByRole('button', { name: /^Cloud save:/ }).click();
    await frame.getByRole('button', { name: 'Turn cloud save off' }).click();
    await frame.getByRole('button', { name: 'Turn on cloud save' }).waitFor();
    const calls = world.calls.length;
    await d.page.reload();
    const again = await (await d.page.waitForSelector('iframe')).contentFrame();
    await again.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
    await again.waitForTimeout(800);
    ok(world.calls.length === calls && await again.locator('.cloud-title, .invite-card, .invite-new').count() === 0, 'turned off stays off inside Puter');
    await d.done('puter frame');
  },

  async 'a link with a token'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world, { meta: career() })).open(`&puter.app_instance_id=i-1&puter.app.id=${APP}&puter.auth.token=${world.token('bob')}`);
    await d.signSays(/A link tried to sign this game in to Puter. It was ignored/);
    ok(!d.page.url().includes('puter.auth.token') && !world.calls.length && !(await d.stored('puter.deadhand.token')), 'ignored, and out of the address');
    await d.shot('refused');
    await d.press('Got it');
    ok(await d.page.locator('.cloud-refused').count() === 0, 'said once');
    await d.done('refused');
  },

  async 'iPhone home screen app'(browser, dist) {
    const app = { standalone: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' };
    const doubt = /may not be able to answer/;
    // Signing in from the home screen is known to work, so someone there is asked as everyone else is.
    const world = puter();
    const fresh = await (await device(browser, dist, world, app)).open();
    await fresh.ready('Sign in and play');
    ok(await fresh.has('Play on this device only') && !(await fresh.has('Play')), 'someone new is asked to sign in');
    await fresh.shot('iphone-new');
    await fresh.tapName('Sign in and play');
    await fresh.onScreen('setup');
    await fresh.moment(/Your progress is in the cloud/);
    await fresh.done('iphone, new');

    const w2 = puter();
    const d = await (await device(browser, dist, w2, { meta: career(), ...app })).open();
    await d.cardSays('57 runs, 9 wins and 4321 markers are kept only on this device.');
    await d.ready('Move to the cloud');
    await d.shot('iphone-card');
    // A window the player closes is a change of mind, not a failure.
    await d.sheet();
    ok(!doubt.test(await d.text()), 'no doubt is cast on the window');
    await d.shot('iphone-sheet');
    w2.popup = 'close';
    await d.press('Sign in with Puter');
    await d.says(/window closed before sign-in finished/);
    ok(!/Move progress works/.test(await d.text()) && !doubt.test(await d.text()), 'nothing about another way after a closed window');
    // One that fails or runs out of time is offered the code instead.
    await d.page.clock.install();
    w2.popup = 'hang';
    const opening = d.ctx.waitForEvent('page');
    await d.press('Sign in with Puter');
    await opening;
    await d.page.clock.fastForward('05:01');
    await d.says(/Sign-in took too long, so it was stopped/);
    await d.says('Move progress works without signing in.');
    ok(!doubt.test(await d.text()), 'and no more than that');
    await d.shot('iphone-timed-out');
    await d.page.clock.resume();
    await d.press('Move progress');
    await d.says(/Copy my code/);
    await d.home();
    w2.popup = 'ok';
    await d.reload();
    await d.ready('Move to the cloud');
    await d.tapName('Move to the cloud');
    await d.moment(/Your progress is in the cloud/);
    await d.signSays('Cloud save: saved');
    ok(held(w2).meta.runs === 57, 'the career is in the account');
    await d.done('iphone, a save here');

    const e = await (await device(browser, dist, puter(), { meta: career({ runs: 0, wins: 0, markers: 5 }), ...app })).open();
    await e.die();
    await e.cardSays(/only on this device/);
    await e.shot('iphone-end');
    await e.done('iphone, the end of a first run');
  },

  async 'keyboard and controller'(browser, dist) {
    const world = puter();
    const a = await linked(browser, dist, world, career());
    await a.done('a');
    const d = await (await device(browser, dist, world, { meta: career({ runs: 3, markers: 77 }), pad: true })).open();
    const focus = () => d.page.evaluate(() => (document.activeElement === document.body ? '' : document.activeElement?.textContent ?? ''));
    const inTop = () => d.page.evaluate(() => [...document.querySelectorAll('.deadhand > .layer:not([inert])')].pop().contains(document.activeElement));
    const pad = async (button) => {
      await d.page.evaluate((b) => window.padButton(b, true), button);
      await d.page.waitForTimeout(90);
      await d.page.evaluate((b) => window.padButton(b, false), button);
      await d.page.waitForTimeout(90);
    };
    const [A, B, UP, DOWN, LEFT, RIGHT] = [0, 1, 12, 13, 14, 15];
    const reach = async (step, want, dirs) => {
      for (let i = 0; i < 80; i++) {
        if (want.test(await focus())) return;
        await step(dirs[Math.floor(i / 20) % dirs.length]);
      }
      throw new Error(`FAILED: could not reach ${want}; on ${await focus()}`);
    };
    const key = (k) => d.page.keyboard.press(k);
    // Keyboard alone, from the title to signed in and a question answered.
    await d.cardSays('3 runs, 9 wins and 77 markers are kept only on this device.');
    await reach(key, /^Not now$/, ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp']);
    await reach(key, /^Settings$/, ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']);
    await key('Enter');
    await reach(key, /^Cloud save$/, ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft']);
    await key('Enter');
    await d.page.locator('.modal.cloud').getByText('Sign in with Puter').waitFor();
    ok(/Sign in with Puter/.test(await focus()), `the ring starts on sign in: ${await focus()}`);
    await key('Enter');
    await d.says('Which save do you want?');
    await d.page.waitForTimeout(200);
    ok(/Decide later/.test(await focus()), `the ring starts on Decide later: ${await focus()}`);
    await reach(key, /^Keep only the cloud save$/, ['ArrowUp', 'ArrowRight', 'ArrowUp', 'ArrowLeft']);
    await d.shot('keyboard-ring');
    await key('Escape');
    await d.page.waitForTimeout(300);
    ok(await inTop(), `Escape leaves the question and keeps the ring on the sheet: ${await d.page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))}`);
    await key('Escape');
    await key('Escape');
    // The controller: to the sign, the question, back, and into the sheet.
    await reach(pad, /needs your choice/, [LEFT, UP, DOWN, LEFT]);
    await d.shot('pad-title');
    await pad(A);
    await d.says('Which save do you want?');
    await reach(pad, /Keep only this device's save/, [UP, LEFT, UP, RIGHT]);
    await pad(B);
    ok(await d.page.locator('.modal.choice').count() === 0, 'back is deciding later');
    ok((await d.meta()).runs === 3, 'and changes nothing');
    await reach(pad, /needs your choice/, [LEFT, UP, DOWN, LEFT]);
    await pad(A);
    await reach(pad, /Keep only this device's save/, [UP, LEFT, UP, RIGHT]);
    await pad(A);
    await d.page.waitForFunction(() => !document.querySelector('.modal.choice'));
    await d.signSays('Cloud save: saved');
    await reach(pad, /Cloud save: saved/, [LEFT, UP, DOWN, LEFT]);
    await pad(A);
    await d.page.locator('.modal.cloud').waitFor();
    await d.page.waitForTimeout(200);
    ok(await inTop(), 'the ring is on the sheet');
    await reach(pad, /^Sign out$/, [DOWN, RIGHT, DOWN, LEFT]);
    await pad(A);
    await d.says(/You are signed out of Puter/);
    await d.page.waitForTimeout(200);
    ok(await inTop(), `the ring stays on the sheet when its buttons change: ${await focus()}`);
    // A browser that will not open a window for a controller says what to do.
    await d.page.evaluate(() => { window.open = () => null; });
    await reach(pad, /Sign in with Puter/, [UP, DOWN, LEFT, RIGHT]);
    await pad(A);
    await d.says(/opens that window only for a click, a tap or a key press, not for a controller/);
    await d.shot('pad-blocked');
    await d.done('keyboard and controller');
  },

  async 'the game starts whatever happens'(browser, dist) {
    const world = puter();
    const chunk = fs.readdirSync(path.join(dist, 'assets')).find((f) => f.endsWith('.js') && fs.readFileSync(path.join(dist, 'assets', f), 'utf8').includes('Delete the cloud copy?'));
    ok(chunk, 'the screens are a chunk of their own');
    ok(!fs.readFileSync(path.join(dist, 'index.html'), 'utf8').includes(chunk), 'not loaded with the page');
    world.lose = (file) => file.endsWith(chunk);
    const d = await (await device(browser, dist, world, { meta: career(), init: "localStorage.setItem('deadhand.sync', '{\"on\":true,\"device\":\"x\",\"bases\":[],\"n\":0,\"seen\":{}}')" })).open();
    await d.page.locator('.screen-title').waitFor();
    await d.cardSays(/Cloud save could not be loaded. Check your connection, then reload the game/);
    await d.press('Not now');
    await d.noCard('put away though nothing loaded');
    await d.sheet();
    await d.says(/Cloud save could not be loaded. Check your connection, then reload the game/);
    await d.shot('not-loaded');
    d.errors.length = 0;
    await d.done('chunk missing');
    // Puter never answering holds nothing up.
    const w2 = puter();
    const e = await (await device(browser, dist, w2, { meta: career() })).open();
    await e.sheet();
    await e.signIn();
    await e.says('Saved to the cloud just now.');
    await e.home();
    await e.ctx.route('https://api.puter.com/**', () => {});
    await e.reload();
    await e.press('Play');
    await e.page.locator('.screen-setup').waitFor();
    checks++;
    await e.done('Puter silent');
  },

  // ---------- Putting cloud save to the player ----------

  async 'new: sign in and play'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world)).open();
    await d.ready('Sign in and play');
    await d.says('Free, with an account at Puter, a separate company. Pick up your progress on any device.');
    ok(await d.has('Play on this device only') && !(await d.has('Play')), 'two ways to play, and the usual Play is the first of them');
    ok(await d.page.getByRole('button', { name: /Learn to play/ }).isVisible(), 'the lesson stays in view, and asks for nothing');
    await d.noCard('someone new');
    ok(await d.page.locator('.invite-sign, .cloud-title').count() === 0, 'and no sign in the corner');
    const box = await d.button('Play on this device only').boundingBox();
    ok(box.height >= (phone ? 40 : 32) && box.width >= 150, `the quiet button is of a size to press (${Math.round(box.width)}x${Math.round(box.height)})`);
    ok(!world.calls.length && d.windows() === 0, 'nothing is asked of Puter before a press');
    if (!phone) ok(/Sign in and play/.test(await d.focus()), `the ring starts on it: ${await d.focus()}`);
    await d.shot('new');
    await d.tapName('Sign in and play');
    await d.onScreen('setup');
    await d.moment('Your progress is in the cloud. Sign in to the same Puter account on any device to pick it up.');
    ok(d.windows() === 1, 'one window, opened by that one press');
    await d.shot('new-signed-in');
    await d.press('Start run');
    await d.onScreen('map');
    const node = d.page.locator('button.node.open').first();
    await (phone ? node.tap() : node.click());
    await d.onScreen('combat');
    await d.page.evaluate(() => window.deadhand.goto('title'));
    // A first copy has just gone up, so a run started straight after may wait its turn.
    await d.signSays(/Cloud save: (saved|copying shortly)/);
    ok(await d.has('Continue') && !(await d.has('Sign in and play')), 'signed in: the usual title');
    await d.noCard('signed in');
    await d.done('new: sign in and play');
  },

  async 'new: an account that holds a save already'(browser, dist) {
    const world = puter();
    const a = await linked(browser, dist, world, career());
    await a.done('a');
    const d = await (await device(browser, dist, world)).open();
    await d.ready('Sign in and play');
    await d.tapName('Sign in and play');
    await d.page.waitForFunction(() => window.deadhand.meta.value.runs === 57);
    await d.moment(/Your progress is in the cloud/);
    await d.page.waitForTimeout(500);
    await d.onScreen('title');
    ok(await d.has('Play') && !(await d.has('Sign in and play')), 'their own title, with Play');
    await d.signSays('Cloud save: saved');
    await d.noCard('signed in');
    ok(held(world).meta.runs === 57, 'the account is as it was');
    await d.shot('came-down');
    await d.done('new: an account that holds a save');
  },

  async 'new: this device only'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world)).open();
    await d.ready('Sign in and play');
    await d.tapName('Play on this device only');
    await d.onScreen('setup');
    ok(await d.stored('puter.deadhand.choice') === 'device', 'the answer is kept');
    await d.page.evaluate(() => window.deadhand.goto('title'));
    await d.button('Keep your progress safe').waitFor();
    ok(await d.has('Play') && !(await d.has('Sign in and play')), 'the usual title');
    await d.noCard('answered just now');
    await d.shot('device-only');
    await d.tapName('Keep your progress safe');
    await d.says(/keeps a copy of your save in your own free Puter account/);
    await d.press('Close');
    await d.reload();
    await d.cardSays('Your progress is kept only on this device.');
    await d.shot('device-only-next-visit');
    ok(!world.calls.length && d.windows() === 0, 'and nothing went to Puter');
    await d.done('new: this device only');
  },

  async 'new: daily and the lesson ask first, once'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world)).open();
    await d.ready('Sign in and play');
    const daily = async (e) => { const b = e.page.locator('.screen-title button.daily').first(); await (phone ? b.tap() : b.click()); };
    await daily(d);
    await d.says('Before you play');
    await d.says('Sign in and pick up your progress on any device. It is free, with an account at Puter, a separate company.');
    await d.ready('Sign in and play');
    ok(await d.has('Play on this device only'), 'the same two ways');
    await d.shot('ask');
    await d.page.keyboard.press('Escape');
    await d.onScreen('title');
    ok(await d.stored('puter.deadhand.choice') === null, 'closing it answers nothing');
    await d.page.waitForTimeout(400);
    await daily(d);
    await d.onScreen('map');
    await d.done('ask once');

    const e = await (await device(browser, dist, puter())).open();
    await e.ready('Sign in and play');
    await daily(e);
    await e.tapName('Play on this device only');
    await e.onScreen('map');
    ok(await e.stored('puter.deadhand.choice') === 'device', 'answered from the question');
    await e.done('ask, device only');

    const w3 = puter();
    const f = await (await device(browser, dist, w3)).open();
    await f.ready('Sign in and play');
    await daily(f);
    await f.ready('Sign in and play');
    await f.tapName('Sign in and play');
    await f.onScreen('map');
    await f.moment(/Your progress is in the cloud/);
    await f.done('ask, sign in');

    // The lesson's own "Play for real" starts a newcomer's first run, so it asks too.
    const g = await (await device(browser, dist, puter())).open();
    await g.ready('Sign in and play');
    await g.page.evaluate(() => window.deadhand.startPractice());
    for (let i = 0; i < 12 && !(await g.page.getByRole('button', { name: 'Play for real' }).count()); i++) {
      await g.page.evaluate(() => window.deadhand.skipStep());
      await g.page.waitForTimeout(250);
    }
    await g.page.waitForTimeout(800);
    await g.press('Play for real');
    await g.says('Before you play');
    await g.tapName('Play on this device only');
    await g.onScreen('map');
    await g.done('ask after the lesson');
  },

  async 'new: a closed, refused or waiting window'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world)).open();
    await d.ready('Sign in and play');
    world.popup = 'close';
    await d.tapName('Sign in and play');
    await d.says(/The window closed before sign-in finished. Nothing has changed./);
    ok(await d.has('Sign in and play') && await d.has('Play on this device only'), 'back to the same choice');
    ok(await d.stored('deadhand.sync') === null, 'with nothing changed');
    await d.shot('new-closed');

    world.popup = 'hang';
    let opening = d.ctx.waitForEvent('page');
    await d.tapName('Sign in and play');
    let popup = await opening;
    await d.says('Finish signing in in the Puter window.');
    ok(await d.has('Show the window') && await d.has('Play on this device only'), 'waiting, with a way out');
    await d.shot('new-signing');
    await popup.close();
    await d.says(/The window closed before sign-in finished/);

    opening = d.ctx.waitForEvent('page');
    await d.tapName('Sign in and play');
    popup = await opening;
    const shut = popup.waitForEvent('close');
    await d.tapName('Play on this device only');
    await d.onScreen('setup');
    if (!popup.isClosed()) await shut;
    ok(await d.stored('deadhand.sync') === null, 'giving up the window signs nobody in');
    await d.done('closed and waiting');

    const e = await (await device(browser, dist, puter())).open();
    await e.ready('Sign in and play');
    await e.page.evaluate(() => { window.open = () => null; });
    await e.tapName('Sign in and play');
    await e.says('Your browser stopped the Puter window from opening, so this plays on this device.');
    ok(await e.has('Play') && await e.has('Try signing in again') && !(await e.has('Sign in and play')), 'Play is the button at once');
    if (!phone) ok(/Play/.test(await e.focus()), `and it has the ring: ${await e.focus()}`);
    await e.shot('new-refused');
    await e.tapName('Play');
    await e.onScreen('setup');
    await e.done('refused');
  },

  async 'new: offline'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world)).open();
    await d.ready('Sign in and play');
    await d.ctx.setOffline(true);
    await d.says('You are offline, so this plays on this device. You can sign in once you are online.');
    ok(await d.has('Play') && !(await d.has('Sign in and play')), 'Play, at once');
    await d.shot('offline');
    await d.ctx.setOffline(false);
    await d.ready('Sign in and play');
    await d.ctx.setOffline(true);
    await d.says(/You are offline/);
    await d.tapName('Play');
    await d.onScreen('setup');
    ok(!world.calls.length && d.windows() === 0, 'nothing tried');
    await d.ctx.setOffline(false);
    await d.done('offline');

    const e = await (await device(browser, dist, puter(), { meta: career() })).open();
    await e.cardSays(/are kept only on this device/);
    await e.ctx.setOffline(true);
    await e.cardSays('You are offline. Signing in needs a connection.');
    ok(await e.button('Move to the cloud').evaluate((b) => b.classList.contains('off')), 'the card says so and waits');
    await e.shot('card-offline');
    await e.tapName('Play');
    await e.onScreen('setup');
    await e.ctx.setOffline(false);
    await e.done('offline with a save');
  },

  async 'new: a slow part'(browser, dist) {
    const world = puter();
    world.slow = (file) => file.endsWith(partOf(dist));
    const d = await (await device(browser, dist, world)).open();
    await d.button('Sign in and play').waitFor();
    ok(await d.button('Sign in and play').evaluate((b) => b.classList.contains('off')), 'not ready: it cannot be pressed yet');
    await d.says('Cloud save is slow to load, so you can play on this device now.');
    ok(await d.has('Play') && !(await d.has('Sign in and play')), 'after two seconds the usual Play');
    await d.shot('slow');
    await d.page.waitForTimeout(3000);
    ok(await d.has('Play') && !(await d.has('Sign in and play')), 'and it is not swapped back when the part arrives');
    await d.tapName('Play');
    await d.onScreen('setup');
    ok(await d.stored('puter.deadhand.choice') === null, 'nothing was chosen for them');
    await d.done('slow part');
  },

  async 'new: a slow part, under a finger'(browser, dist) {
    const world = puter();
    world.slow = (file) => file.endsWith(partOf(dist));
    const d = await (await device(browser, dist, world)).open();
    await d.button('Sign in and play').waitFor();
    const box = await d.button('Sign in and play').boundingBox();
    await d.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await d.page.mouse.down();
    await d.page.waitForTimeout(2600);
    ok(await d.has('Sign in and play'), 'held: the button is not swapped under the finger');
    await d.page.mouse.up();
    await d.says(/Cloud save is slow to load/);
    ok(await d.has('Play'), 'let go, and then it is');
    await d.onScreen('title');
    await d.done('slow part, held');
  },

  async 'nothing to offer: no storage, a newer save'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world, { init: "Object.defineProperty(window, 'localStorage', { get() { throw new Error('refused'); } });" })).open();
    await d.says('This browser is not saving anything right now, so cloud save is not available.');
    ok(await d.has('Play') && !(await d.has('Sign in and play')), 'the usual Play');
    await d.noCard('nothing is kept');
    await d.tapName('Play');
    await d.onScreen('setup');
    d.errors.length = 0;
    await d.done('no storage');

    const e = await (await device(browser, dist, world, { meta: career({ version: 99 }) })).open();
    await e.button('Update now').waitFor();
    await e.noCard('a newer save');
    ok(await e.page.locator('.invite-new, .invite-sign').count() === 0, 'nothing is offered over a newer save');
    ok(!world.calls.length, 'nothing asked of Puter');
    await e.done('newer save');
  },

  async 'a save here: the card, on every load'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world, { meta: career() })).open();
    const play = () => d.button('Play').boundingBox();
    const before = await play();
    await d.cardSays('57 runs, 9 wins and 4321 markers are kept only on this device.');
    await d.cardSays('Free and optional. It uses your account at Puter, a separate company.');
    await d.cardSays(/A browser can clear saved games/);
    await d.ready('Move to the cloud');
    ok(await d.has('Not now') && await d.has('Play'), 'the card, and the usual Play');
    ok(JSON.stringify(await play()) === JSON.stringify(before), 'nothing moves when the rest arrives');
    if (!phone) ok(/Play/.test(await d.focus()), `the ring stays on Play: ${await d.focus()}`);
    ok(!world.calls.length && d.windows() === 0, 'nothing asked of Puter');
    await d.shot('card');
    await d.tapName('Not now');
    await d.noCard('not now');
    await d.button('Keep your progress safe').waitFor();
    await d.shot('not-now');
    await d.tapName('Play');
    await d.onScreen('setup');
    await d.page.evaluate(() => window.deadhand.goto('title'));
    await d.noCard('back on the title after not now');
    for (let i = 0; i < 4; i++) {
      await d.reload();
      await d.cardSays(/57 runs, 9 wins and 4321 markers/);
    }
    // Once a load: gone on the way back, though nobody said anything to it.
    await d.tapName('Play');
    await d.onScreen('setup');
    await d.page.evaluate(() => window.deadhand.goto('title'));
    await d.button('Keep your progress safe').waitFor();
    await d.noCard('once a load');
    await d.reload();
    await d.run('gunslinger', 'HELD');
    await d.reload();
    await d.cardSays(/are kept only on this device/);
    ok(await d.has('Continue'), 'with a run waiting');
    if (!phone) ok(/Continue/.test(await d.focus()), `the ring is on Continue: ${await d.focus()}`);
    await d.shot('card-saved-run');
    await d.tapName('Continue');
    await d.onScreen('combat');
    await d.done('card on every load');
  },

  async 'a save here: moving to the cloud'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world, { meta: career() })).open();
    await d.ready('Move to the cloud');
    world.popup = 'close';
    await d.tapName('Move to the cloud');
    await d.cardSays(/window closed before sign-in finished/);
    await d.page.evaluate(() => { window.realOpen = window.open; window.open = () => null; });
    await d.tapName('Move to the cloud');
    await d.cardSays(/stopped the Puter window from opening/);
    await d.shot('card-refused');
    await d.page.evaluate(() => { window.open = window.realOpen; });
    world.popup = 'hang';
    const opening = d.ctx.waitForEvent('page');
    await d.tapName('Move to the cloud');
    const popup = await opening;
    await d.cardSays('Finish signing in in the Puter window.');
    await d.shot('card-signing');
    await popup.close();
    await d.cardSays(/window closed before sign-in finished/);
    ok(!world.calls.length, 'no sign-in, no calls');
    world.popup = 'ok';
    await d.tapName('Move to the cloud');
    await d.moment('Your progress is in the cloud. Sign in to the same Puter account on any device to pick it up.');
    await d.noCard('moved');
    await d.signSays('Cloud save: saved');
    ok(held(world).meta.runs === 57 && held(world).meta.markers === 4321, 'the career is in the account');
    await d.shot('moved');
    await d.reload();
    await d.signSays('Cloud save: saved');
    await d.noCard('the next visit');
    await d.done('moving to the cloud');
  },

  async 'signed out: the card asks again'(browser, dist) {
    const world = puter();
    const d = await linked(browser, dist, world, career());
    await d.home();
    world.revoke();
    await d.reload();
    await d.cardSays('Sign in again to keep saving to the cloud.');
    await d.cardSays(/You have 57 runs, 9 wins and 4321 markers. Until you sign in, new progress is kept only on this device./);
    await d.cardSays('Signing in uses Puter, a separate company.');
    ok(await d.has('Play') && await d.has('Not now'), 'and Play is as it was');
    await d.shot('signed-out');
    await d.tapName('Not now');
    await d.noCard('not now');
    await d.signSays('Cloud save: signed out');
    await d.reload();
    await d.cardSays('Sign in again to keep saving to the cloud.');
    await d.ready('Sign in again');
    world.popup = 'ok';
    await d.tapName('Sign in again');
    await d.signSays('Cloud save: saved');
    await d.noCard('signed in again');
    await d.done('signed out');
  },

  async 'the end of a run: the card at the good moments'(browser, dist) {
    const world = puter();
    const d = await (await device(browser, dist, world)).open();
    await d.ready('Sign in and play');
    await d.tapName('Play on this device only');
    await d.die();
    await d.cardSays(/only on this device/);
    await d.cardSays('Free and optional. It uses your account at Puter, a separate company.');
    await d.ready('Move to the cloud');
    ok(await d.has('Not now'), 'with a way to say no');
    await d.shot('end-first');
    if (!phone) {
      ok(!/Move to the cloud|Not now/.test(await d.focus()), `the ring is not on the card: ${await d.focus()}`);
      for (let i = 0; i < 6; i++) await d.page.keyboard.press('Enter');
      ok(d.windows() === 0, 'hammering a key signs nobody in');
      await d.page.evaluate(() => window.deadhand.goto('title'));
    }
    await d.die();
    await d.noCard('a second run, nothing first about it');
    // A first win.
    await d.page.evaluate(() => window.deadhand.goto('title'));
    await d.played({ runs: 6, wins: 1 });
    await d.die();
    await d.page.evaluate(() => { window.deadhand.screen.value = { id: 'end', won: true, markers: 40, unlocked: [], done: [] }; });
    await d.cardSays(/1 win/);
    await d.shot('end-win');
    ok(!world.calls.length, 'nothing asked of Puter');
    await d.done('end of a run');

    // A new character.
    const e = await (await device(browser, dist, puter(), { meta: career({ runs: 12, wins: 0, characters: ['gunslinger'] }) })).open();
    await e.die('d.run.value.stats.goldEarned = 500;');
    await e.says(/Dealer.s Daughter/);
    await e.cardSays(/only on this device/);
    await e.shot('end-character');
    await e.ready('Move to the cloud');
    await e.tapName('Move to the cloud');
    await e.moment(/Your progress is in the cloud/);
    await e.noCard('moved from the end screen');
    await e.done('character');

    // "Not now" on the title holds for the visit.
    const f = await (await device(browser, dist, puter(), { meta: career({ runs: 0, wins: 0, markers: 5 }) })).open();
    await f.cardSays('5 markers are kept only on this device.');
    await f.tapName('Not now');
    await f.die();
    await f.page.waitForTimeout(500);
    await f.noCard('said not now already');
    await f.done('not now, then the end');

    // "Not now" on the end screen.
    const g = await (await device(browser, dist, puter(), { meta: career({ runs: 0, wins: 0, markers: 5 }) })).open();
    await g.die();
    await g.cardSays(/only on this device/);
    await g.tapName('Not now');
    await g.noCard('not now on the end screen');
    await g.page.evaluate(() => window.deadhand.goto('title'));
    await g.button('Keep your progress safe').waitFor();
    await g.noCard('and the title keeps to it');
    await g.done('not now at the end');
  },

  async 'the other ways in'(browser, dist) {
    const world = puter();
    const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
    const d = await (await device(browser, dist, world, { meta: career(), userAgent: phone ? android : undefined })).open();
    await d.cardSays(/are kept only on this device/);
    const home = () => d.page.locator('.screen-title').getByRole('button', { name: 'Add to home screen' }).count();
    ok(await home() === 0, 'one offer at a time: no home screen on the title beside the card');
    await d.tapName('Not now');
    ok(await home() === 0, 'nor for the rest of the visit');
    await d.press('Settings');
    if (phone) {
      await d.press('Add to home screen');
      await d.says('You can also keep a copy of your save online:');
      await d.shot('install');
      await d.page.keyboard.press('Escape');
      await d.home();
      await d.press('Settings');
    }
    await d.press('Move progress');
    await d.says('To move without a code, sign in with');
    await d.shot('move');
    await d.press('Cloud save');
    await d.says(/keeps a copy of your save in your own free Puter account/);
    ok(!world.calls.length, 'nothing asked of Puter');
    await d.done('the other ways in');
    if (!phone) return;
    const w2 = puter();
    const e = await linked(browser, dist, w2, career());
    await e.home();
    await e.reload();
    ok(await e.page.locator('.screen-title').getByRole('button', { name: 'Add to home screen' }).count() === 1, 'signed in there is nothing else to offer, so the home screen is back');
    await e.done('signed in');
  },

  async 'first visit: keyboard'(browser, dist) {
    for (const signed of [true, false]) {
      const world = puter();
      const d = await (await device(browser, dist, world)).open();
      await d.ready('Sign in and play');
      const key = (k) => d.page.keyboard.press(k);
      let presses = 0;
      if (!signed) {
        await d.reach(key, /^Play on this device only$/, ['ArrowDown', 'ArrowUp']);
        await d.shot('keyboard-device-only');
      } else await d.reach(key, /Sign in and play/, ['ArrowUp', 'ArrowDown']);
      await key('Enter'); presses++;
      await d.onScreen('setup');
      await d.page.waitForTimeout(700);
      await d.reach(key, /Start run/, ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']);
      await key('Enter'); presses++;
      await d.onScreen('map');
      await d.page.waitForTimeout(700);
      await key('Enter'); presses++;
      await d.onScreen('combat');
      ok(presses === 3 && d.windows() === (signed ? 1 : 0), `three presses to the first fight (${presses})`);
      await d.done(`keyboard ${signed}`);
    }
  },

  async 'first visit: controller'(browser, dist) {
    const world = puter();
    // A browser opens no window for a controller, so signing in says so and Play takes its place.
    for (const way of ['sign in', 'device only']) {
      const d = await (await device(browser, dist, world, { pad: true, init: 'window.open = () => null;' })).open();
      await d.ready('Sign in and play');
      const pad = async (button) => {
        await d.page.evaluate((b) => window.padButton(b, true), button);
        await d.page.waitForTimeout(90);
        await d.page.evaluate((b) => window.padButton(b, false), button);
        await d.page.waitForTimeout(90);
      };
      const [A, UP, DOWN, LEFT, RIGHT] = [0, 12, 13, 14, 15];
      if (way === 'sign in') {
        await d.reach(pad, /Sign in and play/, [UP, DOWN]);
        await pad(A);
        await d.says('A controller cannot open the Puter window: click, tap or press a key for that. Play works now.');
        ok(await d.has('Play') && /Play/.test(await d.focus()), `Play is in its place, with the ring: ${await d.focus()}`);
        await d.shot('pad-new');
      } else await d.reach(pad, /^Play on this device only$/, [DOWN, UP]);
      await pad(A);
      await d.onScreen('setup');
      await d.page.waitForTimeout(700);
      await d.reach(pad, /Start run/, [DOWN, RIGHT, UP, LEFT]);
      await pad(A);
      await d.onScreen('map');
      await d.page.waitForTimeout(700);
      await pad(A);
      await d.onScreen('combat');
      await d.done(`controller: ${way}`);
    }
  },
};

(async () => {
  const [bare, dist] = [await make(''), await make(APP)];
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
  let failed = false;
  for (size of SIZES) {
    const [w, h] = size.split('x').map(Number);
    phone = h < 560;
    label = `${w}x${h}`;
    shotNumber = 0;
    for (const [name, journey] of Object.entries(JOURNEYS)) {
      if (only && !name.includes(only)) continue;
      // A key press is the point of these, and a phone has no keys.
      if (phone && /keyboard|controller|slow part, under a finger/.test(name)) continue;
      const t = Date.now();
      try {
        await journey(browser, dist, bare);
        console.log(`ok   ${size}  ${name}  (${((Date.now() - t) / 1000).toFixed(1)}s)`);
      } catch (err) {
        failed = true;
        console.log(`FAIL ${size}  ${name}\n     ${err.message.split('\n').slice(0, 6).join('\n     ')}`);
        let n = 0;
        for (const c of browser.contexts()) {
          for (const p of c.pages()) if (shots) await p.screenshot({ path: path.join(shots, `FAIL-${label}-${name.replace(/\W+/g, '-')}-${n++}.png`) }).catch(() => {});
          await c.close();
        }
      }
    }
  }
  await browser.close();
  for (const dir of [bare, dist]) fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? 'FAILED' : `all passed (${checks} checks)`);
  process.exit(failed ? 1 : 0);
})();
