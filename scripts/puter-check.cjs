// The Puter half of cloud saves in a real browser, with everything at Puter pretended: node scripts/puter-check.cjs
// Builds the game twice, with no app id and with one, and answers every request itself. Nothing is sent to Puter, or
// anywhere: names do not resolve, and whatever no pretend address below answers is refused and counted.
const { chromium, devices } = require('playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const APP = 'app-00000000-0000-4000-8000-000000000000';
const GAME = 'https://game.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const ok = (yes, what) => { if (!yes) throw new Error(`FAILED: ${what}`); console.log(`ok  ${what}`); };

/** A real build. With `hook`, the page can load the cloud chunk as a screen will. */
async function make(app, hook) {
  const { build } = await import('vite');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deadhand-puter-'));
  process.env.VITE_PUTER_APP = app;
  await build({
    root, logLevel: 'error', build: { outDir: out, emptyOutDir: true },
    plugins: hook ? [{
      name: 'test-hook',
      transform: (code, id) => (id.endsWith('/src/main.ts') ? `${code}\nwindow.loadCloud = () => import('./cloud/puterIndex');` : null),
    }] : [],
  });
  return out;
}

/** The pretend window at Puter: asks who opened it, as the real one does without a referrer, and hands over a token. */
const POPUP = `<!doctype html><title>pretend Puter</title><button id="yes">Sign in</button><script>
const id = new URL(location.href).searchParams.get('msg_id');
let to = null;
addEventListener('message', (e) => { if (e.source === opener && e.data.msg === 'originResponse') to = e.origin; });
opener.postMessage({ msg: 'requestOrigin' }, '*');
document.getElementById('yes').onclick = () => {
  opener.postMessage({ msg: 'puter.token', msg_id: id, success: true, token: 'signed.in.tok' }, to);
  close();
};
</script>`;

async function context(browser, dist, opts = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 900, height: 600 }, deviceScaleFactor: 0.5, ...opts });
  const seen = { puter: [], api: [], stray: [], game: [], pages: {}, store: {} };
  await ctx.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === GAME) {
      seen.game.push({ url: req.url(), referer: req.headers().referer ?? '' });
      const file = path.join(dist, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: 'none' });
      return route.fulfill({ contentType: TYPES[path.extname(file)] ?? 'text/plain', body: fs.readFileSync(file) });
    }
    if (seen.pages[url.origin]) return route.fulfill({ contentType: 'text/html', body: seen.pages[url.origin](url), headers: { 'referrer-policy': 'strict-origin-when-cross-origin' } });
    if (/(^|\.)puter\.(com|site|work)$/.test(url.hostname)) seen.puter.push(`${req.method()} ${url.origin}${url.pathname}`);
    if (url.origin === 'https://puter.com' && url.pathname === '/action/sign-in') {
      seen.popup = req.url();
      return route.fulfill({ contentType: 'text/html', body: POPUP });
    }
    if (url.origin === 'https://api.puter.com') {
      const cors = { 'access-control-allow-origin': GAME, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
      const h = await req.allHeaders();
      const body = req.postData() ? JSON.parse(req.postData()) : null;
      seen.api.push({ path: url.pathname, type: h['content-type'], cookie: h.cookie, token: body?.auth_token ?? h.authorization?.replace('Bearer ', ''), body });
      const reply = (json, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(json) });
      if (seen.fail) return seen.fail(route, cors);
      if (url.pathname === '/whoami') return reply({ username: 'ann', uuid: 'u-1', is_temp: false, app_name: APP });
      const { method, args } = body;
      if (method === 'get') return reply({ success: true, result: seen.store[args.key] ?? null });
      if (method === 'set') seen.store[args.key] = args.value; else delete seen.store[args.key];
      return reply({ success: true, result: true });
    }
    seen.stray.push(req.url());
    return route.abort();
  });
  return { ctx, seen };
}

/** The frame Puter's desktop puts an app in (UI/UIWindow.js). */
const framing = (src) => `<!doctype html><iframe style="width:100%;height:560px" allow="screen-wake-lock; autoplay; gamepad" src="${src.replace(/&/g, '&amp;')}"
  sandbox="allow-forms allow-modals allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts allow-top-navigation-by-user-activation allow-downloads allow-presentation allow-storage-access-by-user-activation"></iframe>`;
const WORDS = (tok) => `puter.app_instance_id=i-1&puter.app.id=${APP}&puter.auth.token=${tok}&utm_source=puter.com`;

const ready = (page) => page.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
const watch = (page, errors, said) => {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => said.push(m.text()));
};

async function play(page) {
  await page.evaluate(() => {
    const d = window.deadhand;
    d.startRun({ character: 'gunslinger', stake: 0, seed: 'PUTER' });
    d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id);
  });
  await page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
  await page.waitForTimeout(500);
}

/** A button whose handler calls signIn with nothing awaited before it, and notes whether the tap still counted. */
const addButton = (page) => page.evaluate(async () => {
  const cloud = await window.loadCloud();
  window.cloud = cloud;
  const real = window.realOpen ?? (window.realOpen = window.open.bind(window));
  window.open = (...a) => { window.active = navigator.userActivation.isActive; return window.blockIt ? null : real(...a); };
  const b = document.createElement('button');
  b.id = 'signin';
  b.textContent = 'sign in';
  b.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;pointer-events:auto';
  b.onclick = () => { window.result = null; cloud.signIn().then((r) => { window.result = r; }); };
  document.body.append(b);
});
const result = (page) => page.waitForFunction(() => window.result, null, { timeout: 10000 }).then((h) => h.jsonValue());

(async () => {
  const bare = await make('', false);
  const dist = await make(APP, true);
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  const errors = [], said = [];

  // A build with no app id.
  {
    const { ctx, seen } = await context(browser, bare);
    const page = await ctx.newPage();
    watch(page, errors, said);
    await page.goto(`${GAME}/?debug=1&${WORDS('dormant.tok.x')}`);
    await ready(page);
    ok(page.url().includes('dormant.tok.x'), 'with no app id the address is left alone');
    await play(page);
    ok(seen.puter.length === 0 && seen.api.length === 0 && seen.stray.length === 0, 'and nothing is asked of Puter or anyone');
    ok(await page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).every((k) => !k.includes('puter'))), 'and nothing of Puter is stored');
    await ctx.close();
  }

  // A normal visit, then signing in, saving and signing out.
  {
    const { ctx, seen } = await context(browser, dist);
    const page = await ctx.newPage();
    watch(page, errors, said);
    await page.goto(`${GAME}/?debug=1`);
    await ready(page);
    await play(page);
    ok(seen.puter.length === 0 && seen.stray.length === 0, 'a normal visit makes no request to any Puter host');
    const before = seen.game.length;
    await addButton(page);
    ok(seen.puter.length === 0, `loading the cloud chunk asks nothing of Puter (${seen.game.length - before} file from our own site)`);
    ok(await page.evaluate(() => window.cloud.available && !window.cloud.signedIn()), 'available, and not signed in');

    let opening = ctx.waitForEvent('page');
    await page.click('#signin');
    let popup = await opening;
    ok(await page.evaluate(() => window.active), 'the window is opened while the tap still counts');
    await popup.locator('#yes').click();
    ok(await result(page) === 'signed-in', 'sign-in comes back through the window');
    ok(/embedded_in_popup=true&msg_id=[0-9a-f-]{36}&request_auth=true$/.test(seen.popup), 'at Puter\'s sign-in address, asking for no temporary account');

    const round = await page.evaluate(async () => {
      const store = window.cloud.puterStore();
      const who = await store.who();
      const empty = await store.read();
      await store.write('H4sIdoc');
      await store.writeBefore('H4sIold');
      const back = await store.read();
      await store.remove();
      return { who, empty, back, gone: await store.read() };
    });
    ok(round.who.id === 'u-1' && round.empty === null && round.back === 'H4sIdoc' && round.gone === null, 'who, read, write and remove go round');
    ok(seen.api.every((r) => r.token === 'signed.in.tok' && !r.cookie), 'with the token and no cookie');
    ok(seen.api.filter((r) => r.path === '/drivers/call').every((r) => r.type === 'text/plain;actually=json'), 'calls sent as Puter\'s simple request');

    await page.evaluate(() => {
      window.call = () => window.cloud.puterStore({ timeoutMs: 1500 }).read().then(() => 'ok', (e) => e.kind);
    });
    const fails = [
      ['offline', (route) => route.abort('internetdisconnected')],
      ['offline', (route) => new Promise(() => {})],
      ['damaged', (route, cors) => route.fulfill({ status: 200, headers: cors, contentType: 'text/html', body: '<h1>hello</h1>' })],
      ['allowance-spent', (route, cors) => route.fulfill({ status: 402, headers: cors, body: '{"code":"insufficient_funds"}' })],
      // No CORS headers: the page may not read it at all.
      ['offline', (route) => route.fulfill({ status: 502, contentType: 'text/html', body: 'bad gateway' })],
      ['signed-out', (route, cors) => route.fulfill({ status: 401, headers: cors, body: '{"code":"token_auth_failed"}' })],
    ];
    for (const [kind, fail] of fails) {
      seen.fail = fail;
      const got = await page.evaluate(() => window.call());
      ok(got === kind, `a failing reply comes out as ${kind} (${got})`);
    }
    seen.fail = null;
    ok(await page.evaluate(() => !window.cloud.signedIn()), 'a token Puter refused is forgotten');

    opening = ctx.waitForEvent('page');
    await page.click('#signin');
    popup = await opening;
    await popup.waitForLoadState();
    await popup.close();
    ok(await result(page) === 'closed', 'a window shut by the player ends as closed');
    opening = ctx.waitForEvent('page');
    await page.click('#signin');
    popup = await opening;
    await page.evaluate(() => window.cloud.cancelSignIn());
    ok(await result(page) === 'closed' && (popup.isClosed() || await popup.waitForEvent('close').then(() => true)), 'cancelling shuts the window');
    await page.evaluate(() => { window.blockIt = true; });
    await page.click('#signin');
    ok(await result(page) === 'blocked', 'a blocked window is said to be blocked');
    await page.evaluate(() => { window.blockIt = false; });
    opening = ctx.waitForEvent('page');
    await page.click('#signin');
    await (await opening).locator('#yes').click();
    await result(page);
    const asked = seen.puter.length;
    await page.evaluate(() => window.cloud.signOut());
    ok(await page.evaluate(() => !window.cloud.signedIn() && !localStorage.getItem('puter.deadhand.token')), 'signing out forgets the token');
    ok(seen.puter.length === asked, 'and sends nothing');
    ok(seen.stray.length === 0, `no other request left the game ${seen.stray.join(' ')}`);
    await ctx.close();
  }

  // Puter's window.
  {
    const { ctx, seen } = await context(browser, dist);
    // Inside Puter the game turns cloud saves on by itself (cloud-check covers that). This is about the launch alone.
    await ctx.addInitScript(() => localStorage.setItem('deadhand.cloud', 'off'));
    let src = `${GAME}/?debug=1&${WORDS('launch.tok.x')}`;
    seen.pages['https://puter.com'] = () => framing(src);
    seen.pages['https://evil.test'] = () => framing(src);
    const page = await ctx.newPage();
    watch(page, errors, said);
    const open = async (host) => {
      await page.goto(`${host}/`);
      const frame = await (await page.waitForSelector('iframe')).contentFrame();
      await ready(frame);
      return frame;
    };
    let frame = await open('https://puter.com');
    ok(!frame.url().includes('launch.tok.x') && !frame.url().includes('app_instance_id') && frame.url().includes('debug=1'), 'framed by Puter: the address is cleaned at boot, the rest kept');
    ok(await frame.evaluate(async () => (await (await window.loadCloud()).launched()).state) === 'taken', 'and the launch is taken');
    ok(seen.api.length === 0, 'with nothing sent before it is asked for');
    const who = () => frame.evaluate(async () => (await window.loadCloud()).puterStore().who().then((a) => a.id, (e) => e.kind));
    ok(await who() === 'u-1' && seen.api.at(-1).token === 'launch.tok.x', 'and its token is the one used');
    await frame.evaluate(() => setTimeout(() => location.reload()));
    await page.waitForTimeout(500);
    frame = await (await page.waitForSelector('iframe')).contentFrame();
    await ready(frame);
    ok(await who() === 'u-1' && seen.api.at(-1).token === 'launch.tok.x', 'a reload of the window keeps it');
    const leaked = seen.game.filter((r) => r.referer.includes('launch.tok.x')).length;
    console.log(`note  before the game's code runs, the address with the token goes to our own site: the page request and ${leaked} Referer headers`);

    await frame.evaluate(() => sessionStorage.clear());
    seen.api.length = 0;
    src = `${GAME}/?debug=1&${WORDS('stranger.tok.x')}`;
    frame = await open('https://evil.test');
    const refused = await frame.evaluate(async () => (await (await window.loadCloud()).launched()));
    ok(refused.state === 'refused' && refused.reason === 'elsewhere' && !frame.url().includes('stranger'), 'framed by another site: refused and wiped');
    ok(await who() === 'signed-out' && seen.api.length === 0, 'and never used');
    await page.goto(src);
    await ready(page);
    ok(!page.url().includes('stranger') && await page.evaluate(async () => (await (await window.loadCloud()).launched()).state) === 'refused', 'a link with a token, opened on its own: refused and wiped');
    ok(seen.api.length === 0 && await page.evaluate(() => Object.values(localStorage).concat(Object.values(sessionStorage)).every((v) => !v.includes('stranger'))), 'and neither used nor stored');
    ok(seen.stray.length === 0, `no other request left the game ${seen.stray.join(' ')}`);
    await ctx.close();
  }

  // A tab opened from Puter's dashboard: the token is asked of the tab that opened it.
  {
    const { ctx, seen } = await context(browser, dist);
    await ctx.addInitScript(() => localStorage.setItem('deadhand.cloud', 'off'));
    seen.pages['https://puter.com'] = () => `<!doctype html><button id="open">play</button><script>
      document.getElementById('open').onclick = () => {
        const tab = window.open('', '_blank');
        addEventListener('message', (e) => {
          if (e.source !== tab || e.origin !== '${GAME}' || e.data.msg !== 'puter.requestLaunch') return;
          tab.postMessage({ msg: 'puter.launch', appInstanceID: e.data.appInstanceID, token: 'tab.tok.x', item: null }, e.origin);
        });
        tab.location.href = '${GAME}/?debug=1&puter.app_instance_id=i-9&puter.app.id=${APP}';
      };</script>`;
    const page = await ctx.newPage();
    await page.goto('https://puter.com/');
    const opening = ctx.waitForEvent('page');
    await page.click('#open');
    const tab = await opening;
    watch(tab, errors, said);
    await tab.waitForURL(`${GAME}/**`);
    await ready(tab);
    ok(await tab.evaluate(async () => (await (await window.loadCloud()).launched()).state) === 'taken', 'a tab opened by Puter is handed its token');
    ok(await tab.evaluate(async () => (await window.loadCloud()).puterStore().who().then((a) => a.id)) === 'u-1' && seen.api.at(-1).token === 'tab.tok.x', 'and uses it');
    ok(await tab.evaluate(() => window.opener === null) && !tab.url().includes('app_instance_id'), 'then lets go of the Puter tab, with the address cleaned');
    await ctx.close();
  }

  // An iPhone's screen and name, for the sign-in's shape only: this is Chromium, and proves nothing about iOS.
  {
    const { ctx } = await context(browser, dist, { ...devices['iPhone 13 landscape'], deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    watch(page, errors, said);
    await page.goto(`${GAME}/?debug=1`);
    await ready(page);
    await addButton(page);
    const opening = ctx.waitForEvent('page');
    await page.tap('#signin');
    await (await opening).locator('#yes').tap();
    ok(await result(page) === 'signed-in', 'a tap on a touch screen signs in');
    await ctx.close();
  }

  ok(errors.length === 0, `no page errors ${errors.join('; ')}`);
  ok(said.every((line) => !/\.tok/.test(line)), 'no token in the console');

  // What it costs.
  const size = (dir) => {
    const files = fs.readdirSync(path.join(dir, 'assets')).filter((f) => f.endsWith('.js'));
    return Object.fromEntries(files.map((f) => { const b = fs.readFileSync(path.join(dir, 'assets', f)); return [f, [b.length, zlib.gzipSync(b, { level: 9 }).length]]; }));
  };
  console.log('no app id:', size(bare));
  console.log('app id and the test hook:', size(dist));
  const sw = fs.readFileSync(path.join(dist, 'sw.js'), 'utf8');
  const first = JSON.parse(/const FILES = (\[.*?\]);/s.exec(sw)[1]).find((f) => /^\/assets\/index-.*\.js$/.test(f));
  ok(fs.readFileSync(path.join(dist, 'index.html'), 'utf8').includes(first), 'the offline copy still takes the right file for the game');

  await browser.close();
  for (const dir of [bare, dist]) fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
