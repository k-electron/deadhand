// Two profiles against a real build from before them, in one browser: old build, new build, both profiles, old build
// again with its Reset progress, new build. Needs that older build:
//   git archive 4bfb35d | tar -x -C DIR/src && ln -s "$PWD/node_modules" DIR/src/
//   (cd DIR/src && VITE_PUTER_APP= node_modules/.bin/vite build --outDir DIR/old)
//   node scripts/profiles-check.cjs DIR/old
// Without one it says so and does nothing. Nothing is sent anywhere: names do not resolve.
const { chromium } = require('playwright');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = path.join(__dirname, '..');
const GAME = 'https://game.test';
const APP = 'app-00000000-0000-4000-8000-000000000001';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const OLD = process.argv[2] || process.env.OLD_BUILD;
const SHARED = /^deadhand\.(settings|controls|access|probe|cloud)$/;

let checks = 0;
const ok = (yes, what) => { if (!yes) throw new Error(`FAILED: ${what}`); checks++; if (process.env.VERBOSE) console.log(`  ok  ${what}`); };
const same = (a, b, what) => {
  const differ = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
  ok(!differ.length, `${what} (differs: ${differ.join(' ')})`);
};
const first = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('deadhand.') && !SHARED.test(k)));
const second = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('deadhand2.') && k !== 'deadhand2.active'));

async function make(app) {
  const { build } = await import('vite');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deadhand-profiles-'));
  process.env.VITE_PUTER_APP = app;
  await build({ root, logLevel: 'error', build: { outDir: out, emptyOutDir: true } });
  return out;
}

const errors = [], stray = [];
/** Which build the next load gets. */
let serving;

async function browserWith(browser) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 720 } });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== GAME) { stray.push(url.href); return route.abort(); }
    const file = path.join(serving, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: 'none' });
    return route.fulfill({ contentType: TYPES[path.extname(file)] ?? 'text/plain', body: fs.readFileSync(file) });
  });
  await ctx.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[n]) gl.prototype[n] = () => {};
    }
  });
  return ctx;
}

const ready = (page) => page.waitForFunction(() => window.deadhand, null, { timeout: 30000 });
async function tab(ctx, build) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|focus-without-user-activation/.test(m.text())) errors.push(m.text()); });
  await load(page, build);
  return page;
}
async function load(page, build) {
  serving = build;
  await page.goto(`${GAME}/?debug=1`);
  await ready(page);
}
const reload = async (page, build) => { serving = build; await page.reload(); await ready(page); };
const all = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
const state = (page) => page.evaluate(() => {
  const g = window.deadhand;
  return { open: window.deadhandProfiles?.open(), screen: g.screen.value.id, runs: g.meta.value.runs, saved: g.hasSavedRun.value, master: g.settings.value.master };
});
const summary = (page, id) => page.evaluate((n) => window.deadhandProfiles.summary(n), id);
const switchTo = async (page, id) => {
  await Promise.all([page.waitForEvent('load'), page.evaluate((n) => { window.deadhandProfiles.switchTo(n); }, id)]);
  await ready(page);
};
/** Starts a run and goes into its first room. */
const fight = async (page, seed) => {
  await page.evaluate((s) => {
    const g = window.deadhand;
    g.startRun({ character: 'gunslinger', stake: 0, seed: s });
    g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id);
  }, seed);
  await page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
};
const carryOn = async (page) => {
  await page.evaluate(() => window.deadhand.continueRun());
  await page.waitForFunction(() => window.deadhand.world?.status === 'fighting');
};
const home = (page) => page.evaluate(() => window.deadhand.goto('title'));
const locks = (page) => page.evaluate(async () => (await navigator.locks.query()).held.map((l) => l.name.replace(/\.[^.]*$/, '.')).sort());
const elsewhere = (page) => page.evaluate(() => window.deadhand.playingElsewhere());

const LAYER = '.deadhand > .layer:not([inert])';
const press = (page, name) => page.locator(LAYER).last().getByRole('button', { name, exact: true }).first().click();
/** Reset progress by its own screens. Returns what the warning said. */
async function erase(page, build) {
  serving = build;
  await press(page, 'Settings');
  // The old build says progress; the new one names the profile where there are two.
  await press(page, /^Reset (progress|Profile [12])$/);
  const words = await page.locator('.modal.reset').innerText();
  await page.locator('.reset-acts .btn.primary:not(.off)').waitFor();
  await Promise.all([page.waitForEvent('load'), press(page, /^Erase (my progress|Profile [12])$/)]);
  await ready(page);
  await page.locator('.modal.reset-done').waitFor();
  await press(page, 'OK');
  return words;
}

const career = {
  version: 3, characters: ['gunslinger', 'counter'], contracts: ['first_blood'], seenVices: [], runs: 57, wins: 9, markers: 4321,
  perks: { old_flame: 1 }, rooms: ['gunsmith'], tutorialDone: true, codex: { met: [], read: [] },
};

async function journey(browser, old, now) {
  const ctx = await browserWith(browser);
  const a = await tab(ctx, old);
  await a.evaluate((meta) => {
    localStorage.setItem('deadhand.meta', JSON.stringify(meta));
    localStorage.setItem('deadhand.hints', JSON.stringify({ on: false, round: 2, from: -1 }));
  }, career);
  await reload(a, old);
  await a.evaluate(() => window.deadhand.setSettings({ master: 0.25 }));
  await fight(a, 'made-by-the-old-build');
  await home(a);
  await reload(a, old);

  // ---------- The new build ----------
  const was = await all(a);
  await reload(a, now);
  same(await all(a), was, 'the first load of the new build changes nothing stored');
  let s = await state(a);
  ok(s.open === 1 && s.runs === 57 && s.saved && s.master === 0.25, `the save is Profile 1 (${JSON.stringify(s)})`);
  const one = await summary(a, 1);
  ok(one.state === 'ok' && one.runs === 57 && one.run.character === 'gunslinger' && one.run.act === 1, `its summary (${JSON.stringify(one)})`);
  ok((await summary(a, 2)).state === 'empty', 'Profile 2 is empty');
  same(await all(a), was, 'and the summaries change nothing');
  ok(await a.evaluate(() => { const g = window.deadhand; g.goto('setup'); const r = window.deadhandProfiles.switchTo(2); g.goto('title'); return r; }) === 'not-title', 'no switching away from the title');

  await ctx.setOffline(true);
  ok(await a.evaluate(() => window.deadhandProfiles.switchTo(2)) === 'offline', 'nor offline with no offline copy');
  await ctx.setOffline(false);

  await switchTo(a, 2);
  s = await state(a);
  ok(s.open === 2 && s.runs === 0 && !s.saved && s.master === 0.25, `Profile 2 opens as new, with the same settings (${JSON.stringify(s)})`);
  ok(await a.locator('.screen-title .btn.learn').count() === 1, 'and the lesson is offered');
  ok(JSON.parse((await all(a))['deadhand2.hints']).on === false, 'hints stay off');
  same(first(await all(a)), first(was), 'opening it leaves Profile 1 as it was');

  await fight(a, 'second');
  ok((await locks(a)).join() === 'deadhand2.playing.', `a run in Profile 2 holds its own lock (${await locks(a)})`);
  await home(a);
  await reload(a, now);
  ok((await state(a)).open === 2 && (await state(a)).saved, 'a reload stays on Profile 2');
  same(first(await all(a)), first(was), 'playing it leaves Profile 1 as it was');
  ok((await summary(a, 2)).run.rooms === 0 && (await summary(a, 2)).lastPlayed > 0, 'its summary');

  // A new tab follows the last switch, and then each keeps its own.
  const b = await tab(ctx, now);
  ok((await state(b)).open === 2, 'a new tab opens the profile last switched to');
  await switchTo(b, 1);
  await reload(a, now);
  ok((await state(a)).open === 2 && (await state(b)).open === 1, 'each tab keeps its own');
  await b.evaluate(() => window.deadhand.setSettings({ master: 0.5 }));
  await a.waitForFunction(() => window.deadhand.settings.value.master === 0.5);
  ok((await state(a)).runs === 0, 'the other tab takes the shared setting and none of the progress');

  const untouched = second(await all(b));
  await carryOn(b);
  ok((await locks(b)).join() === 'deadhand.playing.', 'a run in Profile 1 holds the lock it always did');
  ok(!await elsewhere(a), 'which Profile 2 does not see as its own');
  await home(b);
  same(second(await all(b)), untouched, 'playing Profile 1 leaves Profile 2 as it was');
  await b.close();

  // ---------- The old build again ----------
  await load(a, old);
  s = await state(a);
  ok(s.runs === 57 && s.saved && s.master === 0.5, `the old build sees Profile 1 (${JSON.stringify(s)})`);
  same(second(await all(a)), untouched, 'and leaves Profile 2 alone');

  // An old tab and new ones at once: each knows when the other is in a run of Profile 1.
  const c = await tab(ctx, now);
  await c.evaluate(() => window.deadhandProfiles.open() === 1 || window.deadhandProfiles.switchTo(1));
  await ready(c);
  await carryOn(c);
  await reload(a, old);
  ok(await elsewhere(a), 'the old build sees a run of Profile 1 in a new tab');
  await home(c);
  await carryOn(a);
  await reload(c, now);
  ok(await elsewhere(c), 'and the new build sees one in an old tab');
  await home(a);
  await reload(c, now);
  await switchTo(c, 2);
  await carryOn(c);
  await reload(a, old);
  ok(!await elsewhere(a), 'a run in Profile 2 does not hold up the old build');
  const kept = second(await all(a));
  await erase(a, old);
  ok((await state(a)).runs === 0 && !(await state(a)).saved, 'its Reset progress starts Profile 1 again, with Profile 2 in a run');
  same(second(await all(a)), kept, 'and Profile 2 is not touched');
  await c.close();

  // ---------- The new build again ----------
  await reload(a, now);
  s = await state(a);
  // The tab was never switched, so it is still on the profile it had.
  if (s.open === 2) await switchTo(a, 1);
  s = await state(a);
  ok(s.open === 1 && s.runs === 0 && !s.saved, `Profile 1 is new (${JSON.stringify(s)})`);
  same(second(await all(a)), kept, 'Profile 2 is as it was');
  await switchTo(a, 2);
  ok((await state(a)).saved, 'with its run waiting');
  await carryOn(a);
  await home(a);

  // Reset of the open one by its own screens, and of the other by the function the picker is to use.
  await switchTo(a, 1);
  await fight(a, 'first-again');
  await home(a);
  await reload(a, now);
  await switchTo(a, 2);
  let before = first(await all(a));
  const words = await erase(a, now);
  ok(!words.includes('57 runs'), 'the warning shows the open profile\'s numbers');
  s = await state(a);
  ok(s.open === 2 && s.runs === 0 && !s.saved, `Reset progress is of the open profile (${JSON.stringify(s)})`);
  same(first(await all(a)), before, 'and Profile 1 is not touched');
  await fight(a, 'second-again');
  await home(a);
  before = second(await all(a));
  await a.evaluate(() => window.deadhandProfiles.erase(1));
  ok((await summary(a, 1)).state === 'empty', 'the other is reset from here');
  same(second(await all(a)), before, 'and the open one is not touched');

  // Nonsense in the pointer and the note is Profile 1.
  await a.evaluate(() => { sessionStorage.setItem('deadhand2.active', 'x'); localStorage.setItem('deadhand2.active', '2'); });
  await reload(a, now);
  ok((await state(a)).open === 1, 'a nonsense note is Profile 1');
  await ctx.close();
}

/** In a build with cloud save, Profile 2 offers it like Profile 1, and stores nothing of it until it is asked for. */
async function untilAsked(browser, now) {
  const ctx = await browserWith(browser);
  const a = await tab(ctx, now);
  await a.evaluate(() => {
    localStorage.setItem('deadhand2.active', '2');
    sessionStorage.removeItem('deadhand2.active');
  });
  await reload(a, now);
  ok((await state(a)).open === 2, 'Profile 2 is open');
  await press(a, 'Settings');
  ok(await a.locator('.modal.settings').getByRole('button', { name: 'Cloud save' }).count() === 1, 'and Cloud save is in Settings');
  ok(!Object.keys(await all(a)).some((k) => /^deadhand2?\.sync/.test(k)), 'nothing of syncing is stored');
  await ctx.close();
}

(async () => {
  if (!OLD || !fs.existsSync(path.join(OLD, 'index.html'))) {
    console.log('skipped: give the folder of a build from before profiles (see the top of this file).');
    return;
  }
  const now = await make(''), cloud = await make(APP);
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
  let failed = false;
  try {
    await journey(browser, path.resolve(OLD), now);
    await untilAsked(browser, cloud);
    ok(!errors.length, `no errors (${errors.join('; ')})`);
    ok(!stray.length, `nothing asked of anyone else (${stray.join(' ')})`);
    console.log(`all passed (${checks} checks)`);
  } catch (err) {
    failed = true;
    console.log(err.message.split('\n').slice(0, 8).join('\n'));
    if (errors.length) console.log(errors.join('\n'));
  }
  await browser.close();
  for (const dir of [now, cloud]) fs.rmSync(dir, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
