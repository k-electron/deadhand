// "Reset progress" in a real browser, by mouse, keyboard, controller and touch, with cloud save on, off, unreachable and
// not built in, on two devices, and with the page closed in the middle. Everything at Puter is pretended:
//   node scripts/reset-check.cjs [shotDir] [sizes] [only]
// Nothing is sent to Puter, or anywhere: names do not resolve, and whatever no pretend address below answers is refused.
const { chromium } = require('playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const APP = 'app-00000000-0000-4000-8000-000000000001';
const GAME = 'https://game.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const shots = process.argv[2] && process.argv[2] !== '-' ? path.resolve(process.argv[2]) : null;
const SIZES = (process.argv[3] || '1280x720,1024x600,956x440,667x375').split(',');
const only = process.argv[4];
if (shots) fs.mkdirSync(shots, { recursive: true });

/** In everything played before a reset, so that any of it left over can be found. */
const OLD = 'OLDPROGRESS';
const LAYER = '.deadhand > .layer:not([inert])';
let checks = 0;
const ok = (yes, what) => { if (!yes) throw new Error(`FAILED: ${what}`); checks++; if (process.env.VERBOSE) console.log(`  ok  ${what}`); };

async function make(app) {
  const { build } = await import('vite');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deadhand-reset-'));
  process.env.VITE_PUTER_APP = app;
  await build({ root, logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  return out;
}

// ---------- The pretend Puter ----------

function puter() {
  const world = { store: {}, tokens: new Set(), next: 0, offline: false, calls: 0, stray: [] };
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
  const cors = { 'access-control-allow-origin': GAME, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
  if (world.offline) return route.abort();
  const body = req.postData() ? JSON.parse(req.postData()) : null;
  const token = body?.auth_token ?? (await req.allHeaders()).authorization?.replace('Bearer ', '');
  const reply = (json, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(json) });
  if (!world.tokens.has(token)) return reply({ code: 'token_auth_failed' }, 401);
  world.calls++;
  if (new URL(req.url()).pathname === '/whoami') return reply({ username: 'ann', uuid: 'u-ann', is_temp: false, app_name: APP });
  const { method, args } = body;
  if (method === 'get') return reply({ success: true, result: world.store[args.key] ?? null });
  if (method === 'set') world.store[args.key] = args.value; else delete world.store[args.key];
  return reply({ success: true, result: true });
}

/** What the account holds under `key`, unpacked. */
function held(world, key = 'save') {
  const raw = world.store[key];
  if (!raw) return null;
  const text = zlib.gunzipSync(Buffer.from(raw, 'base64')).toString();
  const doc = JSON.parse(text);
  return { text, doc, meta: JSON.parse(doc.bundle['deadhand.meta']) };
}

// ---------- A device ----------

const career = () => ({
  version: 3, characters: ['gunslinger', 'counter'], contracts: ['first_blood'], seenVices: [OLD], runs: 57, wins: 9, markers: 4321,
  perks: { old_flame: 1 }, rooms: ['gunsmith'], tutorialDone: true,
  history: [{ seed: OLD, character: 'counter', stake: 0, won: true, act: 3, rooms: 21, bestHit: 100, vices: [], daily: false, weekly: false, at: Date.UTC(2026, 0, 3, 14, 5) }],
});
const OWN = { 'deadhand.settings': JSON.stringify({ master: 0.25 }), 'deadhand.hints': JSON.stringify({ on: true, round: 2, from: -1 }) };

let size, phone, label, shotNumber;

/** `seeded`: a device with a career, a run in progress and an Undo copy on it. */
async function device(browser, dist, world, { seeded, pad } = {}) {
  const [width, height] = size.split('x').map(Number);
  const ctx = await browser.newContext({
    serviceWorkers: 'block', viewport: { width, height }, deviceScaleFactor: 1, ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === GAME) {
      const file = path.join(dist, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: 'none' });
      return route.fulfill({ contentType: TYPES[path.extname(file)] ?? 'text/plain', body: fs.readFileSync(file) });
    }
    if (url.origin === 'https://api.puter.com') return api(route, world);
    if (url.origin === 'https://puter.com' && url.pathname === '/action/sign-in') return route.fulfill({ contentType: 'text/html', body: popupPage(world) });
    world.stray.push(route.request().url());
    return route.abort();
  });
  await ctx.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[n]) gl.prototype[n] = () => {};
    }
  });
  if (seeded) {
    await ctx.addInitScript(([meta, own, old]) => {
      if (location.origin !== 'https://game.test' || localStorage.getItem('test.seeded')) return;
      localStorage.setItem('test.seeded', '1');
      localStorage.setItem('deadhand.meta', JSON.stringify(meta));
      for (const [k, v] of Object.entries(own)) localStorage.setItem(k, v);
      localStorage.setItem('deadhand.learned', JSON.stringify([old]));
      localStorage.setItem('deadhand.before-move', JSON.stringify({ 'deadhand.meta': JSON.stringify(meta) }));
    }, [career(), OWN, OLD]);
  }
  if (pad) {
    await ctx.addInitScript(() => {
      const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
      const gp = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: 0 };
      navigator.getGamepads = () => [gp];
      window.padButton = (i, down) => { buttons[i] = { pressed: down, touched: down, value: down ? 1 : 0 }; gp.timestamp = performance.now(); };
    });
  }
  const d = new Device(ctx, world);
  await d.newPage();
  await d.open();
  if (seeded) {
    await d.page.evaluate((seed) => {
      const g = window.deadhand;
      g.startRun({ character: 'gunslinger', stake: 0, seed });
      g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id);
    }, OLD);
    await d.page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
    await d.page.evaluate(() => window.deadhand.goto('title'));
    await d.reload();
  }
  return d;
}

class Device {
  constructor(ctx, world) { Object.assign(this, { ctx, world, errors: [] }); }
  /** Another tab of the same browser. */
  async newPage() {
    const page = await this.ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => this.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|focus-without-user-activation/.test(m.text())) this.errors.push(m.text()); });
    this.page = page;
    return page;
  }
  async open() {
    await this.page.goto(`${GAME}/?debug=1`);
    await this.page.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
  }
  async reload() {
    await this.page.reload();
    await this.page.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
  }
  button(name) { return this.page.locator(LAYER).last().getByRole('button', { name, exact: typeof name === 'string' }).first(); }
  press(name) { const b = this.button(name); return phone ? b.tap() : b.click(); }
  text() { return this.page.locator(LAYER).last().innerText(); }
  async says(words) {
    try {
      // Headings are drawn as lettering, so a dialog's own name counts too.
      const top = this.page.locator(LAYER).last();
      await top.getByText(words).or(top.getByRole('dialog', { name: words })).first().waitFor();
    } catch {
      throw new Error(`FAILED: the screen should say ${words}. It says: ${await this.text()}`);
    }
    checks++;
  }
  stored(key) { return this.page.evaluate((k) => localStorage.getItem(k), key); }
  everything() {
    return this.page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'test.seeded').sort().map((k) => `${k}=${localStorage.getItem(k)}`).join('\n'));
  }
  /** The stored progress, for telling that nothing has changed it. */
  progress() {
    return this.page.evaluate(() => ['deadhand.meta', 'deadhand.run', 'deadhand.learned', 'deadhand.before-move'].map((k) => localStorage.getItem(k)).join('\n'));
  }
  focus() { return this.page.evaluate(() => (document.activeElement === document.body ? '' : (document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent || '').trim())); }
  async reach(step, want) {
    for (let i = 0; i < 60; i++) {
      if (want.test(await this.focus())) return;
      await step();
    }
    throw new Error(`FAILED: could not reach ${want}; on ${await this.focus()}`);
  }
  async padPress(i, hold = 80) {
    await this.page.evaluate((b) => window.padButton(b, true), i);
    await this.page.waitForTimeout(hold);
    await this.page.evaluate((b) => window.padButton(b, false), i);
    await this.page.waitForTimeout(80);
  }
  dialog() { return this.page.locator('.modal.reset'); }
  async closed(what) { await this.dialog().waitFor({ state: 'detached' }); ok(true, what); }
  async warning() {
    await this.press('Settings');
    await this.press('Reset progress');
    await this.dialog().waitFor();
  }
  armed() { return this.page.locator('.reset-acts .btn.primary:not(.off)').waitFor(); }
  /** Presses the erasing button and waits for the game to have started again. */
  async erase(how = () => this.press('Erase my progress')) {
    await this.armed();
    await Promise.all([this.page.waitForEvent('load'), how()]);
    await this.page.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
    await this.page.locator('.modal.reset-done').waitFor();
    await this.page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
  }
  async home() {
    for (let i = 0; i < 4 && await this.page.locator('.deadhand > .layer').count() > 1; i++) await this.page.keyboard.press('Escape');
    await this.page.locator('.screen-title').waitFor();
  }
  /** As a brand new player finds it. */
  async isNew(what) {
    const now = await this.page.evaluate(() => {
      const g = window.deadhand;
      return { screen: g.screen.value.id, runs: g.meta.value.runs, wins: g.meta.value.wins, markers: g.meta.value.markers, saved: g.hasSavedRun.value, characters: g.meta.value.characters.length };
    });
    ok(now.screen === 'title' && now.runs === 0 && now.wins === 0 && now.markers === 0 && !now.saved && now.characters === 1, `${what}: a new player (${JSON.stringify(now)})`);
    const all = await this.everything();
    ok(!all.includes(OLD), `${what}: nothing from before is stored (${all.split('\n').filter((l) => l.includes(OLD)).map((l) => l.slice(0, 60))})`);
    ok(await this.stored('deadhand.before-move') === null && await this.stored('deadhand.run') === null, `${what}: no Undo copy and no run`);
    ok(await this.page.locator('.screen-title .btn.learn').count() === 1, `${what}: the lesson is offered`);
    ok(await this.page.locator('.screen-title .record').count() === 0, `${what}: no record on the title`);
  }
  /** The screen as it is, once it has finished wiping in. */
  async picture(name) {
    if (!shots) return;
    await this.page.waitForTimeout(500);
    await this.page.screenshot({ path: path.join(shots, `${label}-${String(++shotNumber).padStart(2, '0')}-${name}.png`) });
  }
  /** After a screenshot's check that the dialog fits and both answers are in sight. */
  async shot(name) {
    await this.page.waitForTimeout(200);
    const wrong = await this.page.evaluate(() => {
      const out = [];
      const modal = [...document.querySelectorAll('.modal.reset, .modal.reset-done')].pop();
      if (!modal) return { out, scrolls: 0 };
      for (const el of [modal, ...modal.querySelectorAll('*')]) {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > innerWidth + 1 || r.left < -1)) out.push(`${el.tagName}.${el.className} runs off the side`);
      }
      for (const b of modal.querySelectorAll('.btn')) {
        const r = b.getBoundingClientRect();
        if (r.bottom > innerHeight + 1 || !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) out.push(`"${b.textContent}" is out of sight`);
        if (r.height < 40) out.push(`"${b.textContent}" is only ${Math.round(r.height)}px high`);
      }
      // Every word of the warning is in sight as it opens: none below the fold or under the answers.
      const fold = modal.querySelector('.reset-acts')?.getBoundingClientRect().top ?? innerHeight;
      for (const el of modal.querySelectorAll('.reset-body > p, .reset-body li')) {
        if (el.getBoundingClientRect().bottom > fold + 1) out.push(`"${el.textContent.slice(0, 40)}" is out of sight`);
      }
      return { out, scrolls: modal.scrollHeight - modal.clientHeight };
    });
    ok(!wrong.out.length, `${name} at ${size}: ${wrong.out.join('; ')}`);
    if (wrong.scrolls > 4) console.log(`  note ${name} at ${size}: the dialog scrolls by ${wrong.scrolls}px`);
    if (shots) await this.page.screenshot({ path: path.join(shots, `${label}-${String(++shotNumber).padStart(2, '0')}-${name}.png`) });
  }
  /** Signs in through Settings and waits for the first copy. */
  async link() {
    await this.press('Settings');
    await this.press('Cloud save');
    await this.page.locator('.modal.cloud').waitFor();
    await this.press('Sign in with Puter');
    await this.page.waitForFunction(() => JSON.parse(localStorage.getItem('deadhand.sync') ?? '{}').at, null, { timeout: 8000 });
    await this.reload();
  }
  async synced() {
    try {
      await this.page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('deadhand.sync') ?? '{}'); return !s.wiped && !s.owed?.length; }, null, { timeout: 15000 });
    } catch {
      throw new Error(`FAILED: the reset has not gone up. State: ${(await this.stored('deadhand.sync'))?.replace(/"bases":.*?"moved"/, '"moved"')} lease: ${await this.stored('deadhand.sync.lease')}`);
    }
  }
  /** A page closed during a round of syncing keeps its turn for a minute, which is not waited out here. */
  endTurn() { return this.page.evaluate(() => localStorage.removeItem('deadhand.sync.lease')); }
  async done(what) {
    ok(!this.errors.length, `${what}: no errors (${this.errors.join('; ')})`);
    ok(!this.world.stray.length, `${what}: nothing asked of anyone else (${this.world.stray.join(' ')})`);
    await this.ctx.close();
  }
}

/** No copy of the old progress in the account, in either place. */
function clean(world, what) {
  for (const key of ['save', 'save.before']) {
    const doc = held(world, key);
    if (doc) ok(!doc.text.includes(OLD), `${what}: the account's ${key} holds nothing from before`);
  }
}

// ---------- The journeys ----------

const JOURNEYS = {
  /** The whole of it, by mouse or by finger, in a build with no cloud save. */
  async 'local: pointer'(browser, dist, bare) {
    const world = puter();
    const d = await device(browser, bare, world, { seeded: true });
    await d.press('Settings');
    const row = d.page.locator('.reset-row .btn');
    const last = await d.page.evaluate(() => {
      const modal = document.querySelector('.modal');
      return [...modal.querySelectorAll('button, input')].pop().textContent;
    });
    ok(last === 'Reset progress', `it is the very last thing in Settings (${last})`);
    await row.scrollIntoViewIfNeeded();
    const apart = await d.page.evaluate(() => {
      const mine = document.querySelector('.reset-row .btn').getBoundingClientRect();
      return Math.min(...[...document.querySelectorAll('.modal button')].filter((b) => !b.closest('.reset-row')).map((b) => mine.top - b.getBoundingClientRect().bottom));
    });
    ok(apart >= 30, `and well away from the other buttons (${Math.round(apart)}px)`);
    await d.picture('settings');

    // A double tap on the row opens the warning and no more.
    const was = await d.progress();
    const box = await row.boundingBox();
    const at = [box.x + box.width / 2, box.y + box.height / 2];
    const tap = () => (phone ? d.page.touchscreen.tap(...at) : d.page.mouse.click(...at));
    await tap(); await tap();
    await d.page.waitForTimeout(200);
    ok(await d.progress() === was, 'a double tap on the row erases nothing');
    if (!await d.dialog().count()) await d.press('Reset progress');
    // The player's own numbers, as the game holds them.
    const m = await d.page.evaluate(() => window.deadhand.meta.value);
    ok(m.runs === 57 && m.markers >= 4321, 'the career is the seeded one');
    for (const words of ['57 runs, 9 wins', `${m.markers} markers`, '2 characters', '2 Parlour purchases', `${m.contracts.length} contracts done`, 'Records and past runs', 'The run in progress', 'Sound, controls and comfort settings stay.', 'This cannot be undone.', /Move progress/]) await d.says(words);
    ok(!/cloud|Puter|account/i.test(await d.dialog().innerText()), 'not a word about the cloud without it');

    // The button is not ready at once, however it is pressed.
    const erase = d.button('Erase my progress');
    const spot = await erase.boundingBox();
    for (let i = 0; i < 3; i++) await (phone ? d.page.touchscreen.tap(spot.x + spot.width / 2, spot.y + spot.height / 2) : d.page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2));
    await d.page.waitForTimeout(150);
    ok(await d.progress() === was && await d.dialog().count() === 1, 'presses on arrival do nothing');
    await d.armed();
    await d.shot('warning');
    await d.press('Keep my progress');
    await d.closed('Keep closes it');
    ok(await d.progress() === was, 'and nothing has changed');

    await d.press('Reset progress');
    await d.erase();
    await d.says('Progress reset');
    await d.says('You are starting again as a new player.');
    ok(!/cloud/i.test(await d.text()), 'and nothing about the cloud');
    await d.shot('done');
    await d.press('OK');
    await d.isNew('after');
    ok((await d.stored('deadhand.settings')).includes('0.25'), 'the settings stay');
    ok(JSON.parse(await d.stored('deadhand.hints')).round === 0 && JSON.parse(await d.stored('deadhand.hints')).from !== -1, 'hints are a newcomer\'s again');
    await d.picture('title-after');
    await d.reload();
    ok(await d.page.locator('.modal.reset-done').count() === 0, 'it is said once');
    await d.isNew('after another load');
    ok(!world.calls, 'nothing asked of Puter');
    await d.done('local pointer');
  },

  async 'local: keyboard'(browser, dist, bare) {
    const d = await device(browser, bare, puter(), { seeded: true });
    const key = (k) => () => d.page.keyboard.press(k);
    const was = await d.progress();
    await d.reach(key('ArrowDown'), /^Settings$/);
    await d.page.keyboard.press('Enter');
    await d.page.locator('.modal').waitFor();
    await d.reach(key('Tab'), /^Reset progress$/);
    // Held down, the key that opened it presses nothing further.
    for (let i = 0; i < 6; i++) await d.page.keyboard.down('Enter');
    await d.page.waitForTimeout(100);
    await d.page.keyboard.up('Enter');
    ok(await d.dialog().count() === 1, 'the warning is up after a held key');
    ok(await d.focus() === 'Keep my progress', `the safe answer has the focus (${await d.focus()})`);
    ok(await d.progress() === was, 'and nothing has changed');
    await d.shot('keyboard-focus');
    await d.page.keyboard.press('Escape');
    await d.closed('Escape keeps');
    ok(await d.progress() === was, 'and changes nothing');

    // Pressed too soon, and then held until well after it is ready.
    await d.reach(key('Tab'), /^Reset progress$/);
    await d.page.keyboard.press('Enter');
    await d.dialog().waitFor();
    await d.reach(key('ArrowRight'), /^Erase my progress$/).catch(() => d.reach(key('Tab'), /^Erase my progress$/));
    await d.page.keyboard.down('Enter');
    await d.page.waitForTimeout(1300);
    for (let i = 0; i < 6; i++) await d.page.keyboard.down('Enter');
    await d.page.keyboard.up('Enter');
    await d.page.waitForTimeout(100);
    ok(await d.progress() === was && await d.dialog().count() === 1, 'a key held from before it was ready erases nothing');
    await d.page.keyboard.down(' ');
    for (let i = 0; i < 3; i++) await d.page.keyboard.down(' ');
    ok(await d.progress() === was, 'nor does space until it is let go');
    await d.erase(() => d.page.keyboard.up(' '));
    ok(await d.focus() === 'OK', `OK has the focus (${await d.focus()})`);
    await d.page.keyboard.press('Enter');
    await d.isNew('by keyboard');
    await d.done('keyboard');
  },

  async 'local: controller'(browser, dist, bare) {
    const d = await device(browser, bare, puter(), { seeded: true, pad: true });
    const was = await d.progress();
    const pad = (i) => () => d.padPress(i);
    await d.padPress(13);
    await d.reach(pad(13), /^Settings$/).catch(() => d.reach(pad(15), /^Settings$/));
    await d.padPress(0);
    await d.page.locator('.modal').waitFor();
    await d.reach(pad(13), /^Reset progress$/);
    await d.padPress(0, 1500);
    ok(await d.dialog().count() === 1 && await d.focus() === 'Keep my progress', `a held A opens it and stays on the safe answer (${await d.focus()})`);
    await d.padPress(1);
    await d.closed('B keeps');
    ok(await d.progress() === was, 'and changes nothing');
    await d.reach(pad(13), /^Reset progress$/);
    await d.padPress(0);
    await d.padPress(0);
    await d.closed('A twice keeps: the second lands on the safe answer');
    ok(await d.progress() === was, 'and changes nothing');
    await d.reach(pad(13), /^Reset progress$/);
    await d.padPress(0);
    await d.dialog().waitFor();
    await d.reach(pad(15), /^Erase my progress$/).catch(() => d.reach(pad(13), /^Erase my progress$/));
    await d.padPress(0);
    ok(await d.progress() === was, 'A before it is ready does nothing');
    await d.armed();
    await d.shot('controller');
    await d.erase(() => d.padPress(0).catch(() => {}));
    await d.page.waitForTimeout(100);
    await d.padPress(0);
    await d.isNew('by controller');
    await d.done('controller');
  },

  async 'asked as someone new again'(browser, dist) {
    for (const how of ['never asked', 'chose this device', 'signed out', 'off']) {
      const world = puter();
      const a = await device(browser, dist, world, { seeded: true });
      if (how === 'chose this device') await a.page.evaluate(() => localStorage.setItem('puter.deadhand.choice', 'device'));
      if (how === 'signed out' || how === 'off') {
        await a.link();
        await a.press('Settings');
        await a.press('Cloud save');
        if (how === 'off') await a.press('Turn cloud save off');
        await a.press('Sign out');
        await a.page.waitForFunction(() => !localStorage.getItem('puter.deadhand.token'));
        await a.home();
      }
      await a.reload();
      await a.warning();
      await a.erase();
      await a.press('OK');
      await a.reload();
      await a.button(/Sign in and play/).waitFor();
      await a.isNew(how);
      ok(!/Move to the cloud|57 runs|4[0-9]{3} markers/.test(await a.text()), `${how}: no card, and no old numbers`);
      ok(await a.page.locator('.title-card').count() === 0, `${how}: no card`);
      if (how === 'signed out') await a.picture('asked-again');
      await a.done(how);
    }
  },

  async 'cloud on: two devices'(browser, dist) {
    const world = puter();
    const a = await device(browser, dist, world, { seeded: true });
    await a.link();
    const b = await device(browser, dist, world);
    await b.link();
    await b.page.waitForFunction(() => window.deadhand.meta.value.runs === 57);
    ok(held(world).meta.runs === 57, 'the account holds the career');
    world.store['save.before'] = world.store.save;

    await a.warning();
    await a.says('Cloud save is on. This also erases your cloud copy, and the progress on every other device signed in to it.');
    await a.says(/So do your Puter sign-in and account/);
    await a.armed();
    await a.shot('warning-cloud');
    await a.erase();
    await a.synced();
    await a.says(/Your cloud copy has been erased too/);
    await a.shot('done-cloud');
    ok(held(world).meta.runs === 0 && held(world).doc.epoch >= 1000, 'the account holds a clean save, as a replacement');
    clean(world, 'after the reset');
    await a.press('OK');
    await a.isNew('the device that reset');
    ok(await a.button(/^Play$/).count() === 1 && await a.button(/Sign in and play/).count() === 0 && await a.page.locator('.title-card').count() === 0, 'signed in with cloud save on: the usual Play, and no card');

    await b.reload();
    await b.page.waitForFunction(() => window.deadhand.meta.value.runs === 0);
    await b.says('Your progress was reset on another device.');
    await b.shot('other-device');
    await b.isNew('the other device');
    await b.press('Got it');
    await b.reload();
    await b.page.waitForTimeout(500);
    ok(!/reset on another device/.test(await b.text()), 'and it is told once');
    await a.done('cloud a');
    await b.done('cloud b');
  },

  async 'cloud unreachable'(browser, dist) {
    const world = puter();
    const a = await device(browser, dist, world, { seeded: true });
    await a.link();
    const b = await device(browser, dist, world);
    await b.link();
    world.offline = true;
    const doc = world.store.save;
    await a.warning();
    await a.erase();
    await a.says(/Your cloud copy is not erased yet. It will be as soon as the game can reach Puter/);
    await a.shot('done-unreachable');
    ok(world.store.save === doc, 'the account is as it was');
    await a.press('OK');
    await a.isNew('wiped at once');
    // Played meanwhile, then opened again with Puter back.
    await a.page.evaluate(() => {
      const m = JSON.parse(localStorage.getItem('deadhand.meta') ?? 'null') ?? window.deadhand.meta.value;
      localStorage.setItem('deadhand.meta', JSON.stringify({ ...m, runs: 1, markers: 7, seenVices: ['SINCE'] }));
    });
    world.offline = false;
    await a.reload();
    await a.synced();
    ok(held(world).meta.runs === 1 && held(world).meta.markers === 7, 'the reset went up, with what was played since');
    clean(world, 'once reachable');
    await b.reload();
    await b.page.waitForFunction(() => window.deadhand.meta.value.runs === 1);
    ok(!(await b.everything()).includes(OLD), 'the other device holds nothing from before');
    await a.done('unreachable a');
    await b.done('unreachable b');
  },

  async 'cloud turned off and signed out'(browser, dist) {
    for (const how of ['off', 'out']) {
      const world = puter();
      const a = await device(browser, dist, world, { seeded: true });
      await a.link();
      if (how === 'off') {
        await a.page.evaluate(() => {
          const s = JSON.parse(localStorage.getItem('deadhand.sync'));
          localStorage.setItem('deadhand.sync', JSON.stringify({ ...s, on: false }));
          localStorage.setItem('deadhand.cloud', 'off');
        });
        await a.reload();
      } else {
        await a.press('Settings');
        await a.press('Cloud save');
        await a.press('Sign out');
        await a.page.waitForFunction(() => JSON.parse(localStorage.getItem('deadhand.sync')).halt === 'signed-out');
        await a.home();
      }
      const doc = world.store.save;
      await a.warning();
      await a.says(how === 'off'
        ? 'Cloud save is off. Your cloud copy is erased when you next turn it on here with ann. Anything played on your other devices before then goes too.'
        : 'You are signed out of Puter. Your cloud copy is erased when you next sign in here as ann. Anything played on your other devices before then goes too.');
      await a.armed();
      await a.shot(`warning-${how}`);
      await a.erase();
      await a.says(how === 'off' ? /not erased yet. It will be if you turn cloud save on again/ : /not erased yet. Sign in as ann to erase it/);
      await a.shot(`done-${how}`);
      await a.press('OK');
      await a.reload();
      await a.page.waitForTimeout(600);
      ok(world.store.save === doc, `${how}: nothing is sent while not syncing`);
      // Back again, by the button for it.
      await a.press('Settings');
      await a.press('Cloud save');
      await a.press(how === 'off' ? 'Turn on cloud save' : 'Sign in with Puter');
      await a.synced();
      ok(held(world).meta.runs === 0, `${how}: the account is erased when it is back`);
      clean(world, how);
      ok(await a.page.locator('.modal.choice').count() === 0, `${how}: and nothing is asked`);
      await a.home();
      await a.isNew(how);
      await a.done(how);
    }
  },

  async 'page closed in the middle'(browser, dist) {
    let wiped = 0, whole = 0;
    for (const after of [0, 1, 3, 6, 10, 15, 22, 40]) {
      const world = puter();
      const a = await device(browser, dist, world, { seeded: true });
      await a.link();
      const was = await a.progress();
      await a.warning();
      await a.armed();
      // From this many changes to storage on, the page is as good as gone.
      await a.page.evaluate((n) => {
        let left = n;
        for (const op of ['setItem', 'removeItem']) {
          const real = Storage.prototype[op];
          Storage.prototype[op] = function (...args) {
            if (this === localStorage && left-- <= 0) { Storage.prototype.setItem = Storage.prototype.removeItem = () => { throw new Error('gone'); }; throw new Error('gone'); }
            return real.apply(this, args);
          };
        }
      }, after);
      world.offline = true;
      await a.press('Erase my progress');
      // Long enough for it to have got as far as it is going to.
      await a.page.waitForTimeout(400);
      await a.page.close();
      a.errors.length = 0;
      await a.newPage();
      await a.open();
      const runs = await a.page.evaluate(() => window.deadhand.meta.value.runs);
      if (runs === 0) {
        wiped++;
        await a.isNew(`closed after ${after} changes`);
      } else {
        whole++;
        ok(await a.progress() === was, `closed after ${after} changes: whole`);
      }
      world.offline = false;
      await a.endTurn();
      await a.reload();
      await a.page.waitForTimeout(600);
      if (runs === 0) { await a.synced(); clean(world, `closed after ${after}`); }
      else ok(held(world).meta.runs === 57, 'a reset not made is not sent');
      await a.done(`closed after ${after}`);
    }
    ok(wiped && whole, `seen both ways (${wiped} wiped, ${whole} whole)`);

    // Closed the moment it is done, before any upload.
    const world = puter();
    const a = await device(browser, dist, world, { seeded: true });
    await a.link();
    await a.warning();
    await a.armed();
    world.offline = true;
    await a.press('Erase my progress');
    await a.page.waitForFunction(() => localStorage.getItem('deadhand.tab') === '"reset"');
    await a.page.close();
    a.errors.length = 0;
    ok(held(world).meta.runs === 57, 'closed before anything went up');
    world.offline = false;
    await a.newPage();
    await a.open();
    await a.endTurn();
    await a.reload();
    await a.synced();
    await a.isNew('closed at once');
    ok(held(world).meta.runs === 0, 'and it goes up at the next start');
    clean(world, 'closed at once');
    await a.done('closed at once');
  },

  async 'a second tab'(browser, dist) {
    const world = puter();
    const d = await device(browser, dist, world, { seeded: true });
    const first = d.page;
    const second = await d.newPage();
    await d.open();
    await d.press('Continue');
    await second.waitForFunction(() => window.deadhand.screen.value.id !== 'title');
    d.page = first;
    await first.bringToFront();
    const was = await d.progress();
    await d.warning();
    await d.armed();
    await d.press('Erase my progress');
    await d.says('Deadhand is in a run in another tab. Close that tab, then try again. Nothing was erased.');
    ok(await d.progress() === was, 'nothing was');
    await d.shot('other-tab');
    await second.close();
    d.errors.length = 0;
    // A tab left on the title follows.
    const third = await d.newPage();
    await d.open();
    d.page = first;
    await first.bringToFront();
    await d.erase();
    await third.waitForFunction(() => window.deadhand.meta.value.runs === 0 && !window.deadhand.hasSavedRun.value);
    ok(true, 'the other tab follows');
    await third.evaluate(() => window.deadhand.learn('from-the-other-tab'));
    ok(!(await d.everything()).includes(OLD), 'and writes nothing back');
    await third.close();
    await d.done('second tab');
  },

  async 'newer save, and storage that refuses'(browser, dist, bare) {
    const world = puter();
    const a = await device(browser, bare, world, { seeded: true });
    const was = await a.progress();
    await a.warning();
    await a.armed();
    await a.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await a.press('Erase my progress');
    await a.says('The game could not save on this device, so nothing was erased.');
    await a.shot('refused');
    ok(await a.progress() === was, 'and nothing was');
    await a.page.keyboard.press('Escape');
    await a.closed('and it can be left');
    await a.reload();
    await a.page.evaluate(() => localStorage.setItem('deadhand.meta', JSON.stringify({ version: 99 })));
    await a.reload();
    await a.press('Settings').catch(() => {});
    ok(await a.page.locator('.reset-row').count() === 0, 'not offered over a newer save');
    a.errors.length = 0;
    await a.done('refused');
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
      // A phone has no keys.
      if (phone && /keyboard|controller/.test(name)) continue;
      // The slow ones, once by mouse and once by finger.
      if (/middle|second tab/.test(name) && !['1280x720', '667x375'].includes(size)) continue;
      const t = Date.now();
      try {
        await journey(browser, dist, bare);
        console.log(`ok   ${size}  ${name}  (${((Date.now() - t) / 1000).toFixed(1)}s)`);
      } catch (err) {
        failed = true;
        console.log(`FAIL ${size}  ${name}\n     ${err.message.split('\n').slice(0, 8).join('\n     ')}`);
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
