// The screens of two profiles in a real browser, by mouse, keyboard, controller and touch. Everything at Puter is
// pretended, names do not resolve, and whatever no pretend address answers is refused.
//   node scripts/profiles-ui-check.cjs [shotDir] [sizes] [part]
// Sizes: "1280x720,1024x600" (mouse) and "956x440,667x375" (touch). Part: what stands before the colon in a journey's
// name: new, title, switch, reopen, reset, reset-cloud, picker, keys, pad, offline, bare, both, question, account,
// signin, words, words-move, words-cloud. One part at one size takes about a minute at most. With PUI_DIST and PUI_BARE, builds made before (with and
// without an app id) are used. The part "offline" serves the build on 127.0.0.1, port PUI_PORT or 4521.
const { chromium } = require('playwright');
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const APP = 'app-00000000-0000-4000-8000-000000000001';
const GAME = 'https://game.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const shots = process.argv[2] && process.argv[2] !== '-' ? path.resolve(process.argv[2]) : null;
const SIZES = (process.argv[3] || '1280x720,1024x600,956x440,667x375').split(',');
const only = process.argv[4];
if (shots) fs.mkdirSync(shots, { recursive: true });

let checks = 0;
const ok = (yes, what) => { if (!yes) throw new Error(`FAILED: ${what}`); checks++; if (process.env.VERBOSE) console.log(`  ok  ${what}`); };

async function make(app) {
  const { build } = await import('vite');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deadhand-pui-'));
  process.env.VITE_PUTER_APP = app;
  await build({ root, logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  return out;
}

// ---------- The pretend Puter ----------

function puter() {
  const world = { store: {}, tokens: new Set(), next: 0, offline: false, asked: [], stray: [] };
  world.token = () => { const t = `test.token.ann.${++world.next}`; world.tokens.add(t); return t; };
  return world;
}
const popupPage = (world) => `<!doctype html><title>pretend Puter</title><script>
const id = new URL(location.href).searchParams.get('msg_id');
let done = false;
addEventListener('message', (e) => {
  if (e.source !== opener || e.data.msg !== 'originResponse' || done) return;
  done = true;
  opener.postMessage({ msg: 'puter.token', msg_id: id, success: true, token: ${JSON.stringify(world.token())} }, e.origin);
  close();
});
opener.postMessage({ msg: 'requestOrigin' }, '*');
</script>`;

async function api(route, world) {
  const req = route.request();
  const cors = { 'access-control-allow-origin': req.headers().origin ?? GAME, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
  if (world.offline) return route.abort();
  const body = req.postData() ? JSON.parse(req.postData()) : null;
  const token = body?.auth_token ?? (await req.allHeaders()).authorization?.replace('Bearer ', '');
  const reply = (json, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(json) });
  if (!world.tokens.has(token)) return reply({ code: 'token_auth_failed' }, 401);
  if (new URL(req.url()).pathname === '/whoami') { world.asked.push('who'); return reply({ username: 'ann', uuid: 'u-ann', is_temp: false, app_name: APP }); }
  const { method, args } = body;
  world.asked.push(`${method} ${args.key}`);
  if (method === 'get') return reply({ success: true, result: world.store[args.key] ?? null });
  if (method === 'set') world.store[args.key] = args.value; else delete world.store[args.key];
  return reply({ success: true, result: true });
}

/** The career the account holds under `key`; null for none. */
function held(world, key = 'save') {
  const raw = world.store[key];
  if (!raw) return null;
  return JSON.parse(JSON.parse(zlib.gunzipSync(Buffer.from(raw, 'base64')).toString()).bundle['deadhand.meta']);
}

// ---------- Saves ----------

const DAY = 86_400_000;
const meta = (o) => ({ version: 3, characters: ['gunslinger'], contracts: [], seenVices: [], runs: 0, wins: 0, markers: 0, perks: {}, rooms: [], tutorialDone: true, history: [], ...o });
const ONE = () => meta({ runs: 57, wins: 9, markers: 4321, characters: ['gunslinger', 'counter', 'widow', 'cheat', 'undertaker'], contracts: ['first_blood', 'walkout'], perks: { old_flame: 1 }, rooms: ['gunsmith'] });
const TWO = () => meta({ runs: 12, wins: 1, markers: 210, characters: ['gunslinger', 'counter'] });
const THREE = () => meta({ runs: 3, wins: 0, markers: 40 });
/** What to store for a profile: `n` is 1 or 2, `m` its career, `played` when a run was last played there. */
const save = (n, m, played) => ({
  [`${n === 2 ? 'deadhand2' : 'deadhand'}.meta`]: JSON.stringify(m),
  ...(played ? { [`${n === 2 ? 'deadhand2' : 'deadhand'}.played`]: String(played) } : {}),
});
const BOTH = () => ({ ...save(1, ONE(), Date.now() - 2 * DAY), ...save(2, TWO(), Date.now() - 60_000) });
/** Hints off, so that no coaching lies over what is looked at. */
const HINTS = { 'deadhand.hints': JSON.stringify({ on: false, round: 2, from: -1 }), 'deadhand2.hints': JSON.stringify({ on: false, round: 2, from: -1 }) };

const syncState = (o) => ({
  v: 1, on: true, device: 'test-device', account: 'u-ann', name: 'ann', career: 'c-test', epoch: 1, seen: {}, ids: {}, bases: [], sent: null,
  empty: 0, wiped: false, owed: [], resets: [], cut: 0, changed: { mark: '', at: 0 }, synced: '', moved: '', pending: '', halt: '', fails: 0, retry: 0, ...o,
});
/** A device that has been linked, as stored: for screens that ask nothing of the account. */
const linkedKeys = (world, o = {}) => ({
  ...(o.signedOut ? {} : { 'puter.deadhand.token': world.token() }),
  'deadhand.sync': JSON.stringify(syncState({ on: o.on ?? true, halt: o.signedOut ? 'signed-out' : '' })),
});

// ---------- A device ----------

let size, phone, label, shotNumber;

/** `keys` are stored before the first load. `keeps: false`: a browser that refuses to store anything. */
async function device(browser, dist, world, { keys = {}, pad, keeps = true, ios, url = GAME, sw = false } = {}) {
  const [width, height] = size.split('x').map(Number);
  const ctx = await browser.newContext({
    serviceWorkers: sw ? 'allow' : 'block', viewport: { width, height }, deviceScaleFactor: 1, ...(phone ? { hasTouch: true, isMobile: true } : {}),
    ...(ios ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } : {}),
  });
  await ctx.route('**/*', async (route) => {
    const at = new URL(route.request().url());
    if (at.origin === GAME) {
      const file = path.join(dist, at.pathname === '/' ? 'index.html' : at.pathname);
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: 'none' });
      return route.fulfill({ contentType: TYPES[path.extname(file)] ?? 'text/plain', body: fs.readFileSync(file) });
    }
    if (url !== GAME && at.origin === url) return route.continue();
    if (at.origin === 'https://api.puter.com') return api(route, world);
    // Never Puter itself: its window is a page made here.
    if (at.origin === 'https://puter.com' && at.pathname === '/action/sign-in') return route.fulfill({ contentType: 'text/html', body: popupPage(world) });
    world.stray.push(at.href);
    return route.abort();
  });
  await ctx.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[n]) gl.prototype[n] = () => {};
    }
  });
  await ctx.addInitScript(([stored, refuse]) => {
    if (location.hostname !== 'game.test' && location.hostname !== '127.0.0.1') return;
    if (!localStorage.getItem('test.seeded')) {
      localStorage.setItem('test.seeded', '1');
      for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
    }
    if (refuse) Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  }, [keys, !keeps]);
  if (pad) {
    await ctx.addInitScript(() => {
      const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
      const gp = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: 0 };
      navigator.getGamepads = () => [gp];
      window.padButton = (i, down) => { buttons[i] = { pressed: down, touched: down, value: down ? 1 : 0 }; gp.timestamp = performance.now(); };
    });
  }
  const d = new Device(ctx, world, url);
  await d.newPage();
  await d.open();
  return d;
}

class Device {
  constructor(ctx, world, url) { Object.assign(this, { ctx, world, url, errors: [], loads: 0 }); }
  /** Another tab of the same browser. */
  async newPage() {
    const page = await this.ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => this.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|focus-without-user-activation/.test(m.text())) this.errors.push(m.text()); });
    page.on('load', () => this.loads++);
    this.page = page;
    return page;
  }
  ready() { return this.page.waitForFunction(() => window.deadhand, null, { timeout: 30000 }); }
  async open() {
    await this.page.goto(`${this.url}/?debug=1`);
    await this.ready();
  }
  async reload() {
    await this.page.reload();
    await this.ready();
  }
  top() { return this.page.locator('.deadhand > .layer:not([inert])').last(); }
  button(name) { return this.top().getByRole('button', { name, exact: typeof name === 'string' }).first(); }
  press(name) { const b = this.button(name); return phone ? b.tap() : b.click(); }
  /** The way to the picker: a row in Settings, from the title. */
  row() { return this.page.locator('.modal.settings .btn.profiles-row'); }
  async settings() {
    if (await this.page.locator('.modal.settings').count()) return;
    await this.press('Settings');
    await this.page.locator('.modal.settings').waitFor();
  }
  async picker() {
    await this.settings();
    await (phone ? this.row().tap() : this.row().click());
    await this.page.locator('.modal.profiles').waitFor();
  }
  /** Closes whatever is open, from the top. */
  async home() {
    for (let i = 0; i < 6 && await this.page.locator('.modal').count(); i++) {
      await this.press('Close');
      await this.page.waitForTimeout(150);
    }
    ok(!await this.page.locator('.modal').count(), 'nothing is left open');
  }
  async noRow(what) {
    await this.settings();
    ok(await this.row().count() === 0, what);
    await this.home();
  }
  /** The row in Settings: its words and name, its size, that it stands over the progress rows; and a picture. */
  async rowShot(name, words) {
    await this.settings();
    await this.says(words);
    ok(await this.row().getAttribute('aria-label') === `Profiles. ${words}.`, `the row is named for ${words}`);
    await this.row().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const at = await this.row().evaluate((el) => {
      const r = el.getBoundingClientRect();
      const under = [...el.closest('.modal').querySelectorAll('.settings-more .btn')].map((b) => b.getBoundingClientRect().top);
      const small = el.querySelector('small');
      const probe = el.appendChild(document.createElement('i'));
      probe.style.color = 'var(--red-deep)';
      const red = getComputedStyle(probe).color;
      probe.remove();
      return {
        width: Math.round(r.width), across: Math.round(el.parentElement.querySelector('.settings-more').getBoundingClientRect().width), height: r.height,
        over: under.length > 1 && under.every((top) => top >= r.bottom), red: getComputedStyle(small).color === red, small: small.textContent,
      };
    });
    ok(at.height >= 43.5 && Math.abs(at.width - at.across) <= 1, `a full row (${JSON.stringify(at)})`);
    ok(at.over, 'over Move progress and Cloud save');
    ok(at.small === words && at.red === /needs your choice/.test(words), `red only when it is asked for (${JSON.stringify(at)})`);
    await this.looks(name, { scrolls: true });
  }
  card(n) { return this.page.locator('.profile-card').nth(n - 1); }
  /** Everything said on the top layer: its text, and the names of what is drawn as lettering. */
  said() {
    return this.top().evaluate((el) => `${[...el.querySelectorAll('[role=dialog], [role=img], .btn [aria-label]')].map((d) => d.getAttribute('aria-label')).join(' ')} ${el.innerText}`.replace(/\s+/g, ' '));
  }
  async says(...words) {
    for (const w of words) {
      const until = Date.now() + 8000;
      for (;;) {
        const now = await this.said();
        if (typeof w === 'string' ? now.includes(w) : w.test(now)) break;
        ok(Date.now() < until, `the screen should say ${w}. It says: ${now}`);
        await this.page.waitForTimeout(100);
      }
      checks++;
    }
  }
  async silent(pattern, what) {
    const now = await this.said();
    ok(!pattern.test(now), `${what}: no ${pattern} in: ${now}`);
  }
  stored(key) { return this.page.evaluate((k) => localStorage.getItem(k), key); }
  /** One profile's own stored strings, as one string. */
  of(n) {
    return this.page.evaluate((id) => Object.keys(localStorage).filter((k) => {
      if (/^deadhand\.(settings|controls|access|probe|cloud)$/.test(k) || k === 'deadhand2.active') return false;
      return k.startsWith(id === 2 ? 'deadhand2.' : 'deadhand.');
    }).sort().map((k) => `${k}=${localStorage.getItem(k)}`).join('\n'), n);
  }
  /** The name of what holds the ring; lettering is named by what it spells. */
  focus() {
    return this.page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return '';
      return (el.getAttribute('aria-label') || el.querySelector('[role=img]')?.getAttribute('aria-label') || el.textContent).trim();
    });
  }
  async focused(want, what) {
    const until = Date.now() + 3000;
    for (;;) {
      const now = await this.focus();
      if (want.test(now)) break;
      ok(Date.now() < until, `${what}: the ring should be on ${want}, and is on "${now}"`);
      await this.page.waitForTimeout(80);
    }
    checks++;
  }
  /** A finger leaves no ring. */
  ring(want, what) { return phone ? undefined : this.focused(want, what); }
  async reach(step, want) {
    for (let i = 0; i < 40; i++) {
      if (want.test(await this.focus())) return;
      await step();
    }
    throw new Error(`FAILED: could not reach ${want}; on ${await this.focus()}`);
  }
  async padPress(i, hold = 80) {
    await this.page.evaluate((b) => window.padButton(b, true), i);
    await this.page.waitForTimeout(hold);
    // The page may have gone with the press.
    await this.page.evaluate((b) => window.padButton?.(b, false), i).catch(() => {});
    await this.page.waitForTimeout(80).catch(() => {});
  }
  /** Does what loads the page again, and waits for the game on the new one. */
  async loading(how) {
    await Promise.all([this.page.waitForEvent('load'), how()]);
    await this.ready();
    await this.page.locator('.screen-title').waitFor();
    await this.page.waitForTimeout(250);
  }
  /** Changes profile by the picker. */
  async switchTo(n) {
    await this.picker();
    await this.loading(() => this.press(new RegExp(`^(Play|Start) Profile ${n}$`)));
    ok(await this.active() === n, `Profile ${n} is open`);
  }
  active() { return this.page.evaluate(() => window.deadhandProfiles.open()); }
  /** A run with a room started, in the open profile, and back to the title. */
  async run(seed) {
    await this.page.evaluate((s) => {
      const g = window.deadhand;
      g.startRun({ character: 'counter', stake: 0, seed: s });
      g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id);
    }, seed);
    await this.page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
    await this.page.evaluate(() => window.deadhand.goto('title'));
    await this.page.locator('.screen-title').waitFor();
  }
  /** Signs in through Settings, waits for the first copies, and loads again. */
  async link() {
    await this.press('Settings');
    await this.press('Cloud save');
    await this.page.locator('.modal.cloud .cloud-body').waitFor();
    await this.press('Sign in with Puter');
    // The picker takes the sheet's place where only the other profile holds anything.
    await this.page.locator('.modal.cloud .cloud-status.good, .modal.profiles').first().waitFor();
    await this.page.waitForTimeout(700);
    await this.reload();
    await this.page.locator('.cloud-sign.good').waitFor();
  }
  /** The title once cloud save is saved and quiet. */
  async sheet() {
    await this.press('Settings');
    await this.press('Cloud save');
    await this.page.locator('.modal.cloud .cloud-body').waitFor();
  }
  armed() { return this.page.locator('.reset-acts .btn.primary:not(.off)').waitFor(); }
  /** The screen as it is, once it has finished wiping in. */
  async picture(name) {
    if (!shots) return;
    await this.page.screenshot({ path: path.join(shots, `${label}-${String(++shotNumber).padStart(2, '0')}-${name}.png`) });
  }
  /**
   * A picture, and then: nothing runs off the side, no button is cut, under 44px or under something else, the title's
   * menu is no taller than the window unless a message stands in it, and a sheet's buttons are all in sight.
   * `tall`: the title may scroll. `scrolls`: the sheet may.
   */
  async looks(name, { tall = false, scrolls = false } = {}) {
    await this.page.waitForTimeout(450);
    await this.picture(name);
    const wrong = await this.page.evaluate(([tallOk, scrollOk]) => {
      const out = [];
      const layer = [...document.querySelectorAll('.deadhand > .layer:not([inert])')].pop();
      const modal = layer.querySelector('.modal');
      const box = modal ?? layer.querySelector('.screen');
      for (const el of box.querySelectorAll('*')) {
        if (el.closest('svg')) continue;
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push(`${el.tagName}.${el.className} runs off the side`);
      }
      const named = (b) => `"${(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 40)}"`;
      for (const b of box.querySelectorAll('.btn')) {
        const r = b.getBoundingClientRect();
        if (!r.width) continue;
        if (b.scrollWidth > b.clientWidth + 2) out.push(`${named(b)} is cut`);
        // A small "Close" at a sheet's head is as the game has it.
        if (r.height < 43.5 && !b.classList.contains('close')) out.push(`${named(b)} is only ${Math.round(r.height)}px high`);
        const seen = r.top >= -1 && r.bottom <= innerHeight + 1;
        if (!seen) { if (!scrollOk && !(tallOk && !modal)) out.push(`${named(b)} is out of sight`); continue; }
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (!b.contains(hit) && !(scrollOk && hit?.closest('.foot, .reset-acts'))) out.push(`${named(b)} is under ${hit?.className}`);
      }
      const apart = (els) => {
        const rs = els.map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.height);
        for (let i = 0; i < rs.length; i++) {
          for (let j = i + 1; j < rs.length; j++) {
            const [a, x] = rs[i], [b, y] = rs[j];
            if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) out.push(`${a.className || a.tagName} lies on ${b.className || b.tagName}`);
          }
        }
      };
      let menu = 0;
      if (!modal && box.classList.contains('screen-title')) {
        const nav = box.querySelector('.menu');
        menu = Math.round(nav.getBoundingClientRect().height);
        // The menu, not the title: on the smallest phone the name, the cards and cloud save's sign under them are a few
        // pixels taller than the window, with or without profiles.
        if (!tallOk && nav.getBoundingClientRect().bottom > innerHeight + 1) out.push(`the menu is ${menu}px high and runs past the window`);
        apart([...nav.children].flatMap((e) => (getComputedStyle(e).display === 'contents' ? [...e.children] : [e])));
        apart([...box.querySelectorAll('.record > *')]);
        apart([box.querySelector('.masthead'), nav]);
        apart([...box.querySelector('.masthead').children]);
      }
      for (const card of box.querySelectorAll('.profile-card')) {
        apart([...card.children]);
        const [play, reset] = card.querySelectorAll('.acts .btn');
        // Measured without the lift of a button under the pointer.
        if (reset && reset.offsetLeft - play.offsetLeft - play.offsetWidth < 7) out.push('Play and Reset are too close');
      }
      if (box.querySelector('.profile-cards')) apart([...box.querySelectorAll('.profile-card')]);
      return { out, menu, scroll: modal ? modal.scrollHeight - modal.clientHeight : box.scrollHeight - box.clientHeight, height: modal?.clientHeight };
    }, [tall, scrolls]);
    ok(!wrong.out.length, `${name} at ${size}: ${wrong.out.join('; ')}`);
    if (wrong.scroll > 4) console.log(`  note ${name} at ${size}: scrolls by ${wrong.scroll}px`);
    if (process.env.MEASURE) console.log(`  size ${name} at ${size}: ${wrong.menu ? `menu ${wrong.menu}` : `sheet ${wrong.height}`}`);
  }
  async done(what) {
    ok(!this.errors.length, `${what}: no errors (${this.errors.join('; ')})`);
    ok(!this.world.stray.length, `${what}: nothing asked of anyone else (${this.world.stray.join(' ')})`);
    await this.ctx.close();
  }
}

/** Another device that has put these saves in the account. */
async function account(browser, dist, world, keys, want) {
  const d = await device(browser, dist, world, { keys: { ...keys, ...HINTS } });
  await d.link();
  const until = Date.now() + 10000;
  while (!want.every((k) => world.store[k])) {
    ok(Date.now() < until, `the account should hold ${want} (it holds ${Object.keys(world.store)})`);
    await d.page.waitForTimeout(100);
  }
  await d.done('the first device');
}

// ---------- The journeys ----------

const NOT_FOR_NEWCOMERS = /Profile|profiles|Both profiles/;

const JOURNEYS = {
  /** Nothing of profiles until a run is finished, and never where nothing is kept. */
  async 'new: nothing until a run is finished'(browser, dist) {
    const world = puter();
    const d = await device(browser, dist, world);
    await d.silent(NOT_FOR_NEWCOMERS, 'title');
    await d.looks('title-new');
    await d.press('Settings');
    await d.page.locator('.modal').waitFor();
    await d.silent(NOT_FOR_NEWCOMERS, 'Settings');
    ok(await d.row().count() === 0, 'no row for a new player');
    ok(await d.page.locator('.reset-row').innerText() === 'Reset progress', 'and the reset row as it was');
    await d.press('Move progress');
    await d.page.locator('.modal.transfer').waitFor();
    await d.silent(NOT_FOR_NEWCOMERS, 'Move progress');
    await d.says('Here now: 0 runs');
    await d.press('Close');
    await d.press('Cloud save');
    await d.page.locator('.modal.cloud .cloud-body').waitFor();
    await d.silent(NOT_FOR_NEWCOMERS, 'Cloud save');
    await d.press('Close');
    await d.press('Close');

    // The first run ends.
    await d.page.evaluate(() => {
      const g = window.deadhand;
      g.startRun({ character: 'gunslinger', stake: 0, seed: 'first' });
      g.abandonRun();
      g.goto('title');
    });
    await d.page.locator('.screen-title .record').waitFor();
    await d.says('Runs 1', 'Wins 0');
    await d.silent(/Profile/, 'the title after it');
    await d.looks('title-first-run');
    await d.rowShot('settings-first-run', 'Profile 1 is open');
    await d.picker();
    await d.says('Nothing here yet.', 'Starting it leaves Profile 1 as it is.', '1 run, 0 wins', 'Start Profile 2');
    await d.looks('picker-first-run');
    await d.done('a new player');

    const full = await device(browser, dist, puter(), { keys: { ...save(1, ONE()), ...HINTS }, keeps: false });
    await full.says('Runs 57');
    await full.says('for upgrades in the Parlour');
    await full.looks('title-nothing-kept', { tall: true });
    await full.press('Settings');
    await full.silent(NOT_FOR_NEWCOMERS, 'Settings where nothing is kept');
    ok(await full.row().count() === 0, 'no row where nothing is kept');
    await full.done('a browser that keeps nothing');
  },

  /** The title with each thing that can stand on it. */
  async 'title: everything on it'(browser, dist) {
    const d = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS } });
    await d.run('waiting');
    await d.says('Continue', 'Runs 57', 'Wins 9', 'markers');
    await d.silent(/Profile [12]/, 'the title');
    await d.reload();
    await d.page.locator('.title-card').waitFor();
    await d.looks('title-run-and-card', { tall: phone });
    await d.press('Not now');
    await d.looks('title-run');
    await d.rowShot('settings-run', 'Profile 1 is open');
    await d.home();
    // A message, as the game would put one.
    await d.page.evaluate(() => { window.deadhand.message.value = 'Your save was upgraded to this version of the game.'; });
    await d.says('Got it');
    await d.looks('title-message', { tall: true });
    await d.done('title with a run and a card');

    const cloud = puter();
    const s = await device(browser, dist, cloud, { keys: { ...BOTH(), ...HINTS } });
    await s.link();
    if (phone) await s.says('Add to home screen');
    await s.looks('title-sign');
    await s.run('waiting');
    await s.page.locator('.cloud-sign').waitFor();
    await s.looks('title-sign-run');
    await s.done('title with the sign');

    // An empty Profile 2 beside one in use.
    const empty = puter();
    const e = await device(browser, dist, empty, { keys: { ...save(1, ONE()), ...HINTS } });
    await e.link();
    await e.switchTo(2);
    await e.page.locator('.cloud-sign').waitFor();
    await e.says('Learn to play');
    await e.silent(/Profile [12]|Runs|No finished runs|Sign in and play|Before you play/, 'an empty Profile 2');
    await e.looks('title-empty-2');
    // The way back is where the way there was.
    await e.rowShot('settings-empty-2', 'Profile 2 is open');
    await e.switchTo(1);
    await e.says('Runs 57');
    await e.switchTo(2);
    await e.page.locator('.cloud-sign').waitFor();
    await e.press('Play');
    await e.page.locator('.screen-setup').waitFor();
    ok(await e.page.locator('.invite-ask').count() === 0, 'and it is not asked about signing in');
    await e.done('title of an empty Profile 2');

    // A save from a newer version in the open one, with the other in use.
    const n = await device(browser, dist, puter(), { keys: { ...save(1, { ...ONE(), version: 99 }), ...save(2, TWO()), ...HINTS } });
    await n.says('Update now', 'Settings');
    await n.silent(/Runs|Profile/, 'the Update now title');
    await n.looks('title-newer', { tall: phone });
    await n.rowShot('settings-newer', 'Profile 1 is open');
    await n.picker();
    await n.says('Saved by a newer version of the game. Update to play it.', 'Play Profile 2');
    ok(await n.card(1).locator('.btn').count() === 0, 'and nothing to press on it');
    await n.looks('picker-newer-open');
    await n.loading(() => n.press('Play Profile 2'));
    await n.says('Runs 12');
    await n.done('a newer save in the open one');
    const alone = await device(browser, dist, puter(), { keys: { ...save(1, { ...ONE(), version: 99 }), ...HINTS } });
    await alone.says('Update now');
    await alone.noRow('no row there when the other is not in use');
    await alone.done('a newer save alone');
  },

  /** Start Profile 2, play in it, and go between the two. */
  async 'switch: each has its own'(browser, dist) {
    const d = await device(browser, dist, puter(), { keys: { ...save(1, ONE()), ...HINTS } });
    await d.run('of-one');
    await d.reload();
    await d.page.locator('.title-card').waitFor();
    await d.press('Not now');
    const one = await d.of(1);
    await d.picker();
    await d.says('Run waiting: Card Counter, act 1, 0 rooms cleared', 'Nothing here yet.', 'Starting it leaves Profile 1 as it is.', 'Playing now');
    await d.ring(/^Start Profile 2$/, 'the picker');
    await d.looks('picker-start');
    // Twice as fast as it can be: one load.
    const loads = d.loads;
    await d.page.evaluate(() => {
      const b = document.querySelector('.profile-card .btn.play');
      const seen = [];
      addEventListener('pagehide', () => sessionStorage.setItem('test.seen', JSON.stringify(seen)));
      new MutationObserver(() => seen.push([...document.querySelectorAll('.profile-card .btn')].map((x) => `${x.textContent}${x.classList.contains('off') ? ' (off)' : ''}`).join(', ')))
        .observe(document.querySelector('.modal.profiles'), { subtree: true, childList: true, characterData: true, attributes: true });
      b.click(); b.click();
    });
    await d.page.waitForFunction(() => document.querySelector('.screen-title') && window.deadhandProfiles?.open() === 2, null, { timeout: 30000 });
    const seen = await d.page.evaluate(() => sessionStorage.getItem('test.seen'));
    ok(seen.includes('Opening Profile 2 (off)') && seen.includes('Reset (off)'), `both buttons go off and it says it is opening (${seen.slice(0, 300)})`);
    await d.page.waitForTimeout(600);
    ok(d.loads === loads + 1, `one load (${d.loads - loads})`);
    ok(await d.page.locator('.title-card').count() === 0, 'the card put away stays away');
    ok(await d.page.locator('.modal, .screen-title .notice').count() === 0, 'and no message');
    await d.ring(/^Play$/, 'after the switch');
    await d.says('Learn to play');
    await d.silent(/Continue|Sign in and play|Runs|Profile [12]/, 'Profile 2');

    // Its first hand.
    await d.press('Play');
    await d.press('Start run');
    await d.page.locator('.screen-map').waitFor();
    await d.page.waitForTimeout(400);
    await d.page.evaluate(() => { const g = window.deadhand; g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id); });
    await d.page.waitForFunction(() => window.deadhand.world?.status === 'fighting' && window.deadhand.world.hand.cards.length > 1);
    await d.page.waitForTimeout(600);
    if (phone) { await d.page.locator('.act.best').tap(); await d.page.waitForTimeout(150); await d.page.locator('.act.play').tap(); }
    else { await d.page.keyboard.press('KeyE'); await d.page.waitForTimeout(150); await d.page.keyboard.press('KeyF'); }
    await d.page.waitForFunction(() => window.deadhand.run.value.stats.handsPlayed >= 1);
    const seedTwo = await d.page.evaluate(() => window.deadhand.run.value.seed);
    // In a run, Settings has no way to change profiles.
    await d.page.keyboard.press('Escape');
    await d.settings();
    ok(await d.row().count() === 0, 'no row in a run');
    await d.picture('settings-in-a-run');
    await d.page.keyboard.press('Escape');
    await d.page.locator('.modal.settings').waitFor({ state: 'detached' });
    await d.page.evaluate(() => window.deadhand.goto('title'));
    await d.says('Continue');
    ok(await d.of(1) === one, 'Profile 1 is as it was, byte for byte');
    await d.looks('title-2-with-run');

    await d.switchTo(1);
    await d.says('Runs 57', 'Wins 9', 'Continue');
    await d.ring(/^Continue$/, 'Profile 1 again');
    await d.picker();
    await d.says('Run waiting: Card Counter, act 1, 0 rooms cleared', /Run waiting: Gunslinger, act 1, 0 rooms cleared/, '0 runs, 0 wins, 0 markers', 'Last played today at', 'Play Profile 2');
    await d.looks('picker-both-runs');
    await d.press('Close');
    await d.ring(/^Profiles\. Profile 1 is open\.$/, 'back in Settings');
    await d.home();
    await d.press('Continue');
    await d.page.waitForFunction(() => window.deadhand.screen.value.id !== 'title');
    ok(await d.page.evaluate(() => window.deadhand.run.value.seed) === 'of-one', 'Continue is Profile 1\'s run');
    await d.page.evaluate(() => window.deadhand.goto('title'));
    const two = await d.of(2);
    await d.switchTo(2);
    await d.says('Continue');
    await d.press('Continue');
    await d.page.waitForFunction(() => window.deadhand.screen.value.id !== 'title');
    ok(await d.page.evaluate(() => window.deadhand.run.value.seed) === seedTwo, 'and Continue there is Profile 2\'s');
    ok(two.includes(seedTwo), 'which was stored as its own');
    await d.done('switching');
  },

  /** The last profile is the one that opens, and each tab keeps its own. */
  async 'reopen: closed and opened, and two tabs'(browser, dist) {
    const d = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS } });
    await d.switchTo(2);
    await d.page.close();
    await d.newPage();
    await d.open();
    ok(await d.active() === 2, 'the last profile is open');
    await d.says('Runs 12');
    const a = d.page;
    await d.newPage();
    await d.open();
    const b = d.page;
    ok(await d.active() === 2, 'in a new tab too');
    await d.switchTo(1);
    const use = (p) => { d.page = p; return d; };
    await use(a).reload();
    ok(await d.active() === 2, 'the first tab stays on 2 through a reload');
    await use(b).reload();
    ok(await d.active() === 1, 'and the second on 1');
    await d.says('Runs 57');
    // The other profile changing in the other tab is heard.
    await d.picker();
    await d.says('12 runs');
    await a.evaluate(() => {
      const m = JSON.parse(localStorage.getItem('deadhand2.meta'));
      localStorage.setItem('deadhand2.meta', JSON.stringify({ ...m, runs: 13 }));
    });
    await d.says('13 runs');
    await d.done('tabs');
  },

  /** Each erased by itself, the other the same byte for byte. */
  async 'reset: one and not the other'(browser, dist) {
    const d = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS } });
    await d.run('of-one');
    const one = await d.of(1);
    const two = await d.of(2);
    await d.page.evaluate(() => { window.stayed = true; });

    await d.picker();
    await d.press('Reset Profile 2');
    await d.says('Reset Profile 2?', 'This erases everything in Profile 2. It starts again from nothing. Profile 1 is not touched.',
      '12 runs, 1 win', '210 markers', '2 characters', 'Sound, controls and comfort settings stay.', 'To keep a copy, play Profile 2 first and copy its code in Move progress.',
      'This cannot be undone.', 'Keep Profile 2', 'Erase Profile 2');
    await d.silent(/run in progress|cloud|Puter/, 'a sheet of Profile 2');
    await d.ring(/^Keep Profile 2$/, 'the sheet');
    await d.looks('reset-2', { scrolls: true });
    await d.press('Keep Profile 2');
    await d.page.locator('.modal.reset').waitFor({ state: 'detached' });
    await d.page.locator('.modal.profiles').waitFor();
    await d.ring(/^Reset Profile 2$/, 'back in the picker');
    ok(await d.of(2) === two && await d.of(1) === one, 'nothing changed');

    // In a run in another tab.
    const a = d.page;
    await d.newPage();
    await d.open();
    await d.switchTo(2);
    await d.page.evaluate(() => {
      const g = window.deadhand;
      g.startRun({ character: 'gunslinger', stake: 0, seed: 'elsewhere' });
      g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id);
    });
    await d.page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
    const b = d.page;
    d.page = a;
    await a.bringToFront();
    await d.press('Reset Profile 2');
    await d.armed();
    await d.press('Erase Profile 2');
    await d.says('Profile 2 is in a run in another tab. Close that tab, then try again. Nothing was erased.');
    await d.looks('reset-2-elsewhere', { scrolls: true });
    await b.close();
    const two2 = await d.of(2);

    await d.armed();
    await d.press('Erase Profile 2');
    await d.says('Profile 2 is reset', 'Profile 2 is empty again. Profile 1 has not changed.');
    await d.silent(/cloud/, 'with no cloud save');
    await d.looks('reset-2-done');
    ok(await d.page.evaluate(() => window.stayed), 'without leaving the page');
    await d.press('OK');
    await d.page.locator('.modal.reset-done').waitFor({ state: 'detached' });
    await d.ring(/^Start Profile 2$/, 'after OK');
    await d.says('Nothing here yet.', 'Start Profile 2');
    ok(await d.of(1) === one, 'Profile 1 is the same byte for byte');
    ok(!(await d.of(2)).includes('"runs":12') && two2 !== await d.of(2), 'and Profile 2 is gone');
    await d.looks('picker-after-reset');
    await d.home();
    await d.says('Runs 57');

    // The open one, from the picker, and then the other way round from Settings.
    await d.page.evaluate((m) => localStorage.setItem('deadhand2.meta', m), JSON.stringify(TWO()));
    await d.reload();
    const kept = await d.of(2);
    await d.picker();
    await d.press('Reset Profile 1');
    await d.says('Reset Profile 1?', 'This erases everything in Profile 1.', 'Profile 2 is not touched.', '57 runs, 9 wins', 'The run in progress',
      'To keep a copy, first copy your code in Move progress.', 'Keep Profile 1');
    await d.looks('reset-1', { scrolls: true });
    await d.armed();
    await d.loading(() => d.press('Erase Profile 1'));
    await d.page.locator('.modal.reset-done').waitFor();
    await d.says('Profile 1 is reset', 'Profile 1 is empty again. Profile 2 has not changed.');
    await d.looks('reset-1-done');
    await d.press('OK');
    ok(await d.of(2) === kept, 'Profile 2 is the same byte for byte');
    ok(await d.active() === 1, 'still Profile 1');
    await d.silent(/Runs/, 'and it is new');

    await d.switchTo(2);
    const first = await d.of(1);
    await d.press('Settings');
    ok(await d.page.locator('.reset-row').innerText() === 'Reset Profile 2', 'the row in Settings names it');
    await d.press('Reset Profile 2');
    await d.says('Reset Profile 2?');
    await d.armed();
    await d.loading(() => d.press('Erase Profile 2'));
    await d.page.locator('.modal.reset-done').waitFor();
    await d.says('Profile 2 is reset', 'Profile 2 is empty again. Profile 1 has not changed.');
    await d.press('OK');
    ok(await d.of(1) === first, 'Profile 1 is the same byte for byte');
    // Nothing in either now: as it was before there were profiles.
    await d.noRow('and with nothing in either, no row');
    await d.done('reset');

    // One profile in use: every word as before.
    const solo = await device(browser, dist, puter(), { keys: { ...save(1, ONE()), ...HINTS } });
    await solo.press('Settings');
    await solo.press('Reset progress');
    await solo.says('Reset progress?', 'This erases your progress and starts you again as a new player.', 'Keep my progress', 'Erase my progress');
    await solo.silent(/Profile/, 'one profile');
    await solo.armed();
    await solo.loading(() => solo.press('Erase my progress'));
    await solo.says('Progress reset', 'You are starting again as a new player.');
    await solo.silent(/Profile/, 'one profile, done');
    await solo.done('reset with one');
  },

  /** What the warning says of the cloud copy of a named profile. */
  async 'reset-cloud: the words'(browser, dist) {
    const cases = {
      on: { o: {}, says: 'Cloud save is on. This also erases the cloud copy of Profile 2, and Profile 2 on every other device signed in to it.' },
      off: { o: { on: false }, says: 'Cloud save is off. The cloud copy of Profile 2 is erased when you next turn it on here with ann. Anything played in Profile 2 on your other devices before then goes too.', after: 'Its cloud copy is not erased yet. It will be if you turn cloud save on again.' },
      out: { o: { signedOut: true }, says: 'You are signed out of Puter. The cloud copy of Profile 2 is erased when you next sign in here as ann. Anything played in Profile 2 on your other devices before then goes too.', after: 'Its cloud copy is not erased yet. Sign in as ann to erase it.' },
    };
    for (const [name, c] of Object.entries(cases)) {
      const world = puter();
      // Nothing reaches Puter, so that what is owed stays owed.
      world.offline = true;
      const keys = { ...BOTH(), ...HINTS, ...linkedKeys(world, c.o), 'deadhand2.sync': JSON.stringify(syncState({ career: 'c-two' })) };
      const d = await device(browser, dist, world, { keys });
      await d.page.waitForTimeout(700);
      await d.picker();
      await d.press('Reset Profile 2');
      await d.says(c.says);
      await d.looks(`reset-2-cloud-${name}`, { scrolls: true });
      await d.armed();
      await d.press('Erase Profile 2');
      await d.says('Profile 2 is reset', c.after ?? 'Its cloud copy is not erased yet. It will be as soon as the game can reach Puter.');
      await d.looks(`reset-2-cloud-${name}-done`);
      d.errors.length = 0;
      await d.done(`cloud words, ${name}`);
    }
    // And one that goes up at once, from the picker, with the account to show for it.
    const world = puter();
    const d = await device(browser, dist, world, { keys: { ...BOTH(), ...HINTS } });
    await d.link();
    ok(held(world, 'save.2')?.runs === 12 && held(world)?.runs === 57, 'both are in the account');
    const one = world.store.save;
    await d.picker();
    await d.press('Reset Profile 2');
    await d.armed();
    await d.press('Erase Profile 2');
    await d.says('Profile 2 is reset', 'Its cloud copy has been erased too.');
    ok(held(world, 'save.2')?.runs === 0 && world.store.save === one, 'its copy is clean, and Profile 1\'s is untouched');
    await d.done('erased at once');
  },

  /** The picker in each state, and its refusals. */
  async 'picker: every state'(browser, dist) {
    const states = {
      'both': [{ ...BOTH() }, ['57 runs, 9 wins, 4321 markers', '5 characters', '12 runs, 1 win, 210 markers', '2 characters', 'No run waiting', 'Play Profile 2', 'Last played today at']],
      'empty-open': [{ ...save(1, ONE()), 'deadhand2.active': '2' }, ['Nothing here yet.', 'Playing now', 'Play Profile 1', 'Reset']],
      'old-and-unknown': [{ ...save(1, ONE()), ...save(2, meta({ runs: 1, wins: 1, markers: 1 }), Date.UTC(2026, 10, 3, 12)) }, ['1 run, 1 win, 1 marker', '1 character', 'No run waiting', /Last played 3 Nov( 2026)? at/]],
      'newer-other': [{ ...save(1, ONE()), ...save(2, { ...TWO(), version: 99 }) }, ['Saved by a newer version of the game. Update to play it.']],
      'unreadable-other': [{ ...save(1, ONE()), 'deadhand2.meta': '{"version":3,"runs":' }, ['This save cannot be read.', 'Play Profile 2', 'Reset']],
    };
    for (const [name, [keys, words]] of Object.entries(states)) {
      const d = await device(browser, dist, puter(), { keys: { ...keys, ...HINTS } });
      await d.picker();
      await d.says('Two separate sets of progress. Sound, controls and comfort settings are the same in both.', ...words);
      if (name === 'newer-other') {
        ok(await d.card(2).locator('.btn').count() === 0, 'a newer one has no Play and no Reset');
        await d.ring(/^Close$/, 'the ring starts on Close');
      } else await d.ring(name === 'empty-open' ? /^Play Profile 1$/ : /^Play Profile 2$/, name);
      if (name === 'empty-open') await d.silent(/Starting it leaves/, 'the open empty one');
      await d.looks(`picker-${name}`);
      await d.done(name);
    }
    // A profile that cannot be noted is not changed to.
    const d = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS } });
    await d.page.evaluate(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === 'deadhand2.active') throw new Error('full'); return real.call(this, k, v); };
    });
    await d.picker();
    await d.press('Play Profile 2');
    await d.says('This device is not saving anything right now, so the profile cannot be changed.', 'Play Profile 2');
    ok(await d.page.locator('.profiles-body [role=alert]').count() === 1 && await d.page.locator('.profile-card .btn.off').count() === 0, 'said as an alert, and the buttons come back');
    await d.looks('picker-refused', { scrolls: true });
    await d.done('refused');
    // Larger text: the cards may scroll, and no button is cut.
    for (const text of [1, 2]) {
      const big = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS, 'deadhand.access': JSON.stringify({ text }) } });
      await big.looks(`title-text-${text}`, { tall: true });
      await big.picker();
      await big.looks(`picker-text-${text}`, { scrolls: true });
      await big.done(`text ${text}`);
    }
  },

  async 'keys: the ring goes where it should'(browser, dist) {
    const d = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS } });
    const key = (k) => () => d.page.keyboard.press(k);
    await d.run('of-one');
    await d.reload();
    await d.page.locator('.title-card').waitFor();
    await d.press('Not now');
    await d.page.locator('.screen-title .menu .btn.primary').focus();
    await d.reach(key('ArrowDown'), /^Settings$/);
    const toRow = async () => {
      await d.page.keyboard.press('Enter');
      await d.page.locator('.modal.settings').waitFor();
      await d.reach(key('ArrowDown'), /^Profiles\. Profile 1 is open\.$/);
    };
    await toRow();
    await d.page.keyboard.press('ArrowDown');
    await d.focused(/^(Controls|Move progress|Cloud save|Add to home screen)$/, 'down from the row');
    await d.page.keyboard.press('ArrowUp');
    await d.focused(/^Profiles\. /, 'and up to it');
    await d.looks('keys-settings', { scrolls: true });
    // Held down, the key that opened the picker presses nothing in it.
    const loads = d.loads;
    for (let i = 0; i < 8; i++) await d.page.keyboard.down('Enter');
    await d.page.waitForTimeout(400);
    await d.page.keyboard.up('Enter');
    await d.page.locator('.modal.profiles').waitFor();
    ok(d.loads === loads && await d.active() === 1, 'a held Enter switches nothing');
    await d.focused(/^Play Profile 2$/, 'the picker');
    await d.page.keyboard.press('ArrowRight');
    await d.focused(/^Reset Profile 2$/, 'right');
    await d.page.keyboard.press('ArrowLeft');
    await d.focused(/^Play Profile 2$/, 'left');
    await d.page.keyboard.press('ArrowLeft');
    await d.focused(/^Reset Profile 1$/, 'left to the other card');
    await d.page.keyboard.press('ArrowRight');
    await d.focused(/^Play Profile 2$/, 'and right again');
    await d.page.keyboard.press('ArrowUp');
    await d.focused(/^Close$/, 'up');
    await d.page.keyboard.press('ArrowDown');
    await d.focused(/^(Play|Reset) Profile [12]$/, 'down');
    await d.page.keyboard.press('Escape');
    await d.page.locator('.modal.profiles').waitFor({ state: 'detached' });
    await d.focused(/^Profiles\. /, 'Escape back to the row in Settings');
    await d.page.keyboard.press('Escape');
    await d.page.locator('.modal').waitFor({ state: 'detached' });
    await d.focused(/^Settings$/, 'and to the title');
    await toRow();
    await d.page.keyboard.press('Enter');
    await d.page.locator('.modal.profiles').waitFor();
    await d.reach(key('ArrowRight'), /^Reset Profile 2$/);
    await d.page.keyboard.press('Enter');
    await d.page.locator('.modal.reset').waitFor();
    await d.focused(/^Keep Profile 2$/, 'the reset sheet');
    await d.page.keyboard.press('Escape');
    await d.page.locator('.modal.reset').waitFor({ state: 'detached' });
    ok(await d.page.locator('.modal.profiles').count() === 1, 'Escape closes the top sheet only');
    await d.focused(/^Reset Profile 2$/, 'and the ring goes back');
    await d.page.keyboard.press('Escape');
    await d.focused(/^Profiles\. /, 'and to the row');
    await d.page.keyboard.press('Enter');
    await d.page.locator('.modal.profiles').waitFor();
    await d.focused(/^Play Profile 2$/, 'again');
    await d.loading(async () => { await d.page.keyboard.press('Enter'); await d.page.keyboard.press('Enter').catch(() => {}); });
    await d.page.waitForTimeout(500);
    ok(await d.active() === 2 && d.loads === loads + 1, 'Enter twice switches once');
    await d.focused(/^Play$/, 'the ring on the first button');
    await d.done('keys');
  },

  async 'pad: the ring goes where it should'(browser, dist) {
    const d = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS }, pad: true });
    const pad = (i) => () => d.padPress(i);
    await d.page.locator('.title-card').waitFor();
    await d.padPress(13);
    await d.reach(pad(13), /^Settings$/).catch(() => d.reach(pad(14), /^Settings$/));
    const toRow = async () => {
      await d.padPress(0);
      await d.page.locator('.modal.settings').waitFor();
      await d.reach(pad(13), /^Profiles\. Profile 1 is open\.$/);
    };
    await toRow();
    await d.padPress(0, 1200);
    await d.page.locator('.modal.profiles').waitFor();
    ok(await d.active() === 1, 'a held A switches nothing');
    await d.focused(/^Play Profile 2$/, 'the picker');
    await d.looks('pad-picker');
    await d.padPress(15);
    await d.focused(/^Reset Profile 2$/, 'right');
    await d.padPress(14);
    await d.padPress(14);
    await d.focused(/^Reset Profile 1$/, 'left');
    await d.padPress(12);
    await d.focused(/^Close$/, 'up');
    await d.padPress(1);
    await d.page.locator('.modal.profiles').waitFor({ state: 'detached' });
    await d.focused(/^Profiles\. /, 'B back to the row in Settings');
    await d.padPress(1);
    await d.page.locator('.modal').waitFor({ state: 'detached' });
    await d.focused(/^Settings$/, 'and to the title');
    await toRow();
    await d.padPress(0);
    await d.page.locator('.modal.profiles').waitFor();
    await d.reach(pad(15), /^Reset Profile 2$/);
    await d.padPress(0);
    await d.page.locator('.modal.reset').waitFor();
    await d.padPress(1);
    await d.page.locator('.modal.reset').waitFor({ state: 'detached' });
    await d.focused(/^Reset Profile 2$/, 'B closes the top sheet only');
    await d.padPress(14);
    await d.focused(/^Play Profile 2$/, 'left to Play');
    await d.loading(() => d.padPress(0));
    ok(await d.active() === 2, 'A switches');
    await d.done('pad');
  },

  /** With the offline copy a switch works offline; without it, it is refused. */
  async 'offline: with and without the offline copy'(browser, dist) {
    const port = Number(process.env.PUI_PORT || 4521);
    const server = http.createServer((req, res) => {
      const at = new URL(req.url, 'http://x').pathname;
      const file = path.join(dist, at === '/' ? 'index.html' : at);
      if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    });
    await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
    try {
      const d = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS }, url: `http://127.0.0.1:${port}`, sw: true });
      await d.page.evaluate(() => navigator.serviceWorker.ready);
      await d.reload();
      await d.page.waitForFunction(() => navigator.serviceWorker.controller);
      server.close();
      server.closeAllConnections();
      await d.ctx.setOffline(true);
      await d.switchTo(2);
      await d.says('Runs 12');
      await d.switchTo(1);
      await d.says('Runs 57');
      d.errors.length = 0;
      await d.done('offline with a copy');
    } finally {
      server.close();
    }
    const n = await device(browser, dist, puter(), { keys: { ...BOTH(), ...HINTS } });
    await n.ctx.setOffline(true);
    await n.picker();
    await n.press('Play Profile 2');
    await n.says('You are offline, and this browser has no copy of the game to open again. Connect, then try again.');
    ok(await n.active() === 1 && await n.stored('deadhand2.active') === null, 'nothing is changed');
    await n.looks('picker-offline', { scrolls: true });
    n.errors.length = 0;
    await n.done('offline without a copy');
  },

  /** A build without an app id: switch, reset, Move progress, and not a word or a request about cloud save. */
  async 'bare: a build without cloud save'(browser, dist, bare) {
    const world = puter();
    const d = await device(browser, bare, world, { keys: { ...BOTH(), ...HINTS } });
    const quiet = /cloud|Puter/i;
    await d.says('Runs 57');
    await d.silent(quiet, 'title');
    await d.looks('bare-title');
    await d.rowShot('bare-settings', 'Profile 1 is open');
    await d.silent(quiet, 'Settings with the row');
    await d.picker();
    await d.silent(quiet, 'picker');
    await d.looks('bare-picker');
    await d.loading(() => d.press('Play Profile 2'));
    await d.says('Runs 12');
    await d.press('Settings');
    await d.silent(quiet, 'Settings');
    await d.press('Move progress');
    await d.says('Profile 2 holds 12 runs, 1 win, 210 markers.', 'A code holds one profile. To copy Profile 1, play it first.');
    await d.silent(quiet, 'Move progress');
    await d.looks('bare-move', { scrolls: true });
    await d.press('Close');
    await d.press('Close');
    await d.picker();
    await d.press('Reset Profile 1');
    await d.says('Reset Profile 1?');
    await d.silent(quiet, 'the reset sheet');
    await d.armed();
    await d.press('Erase Profile 1');
    await d.says('Profile 1 is reset', 'Profile 1 is empty again. Profile 2 has not changed.');
    await d.silent(quiet, 'reset done');
    await d.press('OK');
    await d.silent(quiet, 'picker after');
    ok(!world.asked.length, 'nothing asked of Puter');
    await d.done('bare');
  },

  /** Keep both, by each way of pressing. */
  async 'both: keep both'(browser, dist) {
    for (const way of phone ? ['touch'] : ['mouse', 'keys', 'pad']) {
      const world = puter();
      await account(browser, dist, world, save(1, TWO()), ['save']);
      const d = await device(browser, dist, world, { keys: { ...save(1, ONE()), ...HINTS }, pad: way === 'pad' });
      await d.run('of-this-device');
      await d.sheet();
      await d.press('Sign in with Puter');
      await d.page.locator('.modal.choice').waitFor();
      await d.says('Which save do you want?', 'This device and your Puter account hold different progress. Nothing changes until you choose.', 'Keep both',
        'The cloud save becomes Profile 1 and this device\'s save becomes Profile 2. You can switch between them in Settings.',
        'Keep only this device\'s save', 'Keep only the cloud save',
        'If you keep only one: characters, unlocks and things you have read about are kept from both. Markers, purchases, runs and wins come from the save you keep.',
        'Turning cloud save off changes neither save.');
      await d.silent(/This is about|already in use|both profiles/, 'the question with room for both');
      await d.ring(/^Decide later$/, 'the ring');
      const first = await d.page.evaluate(() => [...document.querySelectorAll('.modal.choice button')][0].textContent);
      ok(first === 'Keep both', `and comes first after the lead (${first})`);
      ok(await d.page.evaluate(() => {
        const b = document.querySelector('.cloud-both .btn');
        const r = b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }), 'in sight without scrolling');
      await d.looks(`keep-both-${way}`, { scrolls: true });
      if (way === 'mouse' || way === 'touch') await d.press('Keep both');
      else if (way === 'keys') {
        await d.reach(() => d.page.keyboard.press('ArrowUp'), /^Keep both$/);
        await d.page.keyboard.press('Enter');
      } else {
        await d.reach(() => d.padPress(12), /^Keep both$/);
        await d.padPress(0);
      }
      await d.page.locator('.modal').first().waitFor({ state: 'detached' }).catch(() => {});
      for (let i = 0; i < 4 && await d.page.locator('.modal').count(); i++) await d.press('Close');
      await d.says('Both saves are kept. Profile 1 is the one from the cloud. Profile 2 is the one that was on this device. Switch between them in Settings.', 'Got it', 'Runs 12');
      await d.looks(`keep-both-${way}-note`, { tall: true });
      await d.press('Got it');
      await d.rowShot(`keep-both-${way}-settings`, 'Profile 1 is open');
      await d.picker();
      await d.says('12 runs, 1 win, 210 markers', '57 runs, 9 wins, 4321 markers', 'Run waiting: Card Counter, act 1, 0 rooms cleared', 'Play Profile 2');
      await d.looks(`keep-both-${way}-picker`);
      const until = Date.now() + 10000;
      while (held(world, 'save.2')?.runs !== 57) {
        ok(Date.now() < until, 'Profile 2 goes up');
        await d.page.waitForTimeout(200);
      }
      ok(held(world).runs === 12, 'and the cloud save is Profile 1 still');
      await d.loading(() => d.press('Play Profile 2'));
      await d.says('Runs 57', 'Continue');
      await d.done(`keep both by ${way}`);
    }
  },

  /** A question about Profile 2 waits until it is opened. */
  async 'question: about Profile 2'(browser, dist) {
    const world = puter();
    await account(browser, dist, world, { ...save(1, TWO()), ...save(2, THREE()) }, ['save', 'save.2']);
    const d = await device(browser, dist, world, { keys: { ...BOTH(), ...HINTS } });
    await d.sheet();
    await d.press('Sign in with Puter');
    await d.page.locator('.modal.choice').waitFor();
    await d.says('This is about Profile 1. This device and your Puter account hold different progress.', 'Keep this device\'s save', 'Keep the cloud save',
      'Both profiles are already in use, so only one of these two saves can stay.', 'Turning cloud save off is for both profiles, and changes neither save.');
    await d.silent(/Keep both/, 'no third answer with both in use');
    await d.looks('question-1', { scrolls: true });
    await d.press('Keep this device\'s save');
    await d.page.locator('.modal.choice').waitFor({ state: 'detached' });
    await d.says('Profile 2: needs your choice');
    await d.looks('question-sheet', { scrolls: true });
    await d.home();
    ok(await d.page.locator('.modal.choice').count() === 0, 'and nothing is put on the screen');
    await d.silent(/Profile [12]/, 'the title while Profile 2 asks');
    await d.looks('question-title');
    await d.rowShot('question-settings', 'Profile 2 needs your choice');
    await d.picker();
    await d.says('Cloud save needs your choice. Play Profile 2 to answer.');
    await d.looks('question-picker');
    await d.loading(() => d.press('Play Profile 2'));
    await d.page.locator('.cloud-sign.ask').waitFor();
    await d.says('Cloud save needs your choice', 'Runs 12');
    await d.picker();
    await d.says('Cloud save needs your choice.');
    await d.looks('question-picker-open');
    await d.home();
    await d.press('Cloud save needs your choice');
    await d.page.locator('.modal.choice').waitFor();
    await d.says('This is about Profile 2.', 'Both profiles are already in use');
    await d.looks('question-2', { scrolls: true });
    await d.press('Keep the cloud save');
    await d.page.locator('.modal.choice').waitFor({ state: 'detached' });
    await d.says('Runs 3');
    await d.settings();
    await d.says('Profile 2 is open');
    await d.silent(/needs your choice/, 'and Profile 1 asks nothing');
    await d.done('a question about Profile 2');
  },

  /** A different account: the words name the profile, and say that the other is asked about later. */
  async 'account: a different one'(browser, dist) {
    const world = puter();
    const other = (k) => syncState({ account: 'u-bob', name: 'bob', career: k });
    const keys = { ...BOTH(), ...HINTS, 'puter.deadhand.token': world.token(), 'deadhand.sync': JSON.stringify(other('c-one')), 'deadhand2.sync': JSON.stringify(other('c-two')) };
    const d = await device(browser, dist, world, { keys });
    await d.page.locator('.cloud-sign.ask').waitFor();
    await d.rowShot('account-settings', 'Profile 2 needs your choice');
    await d.home();
    await d.press('Cloud save needs your choice');
    await d.page.locator('.modal.choice').waitFor();
    await d.says('A different Puter account', 'This is about Profile 1.', 'Profile 2 is asked about when you play it.', 'Copy Profile 1 to that account',
      'That account has no Profile 1 yet, so nothing is replaced.');
    await d.looks('account', { scrolls: true });
    await d.done('a different account');
  },

  /** A new device where only Profile 2 is in use: the picker, and no run. */
  async 'signin: only Profile 2 in the account'(browser, dist) {
    const world = puter();
    await account(browser, dist, world, save(2, TWO()), ['save.2']);
    const d = await device(browser, dist, world);
    await d.page.locator('.invite-main:not(.off)').waitFor();
    await d.press('Sign in and play');
    await d.page.locator('.modal.profiles').waitFor();
    await d.says('12 runs, 1 win, 210 markers', 'Play Profile 2', 'Nothing here yet.');
    ok(await d.page.evaluate(() => window.deadhand.screen.value.id === 'title' && !window.deadhand.run.value), 'and no run is started');
    ok(await d.page.locator('.modal.settings').count() === 0, 'over the title, not Settings');
    await d.looks('signin-picker');
    await d.press('Close');
    await d.says('Learn to play');
    await d.silent(/Sign in and play|Profile [12]|Runs/, 'no longer new');
    await d.looks('signin-title');
    await d.picker();
    await d.loading(() => d.press('Play Profile 2'));
    await d.says('Runs 12');
    await d.done('sign in');
  },

  async 'signin: only Profile 2, through Settings or from the title card'(browser, dist) {
    const world = puter();
    await account(browser, dist, world, save(2, TWO()), ['save.2']);
    const d = await device(browser, dist, world);
    await d.press('Settings');
    await d.press('Cloud save');
    await d.press('Sign in with Puter');
    await d.page.locator('.modal.profiles').waitFor();
    await d.says('12 runs, 1 win, 210 markers', 'Play Profile 2', 'Nothing here yet.');
    ok(await d.page.locator('.modal.settings, .modal.cloud').count() === 0, 'over the title, as from the first button');
    await d.done('sign in through Settings');
    // An empty Profile 1 is open beside a Profile 2 in use on this device: the card's button ends there too.
    const c = await device(browser, dist, puter(), { keys: { ...save(2, TWO()), ...HINTS } });
    await c.press('Move to the cloud');
    await c.page.locator('.modal.profiles').waitFor();
    await c.says('Play Profile 2', 'Nothing here yet.');
    await c.done('Move to the cloud');
  },

  /** Every sentence that names a profile, with one in use and with both. */
  async 'words: the title card'(browser, dist) {
    const browsers = 'A browser can clear saved games';
    const cases = {
      'card-local-one': [save(1, ONE()), '57 runs, 9 wins and 4321 markers are kept only on this device.'],
      'card-local-both': [BOTH(), 'Both profiles are kept only on this device.'],
      'card-local-empty-open': [{ ...save(1, ONE()), 'deadhand2.active': '2' }, 'Profile 1 is kept only on this device.'],
    };
    for (const [name, [keys, words]] of Object.entries(cases)) {
      const d = await device(browser, dist, puter(), { keys: { ...keys, ...HINTS } });
      await d.says(words, browsers, 'Move to the cloud');
      await d.looks(name, { tall: phone });
      await d.done(name);
    }
    for (const [name, o, one, both] of [
      ['card-off', { on: false }, 'Cloud save is off, so new progress is kept only on this device.', 'Cloud save is off, so new progress in both profiles is kept only on this device.'],
      ['card-signed-out', { signedOut: true }, 'You have 57 runs, 9 wins and 4321 markers. Until you sign in, new progress is kept only on this device.', 'Until you sign in, new progress is kept only on this device.'],
    ]) {
      for (const [n, keys, words] of [['one', save(1, ONE()), one], ['both', BOTH(), both]]) {
        const world = puter();
        const d = await device(browser, dist, world, { keys: { ...keys, ...HINTS, ...linkedKeys(world, o) } });
        await d.says(words);
        if (n === 'both') await d.silent(/You have/, `${name} with both`);
        await d.looks(`${name}-${n}`, { tall: phone });
        d.errors.length = 0;
        await d.done(`${name} ${n}`);
      }
    }
  },

  async 'words-move: Move progress and the home screen'(browser, dist, bare) {
    for (const [n, keys] of [['one', save(1, ONE())], ['both', BOTH()]]) {
      const two = n === 'both';
      const d = await device(browser, dist, puter(), { keys: { ...keys, ...HINTS } });
      await d.press('Settings');
      await d.press('Move progress');
      await d.says(two ? 'Profile 1 holds 57 runs, 9 wins, 4321 markers.' : 'Here now: 57 runs, 9 wins, 4321 markers.');
      if (two) await d.says('A code holds one profile. To copy Profile 2, play it first.');
      else await d.silent(/Profile/, 'Move progress with one');
      await d.looks(`move-${n}`, { scrolls: true });
      await d.page.waitForFunction(() => document.querySelector('input.code').value);
      const code = await d.page.locator('input.code').inputValue();
      await d.page.locator('textarea.code').fill(code);
      await d.press('Use this code');
      await d.says(two ? 'Profile 1 holds: 57 runs, 9 wins, 4321 markers. The code holds: 57 runs, 9 wins, 4321 markers. It replaces everything in Profile 1. Profile 2 is not touched. You can undo that from this same place.'
        : 'Here now: 57 runs, 9 wins, 4321 markers. The code holds: 57 runs, 9 wins, 4321 markers. It replaces everything here. You can undo that from this same place.');
      await d.looks(`move-replace-${n}`);
      await Promise.all([d.page.waitForEvent('load'), d.press('Replace')]);
      await d.ready();
      await d.press('Settings');
      await d.press('Move progress');
      await d.press('Undo the last move');
      await d.says(two ? 'Profile 1 now: 57 runs, 9 wins, 4321 markers. From before the move:' : 'Here now: 57 runs, 9 wins, 4321 markers. From before the move:');
      await d.looks(`move-undo-${n}`);
      await d.done(`Move progress ${n}`);
      if (!phone) continue;
      // With nothing of cloud save on offer, which is when "Add to home screen" is put up.
      const i = await device(browser, bare, puter(), { keys: { ...keys, ...HINTS }, ios: true });
      await i.press('Add to home screen');
      await i.says('Copy a code here first, then paste it in the app.');
      if (two) await i.says('paste it in the app. Each profile needs its own code.');
      else await i.silent(/profile/i, 'install with one');
      await i.looks(`install-${n}`, { scrolls: true });
      await i.done(`install ${n}`);
    }
  },

  async 'words-move: only Profile 2 in use'(browser, dist) {
    const d = await device(browser, dist, puter(), { keys: { ...save(2, ONE()), 'deadhand2.active': '2', ...HINTS } });
    await d.press('Settings');
    await d.press('Move progress');
    await d.says('Profile 2 holds 57 runs, 9 wins, 4321 markers.');
    await d.silent(/play it first/, 'there is no other to copy');
    await d.page.waitForFunction(() => document.querySelector('input.code').value);
    await d.page.locator('textarea.code').fill(await d.page.locator('input.code').inputValue());
    await d.press('Use this code');
    await d.says('It replaces everything in Profile 2. Profile 1 is not touched.');
    await Promise.all([d.page.waitForEvent('load'), d.press('Replace')]);
    await d.ready();
    await d.press('Settings');
    await d.press('Move progress');
    await d.press('Undo the last move');
    await d.says('Profile 2 now: 57 runs');
    await d.done('Move progress of Profile 2 alone');
  },

  async 'words-cloud: progress only in the profile that is not open'(browser, dist) {
    const world = puter();
    const d = await device(browser, dist, world, { keys: { ...save(2, TWO()), ...HINTS } });
    await d.link();
    // Its copy cannot be read: "Saved to the cloud" is of the empty Profile 1, and must not stand alone.
    world.store['save.2'] = 'not a save';
    await d.sheet();
    await d.press(/^Sync now/);
    await d.says('Profile 2: needs your choice');
    d.errors.length = 0;
    await d.done('cloud sheet with only Profile 2');
  },

  async 'words-cloud: the sheet'(browser, dist) {
    for (const [n, keys] of [['one', save(1, ONE())], ['both', BOTH()]]) {
      const two = n === 'both';
      const world = puter();
      const d = await device(browser, dist, world, { keys: { ...keys, ...HINTS } });
      await d.link();
      await d.sheet();
      await d.says('Sync now', 'Sends this device\'s progress and fetches any newer', two ? 'Delete the cloud copies' : 'Delete the cloud copy',
        two ? 'Cloud save is for both profiles. Turning it off keeps both on this device and leaves the cloud copies in your account. Signing out forgets Puter on this device only.'
          : 'Turning cloud save off keeps your save on this device and leaves the cloud copy in your account. Signing out forgets Puter on this device only.');
      if (two) await d.says('Profile 2: saved');
      else await d.silent(/Profile|profiles/, 'the sheet with one');
      await d.looks(`cloud-on-${n}`, { scrolls: true });
      const del = two ? 'Delete the cloud copies' : 'Delete the cloud copy';
      const yes = two ? 'Delete both cloud copies' : 'Delete the cloud copy';
      await d.press(del);
      await d.says(two ? 'Delete both cloud copies?' : 'Delete the cloud copy?',
        two ? 'This removes the copies of both profiles from your Puter account and turns cloud save off. Both profiles stay on this device. Your other devices keep theirs too, and one that was using a copy asks before making a new one.'
          : 'This removes the copy from your Puter account and turns cloud save off. The save on this device stays.',
        two ? 'Keep the cloud copies' : 'Keep the cloud copy', yes);
      await d.looks(`cloud-delete-${n}`, { scrolls: true });
      // Puter cannot be reached: nothing is deleted.
      world.offline = true;
      await d.press(yes);
      await d.says(two ? 'The cloud copies were not deleted. Try again later.' : 'The cloud copy was not deleted. Try again later.');
      world.offline = false;
      await d.press(del);
      await d.press(yes);
      await d.says(two ? 'The cloud copies are deleted and cloud save is off. Both profiles are still on this device.'
        : 'The cloud copy is deleted and cloud save is off. Your save is still on this device.');
      ok(!Object.keys(world.store).length, `nothing is left in the account (${Object.keys(world.store)})`);
      await d.looks(`cloud-deleted-${n}`, { scrolls: true });
      await d.press('Close');
      await d.press('Close');
      await d.sheet();
      await d.says(two ? 'Optional. Cloud save keeps a copy of both profiles in your own free Puter account, so you can go on with them on another device.'
        : 'Optional. Cloud save keeps a copy of your save in your own free Puter account, so you can go on with it on another device.');
      await d.looks(`cloud-off-${n}`, { scrolls: true });
      d.errors.length = 0;
      await d.done(`cloud sheet ${n}`);
    }
  },
};

(async () => {
  const bare = process.env.PUI_BARE || await make('');
  const dist = process.env.PUI_DIST || await make(APP);
  // No name outside the test resolves, so nothing at all can be reached from it.
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'] });
  let failed = false;
  let ran = 0;
  for (size of SIZES) {
    const [w, h] = size.split('x').map(Number);
    phone = h < 560;
    for (const [name, journey] of Object.entries(JOURNEYS)) {
      const part = name.split(':')[0];
      if (only && part !== only) continue;
      // A phone has no keys and here no controller.
      if (phone && /^(keys|pad)$/.test(part)) continue;
      // No screen of its own: once by mouse and once by finger.
      if (/^(reopen|offline)$/.test(part) && !['1280x720', '667x375'].includes(size)) continue;
      const t = Date.now();
      shotNumber = 0;
      label = `${w}x${h}-${part}`;
      ran++;
      try {
        await journey(browser, dist, bare);
        console.log(`ok   ${size}  ${name}  (${((Date.now() - t) / 1000).toFixed(1)}s)`);
      } catch (err) {
        failed = true;
        console.log(`FAIL ${size}  ${name}\n     ${err.message.split('\n').slice(0, 8).join('\n     ')}`);
        let n = 0;
        for (const c of browser.contexts()) {
          for (const p of c.pages()) if (shots) await p.screenshot({ path: path.join(shots, `FAIL-${label}-${n++}.png`) }).catch(() => {});
          await c.close();
        }
      }
    }
  }
  await browser.close();
  if (!process.env.PUI_DIST) fs.rmSync(dist, { recursive: true, force: true });
  if (!process.env.PUI_BARE) fs.rmSync(bare, { recursive: true, force: true });
  console.log(failed ? 'FAILED' : ran ? `all passed (${checks} checks)` : 'no such part');
  process.exit(failed || !ran ? 1 : 0);
})();
