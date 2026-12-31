// One seeded keyboard-and-mouse route at 1280x720 through two builds, side by side: the world, the buttons and the
// pixels at each stop, for a returning player, a newcomer with hints off and a newcomer with hints on.
// Usage: node scripts/hints-desktop.cjs <beforeUrl> <afterUrl> <outDir> [who]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { deviceOnly, noPuter } = require('./device-only.cjs');

const [, , before, after, out, only] = process.argv;
fs.mkdirSync(out, { recursive: true });
const TOLD = ['blood', 'vices', 'trick', 'markers', 'aces', 'sidegrade', 'contracts', 'stake'];
const WHO = {
  // Cards left as dealt: a build that sorts them must then play like one that cannot.
  unsorted: { 'deadhand.settings': JSON.stringify({ autoSort: 'off' }), 'deadhand.meta': JSON.stringify({ version: 3, runs: 5, tutorialDone: true }), 'deadhand.learned': JSON.stringify(TOLD) },
  returning: { 'deadhand.meta': JSON.stringify({ version: 3, runs: 5, tutorialDone: true }), 'deadhand.learned': JSON.stringify(TOLD) },
  'new-off': { 'deadhand.hints': JSON.stringify({ on: false }) },
  'new-on': {},
};

async function route(browser, base, saved, name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  await noPuter(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date('2026-06-01T12:00:00Z') });
  await page.addInitScript((keys) => {
    let s = 12345;
    Math.random = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    for (const [k, v] of Object.entries(keys)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }, saved);
  // Frames are stepped by hand: with a free-running clock the two builds boot at different moments and drift by a frame.
  await page.addInitScript(() => {
    let now = 1000;
    let id = 0;
    const queue = new Map();
    performance.now = () => now;
    window.requestAnimationFrame = (cb) => { queue.set(++id, cb); return id; };
    window.cancelAnimationFrame = (n) => { queue.delete(n); };
    window.step = (n) => {
      for (let i = 0; i < n; i++) {
        now += 1000 / 60;
        const due = [...queue.values()];
        queue.clear();
        for (const cb of due) cb(now);
      }
    };
  });
  const url = new URL(base);
  url.searchParams.set('debug', '1');
  // Software WebGL is far slower than the game: frames are only drawn just before they are looked at.
  await page.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
        const draw = gl && gl.prototype[name];
        if (draw) gl.prototype[name] = function (...a) { if (!window.nodraw) draw.apply(this, a); };
      }
    }
    window.nodraw = true;
  });
  await page.clock.pauseAt(new Date('2026-06-01T12:00:05Z'));
  await page.goto(url.href);
  const run = async (ms) => {
    for (let left = Math.round(ms / (1000 / 60)); left > 0; left -= 6) {
      await page.evaluate((n) => window.step(n), Math.min(6, left));
      await page.clock.runFor(100);
    }
  };
  for (let i = 0; i < 100 && !(await page.evaluate(() => !!window.deadhand)); i++) {
    await page.clock.runFor(100);
    await new Promise((done) => setTimeout(done, 100));
  }
  const stops = [];
  const stop = async (label) => {
    const state = await page.evaluate(() => {
      const d = window.deadhand;
      const w = d.world;
      const r = d.run.value;
      const round = (n) => Math.round(n * 1000) / 1000;
      const rects = [...document.querySelectorAll('.deadhand button, .deadhand .hud-top > *, .deadhand .hud-bottom, .deadhand .preview, .deadhand .screen .wrap')]
        .map((el) => { const b = el.getBoundingClientRect(); return `${el.className} ${round(b.left)},${round(b.top)},${round(b.width)},${round(b.height)}`; });
      return {
        screen: d.screen.value.id,
        world: w && JSON.stringify([round(w.time), round(w.player.x), round(w.player.y), w.player.hp, w.hand.cards.map((c) => c.id), w.hand.selected, w.hand.discardsLeft, w.enemies.map((e) => [round(e.x), round(e.y), round(e.hp)]), w.bullets.length, w.goldEarned]),
        run: r && JSON.stringify([r.gold, r.hp, r.deck.length, r.rng, r.stats.handsPlayed]),
        rects,
        focus: document.activeElement?.className ?? '',
        hints: [...document.querySelectorAll('.hint, .coach:not([hidden]), .intro:not(.away)')].map((e) => e.textContent),
      };
    });
    await page.evaluate(() => { window.nodraw = false; });
    await run(48);
    const png = await page.screenshot({ path: path.join(out, `${name}-${label}.png`) });
    stops.push({ label, ...state, png: png.toString('base64') });
    await page.evaluate(() => { window.nodraw = true; });
  };
  /** A new screen is drawn, and takes presses, in its own time: wait until a press there would land on it. */
  const ready = async (selector) => {
    for (let i = 0; i < 100; i++) {
      const lands = await page.evaluate((s) => {
        const layers = document.querySelectorAll('.deadhand > .layer');
        const el = layers[layers.length - 1]?.querySelector(s);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }, selector);
      if (lands) return;
      await run(100);
      await new Promise((done) => setTimeout(done, 20));
    }
    throw new Error(`a press never lands on ${selector}`);
  };
  const click = async (selector) => {
    await ready(selector);
    const at = await page.evaluate((s) => {
      const layers = document.querySelectorAll('.deadhand > .layer');
      const el = layers[layers.length - 1].querySelector(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, selector);
    if (!at) throw new Error(`nothing matches ${selector}`);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.up();
    await run(900);
  };
  const hold = async (k, ms) => { await page.keyboard.down(k); await run(ms); await page.keyboard.up(k); };

  await run(500);
  await stop('1-title');
  if (!await deviceOnly(page, click)) await click('.menu .btn.big');
  await page.locator('input[type=text]').fill('DESK-1');
  await click('.btn.primary.big, .btn.primary');
  await page.mouse.move(2, 2);
  await run(1200);
  await stop('2-map');
  await click('.node.open');
  await page.mouse.move(700, 250);
  await run(2500);
  await stop('3-fight-still');
  // A click on the newcomer's line must reach the table like any other.
  await page.mouse.move(640, 540);
  await page.mouse.down();
  await run(60);
  await page.mouse.up();
  await run(300);
  await stop('3b-click-on-line');
  await hold('d', 900);
  await hold('s', 500);
  await run(1500);
  await stop('4-fight-moved');
  await page.keyboard.press('1');
  await run(200);
  await page.keyboard.press('h');
  await page.keyboard.press('e');
  await run(1500);
  await stop('5-fight-best');
  await page.mouse.move(700, 250);
  await page.mouse.down();
  await page.mouse.up();
  await run(400);
  await hold('a', 700);
  await page.keyboard.press(' ');
  await hold('w', 700);
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('q');
  await run(2500);
  await stop('6-fight-played');
  await page.keyboard.press('e');
  await run(300);
  await page.mouse.move(640, 500);
  await page.mouse.down();
  await page.mouse.up();
  await run(1500);
  await stop('7-fight-click-low');
  await page.keyboard.press('Escape');
  await run(600);
  await stop('8-paused');
  await context.close();
  return { stops, errors };
}

/** Pixels that differ by more than a shade, and the box round them. */
async function differ(page, a, b) {
  return page.evaluate(async ([x, y]) => {
    const load = async (s) => createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
    const [i, j] = [await load(x), await load(y)];
    const read = (img) => { const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };
    const [p, q] = [read(i), read(j)];
    let n = 0; let l = 1e9; let t = 1e9; let r = 0; let bt = 0;
    for (let k = 0; k < p.length; k += 4) {
      if (Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]) <= 24) continue;
      n++;
      const px = (k / 4) % i.width; const py = Math.floor(k / 4 / i.width);
      l = Math.min(l, px); t = Math.min(t, py); r = Math.max(r, px); bt = Math.max(bt, py);
    }
    return n ? { n, box: [l, t, r, bt] } : { n: 0 };
  }, [a, b]);
}

(async () => {
  const browser = await chromium.launch();
  const blank = await (await browser.newContext()).newPage();
  const report = {};
  for (const [name, saved] of Object.entries(WHO)) {
    if (only && only !== name) continue;
    const a = await route(browser, before, saved, `${name}-before`);
    const b = await route(browser, after, saved, `${name}-after`);
    report[name] = { errors: [...a.errors, ...b.errors], stops: [] };
    console.log(`== ${name}`);
    for (let i = 0; i < a.stops.length; i++) {
      const x = a.stops[i];
      const y = b.stops[i];
      const rectDiff = [...x.rects.filter((r) => !y.rects.includes(r)).map((r) => `- ${r}`), ...y.rects.filter((r) => !x.rects.includes(r)).map((r) => `+ ${r}`)];
      const pixels = await differ(blank, x.png, y.png);
      const row = {
        label: x.label, sameScreen: x.screen === y.screen, sameWorld: x.world === y.world, sameRun: x.run === y.run,
        sameFocus: x.focus === y.focus, rectDiff, pixels, hintsBefore: x.hints, hintsAfter: y.hints,
      };
      if (!row.sameWorld) { row.worldBefore = x.world; row.worldAfter = y.world; }
      report[name].stops.push(row);
      console.log(`${x.label}: screen ${row.sameScreen} world ${row.sameWorld} run ${row.sameRun} focus ${row.sameFocus} rects ${rectDiff.length ? rectDiff.length + ' differ' : 'same'} pixels ${pixels.n}${pixels.box ? ` in ${pixels.box}` : ''} | before [${x.hints.join(' / ')}] after [${y.hints.join(' / ')}]`);
      if (!row.sameWorld) console.log('    before', x.world, '\n    after ', y.world);
      if (rectDiff.length) console.log('   ', rectDiff.slice(0, 6).join(' ; '));
    }
    console.log('errors', report[name].errors.length, report[name].errors.slice(0, 3).join(' | '));
  }
  fs.writeFileSync(path.join(out, `report${only ? `-${only}` : ''}.json`), JSON.stringify(report, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
