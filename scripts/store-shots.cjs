// The store listing's pictures, made by driving the real game: the icon from public/icon.svg, and title, fight,
// map, reward, shop and boss for a desktop, a tablet and a phone.
// Usage: node scripts/store-shots.cjs <url> [workDir] [device,...]
// Every picture taken goes to workDir, fights as several frames; the ones in PICK are then copied to store/.
// A fight does not fall out quite the same twice, so look through workDir before keeping what it chose.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const [, , base = 'http://127.0.0.1:4173/', out = '.playtest/store', someDevices] = process.argv;
const STORE = path.join(__dirname, '../store');
/** Five each, in the order to upload them. A phone's shop runs off the screen, so it shows a reward. */
const PICK = {
  desktop: ['title', 'fight-2', 'boss-4', 'map', 'shop'],
  tablet: ['title', 'fight-2', 'boss-4', 'map', 'shop'],
  phone: ['title', 'fight-4', 'boss-3', 'map', 'reward'],
};
const DEVICES = {
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  phone: { viewport: { width: 956, height: 440 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
};
// A player some runs in has these behind them, and no news of one pops up over a picture.
const MET = [...fs.readFileSync(path.join(__dirname, '../src/run/contracts.ts'), 'utf8').matchAll(/^\s*c\('(\w+)'/gm)].map((m) => m[1]);
/** A rounded, see-through corner and an opaque inside: the corners are the ones icon.svg already has. */
async function icon(browser) {
  const svg = fs.readFileSync(path.join(__dirname, '../public/icon.svg'), 'utf8').replace('<svg ', '<svg width="512" height="512" ');
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.screenshot({ path: path.join(STORE, 'icon-512.png'), omitBackground: true });
  await page.close();
}

async function open(browser, device) {
  const context = await browser.newContext(DEVICES[device]);
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript((met) => {
    let s = 12345;
    // The pictures are for a store that frames the game, where there is no home screen offer: say it is installed.
    const media = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q === '(display-mode: standalone)' ? { matches: true, addEventListener() {}, removeEventListener() {} } : media(q));
    Math.random = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    // A player some runs in, with the first-time hints put away.
    localStorage.setItem('deadhand.meta', JSON.stringify({ version: 3, runs: 7, wins: 1, tutorialDone: true, bestAct: 3, contracts: met }));
    localStorage.setItem('deadhand.hints', JSON.stringify({ on: false }));
    // Frames are stepped by hand, so a slow machine draws the same fight as a fast one.
    let now = 1000;
    let id = 0;
    const queue = new Map();
    performance.now = () => now;
    window.requestAnimationFrame = (cb) => { queue.set(++id, cb); return id; };
    window.cancelAnimationFrame = (n) => { queue.delete(n); };
    window.step = (n) => { for (let i = 0; i < n; i++) { now += 1000 / 60; const due = [...queue.values()]; queue.clear(); for (const cb of due) cb(now); } };
    // Software GL is slow: frames between pictures are played out but not painted.
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
        const draw = gl && gl.prototype[name];
        if (draw) gl.prototype[name] = function (...a) { if (!window.nodraw) draw.apply(this, a); };
      }
    }
  }, MET);
  await page.goto(`${base}?debug=1`);
  // By timer: the page's own frames stand still until stepped.
  await page.waitForFunction(() => window.deadhand, null, { polling: 200 });
  const run = async (frames) => { for (let left = frames; left > 0; left -= 4) await page.evaluate((n) => window.step(n), Math.min(4, left)); };
  const draw = (on) => page.evaluate((v) => { window.nodraw = !v; }, on);
  await run(20);
  await draw(false);
  const shot = async (name, settle = 1500) => {
    await draw(true);
    await run(1);
    // Menus come in on the browser's own clock.
    await page.waitForTimeout(settle);
    await page.screenshot({ path: path.join(out, `${device}-${name}.jpg`), type: 'jpeg', quality: 90 });
    await draw(false);
    console.log(`${device}-${name}`);
  };
  return { page, context, device, run, shot, errors, touch: !!DEVICES[device].hasTouch, size: DEVICES[device].viewport };
}

/** Starts a run and walks into a room of the wanted kind. */
const enter = (s, { seed, kind, act = 1, character = 'gunslinger', vices = [], gold }) => s.page.evaluate((o) => {
  const d = window.deadhand;
  d.startRun({ character: o.character, stake: 0, seed: o.seed });
  const r = d.run.value;
  r.act = o.act;
  r.vices = o.vices.map((id) => ({ id, n: 0 }));
  if (o.gold !== undefined) r.gold = o.gold;
  const first = r.map.nodes.filter((n) => n.row === 0);
  first.forEach((n) => { n.kind = o.kind; });
  d.chooseNode(first[0].id);
}, { seed, kind, act, character, vices, gold });

/** A thumb or the keys, walking a wide square. */
async function walker(s) {
  const at = { x: 150, y: Math.round(s.size.height * 0.55) };
  const ways = [[1, 0, 'KeyD'], [0, 1, 'KeyS'], [-1, 0, 'KeyA'], [0, -1, 'KeyW']];
  const cdp = s.touch ? await s.context.newCDPSession(s.page) : null;
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ id: 1, x, y }] });
  let way = -1;
  return {
    async go(i) {
      if (i === way) return;
      const [dx, dy, key] = ways[i];
      if (s.touch) {
        if (way < 0) await send('touchStart', at.x, at.y);
        await send('touchMove', at.x + dx * 55, at.y + dy * 55);
      } else {
        if (way >= 0) await s.page.keyboard.up(ways[way][2]);
        await s.page.keyboard.down(key);
      }
      way = i;
    },
  };
}

/**
 * Walks until the room is busy, deals `hand` out of the run's own deck, throws it into the thick of it and keeps
 * a few frames of it landing.
 */
async function fight(s, name, { hand, crowd, at = [10, 20, 32, 46], boss = false, wait = 0 }) {
  const legs = await walker(s);
  const read = () => s.page.evaluate((isBoss) => {
    const w = window.deadhand.world;
    if (!w) return null;
    w.player.hp = w.player.stats.maxHp ?? w.run.maxHp;
    const up = w.enemies.filter((e) => !e.dead && e.spawnT <= 0);
    const near = up.filter((e) => Math.hypot(e.x - w.player.x, e.y - w.player.y) < 420);
    const aim = isBoss ? up.find((e) => e.boss) : null;
    const to = aim ?? near[0] ?? up[0];
    return { crowd: up.length, near: near.length, boss: up.some((e) => e.boss), dx: to ? to.x - w.player.x : 1, dy: to ? to.y - w.player.y : 0, hurt: w.player.invuln > 0 };
  }, boss);
  // In a boss room the walk keeps the boss up the screen from the player, so that both are in the picture.
  const way = (tick, last) => {
    if (!boss || !last?.boss) return Math.floor(tick / 10) % 4;
    if (last.dy > -150) return 1;
    if (last.dy < -240) return 3;
    if (Math.abs(last.dx) > 160) return last.dx > 0 ? 0 : 2;
    return Math.floor(tick / 10) % 2 ? 0 : 2;
  };
  let st;
  for (let tick = 0; tick < 500; tick++) {
    await legs.go(way(tick, st));
    await s.run(4);
    st = await read();
    if (!st) throw new Error(`${name}: the fight ended first`);
    if (tick > wait && st.near >= crowd && (!boss || st.boss) && !st.hurt) break;
  }
  await s.page.evaluate((want) => {
    const h = window.deadhand.world.hand;
    const piles = [h.cards, h.draw, h.discard];
    want.forEach(([rank, suit], i) => {
      for (const pile of piles) {
        const j = pile.findIndex((c, k) => c.rank === rank && c.suit === suit && !(pile === h.cards && k < i));
        if (j < 0) continue;
        const swap = h.cards[i];
        h.cards[i] = pile[j];
        pile[j] = swap;
        return;
      }
      throw new Error(`no ${rank}${suit} in the deck`);
    });
    h.dealt = h.cards.map((c) => c.id);
  }, hand);
  await s.run(40);
  st = await read();
  const len = Math.hypot(st.dx, st.dy) || 1;
  if (!s.touch) await s.page.mouse.move(s.size.width / 2 + (st.dx / len) * 220, s.size.height / 2 + (st.dy / len) * 220);
  const press = async (what, key) => { if (s.touch) await s.page.locator(what).first().tap({ force: true }); else await s.page.keyboard.press(key); };
  await press('.hud .act.best', 'KeyE');
  await s.run(3);
  await s.page.waitForTimeout(300);
  await s.shot(`${name}-0`, 400);
  await press('.hud .act.play', 'KeyF');
  let done = 0;
  for (const [n, frame] of at.entries()) {
    for (; done < frame; done += 2) {
      await legs.go(way(done / 4, st));
      await s.run(2);
      st = await read() ?? st;
    }
    await s.shot(`${name}-${n + 1}`, 250);
  }
}

/** Plays rooms of these kinds to the end with a gun that cannot miss, leaving the last reward on the table. */
const clearRooms = (s, kinds) => s.page.evaluate((wanted) => {
  const d = window.deadhand;
  const fightOut = () => {
    for (let i = 0; i < 4000 && d.screen.value.id === 'combat'; i++) {
      const w = d.world;
      if (w.status === 'fighting') {
        w.burst = 1;
        w.player.invuln = 1;
        w.obstacles = [];
        if (w.rule?.id === 'obj:hold') Object.assign(w.player, { x: w.director.sx, y: w.director.sy });
        Object.assign(w.player.stats, { gunInterval: 0.05, gunDamage: 1e7 });
        w.enemies.forEach((e, k) => { e.spawnT = 0; e.shielded = false; e.x = w.player.x + 80 + (k % 5); e.y = w.player.y; });
      }
      d.frame(0.05);
    }
  };
  wanted.forEach((kind, n) => {
    if (n) d.leave();
    if (d.screen.value.id !== 'map') throw new Error(`not on the map but on ${d.screen.value.id}`);
    const r = d.run.value;
    const here = r.map.nodes.find((x) => x.id === r.nodeId);
    const id = here ? here.next[0] : r.map.nodes.find((x) => x.row === 0).id;
    r.map.nodes.find((x) => x.id === id).kind = kind;
    d.chooseNode(id);
    fightOut();
    if (d.screen.value.id !== 'reward') throw new Error(`room ${n + 1} ended on ${d.screen.value.id}`);
  });
}, kinds);

/** A new run, on its map. */
const sit = (s, seed, { act = 1, vices = [], gold } = {}) => s.page.evaluate((o) => {
  const d = window.deadhand;
  d.startRun({ character: 'gunslinger', stake: 0, seed: o.seed });
  const r = d.run.value;
  r.vices = o.vices.map((id) => ({ id, n: 0 }));
  if (o.gold !== undefined) r.gold = o.gold;
}, { seed, act, vices, gold });

const SCENES = {
  async title(s) { await s.run(60); await s.shot('title', 2500); },
  async fight(s) {
    await enter(s, { seed: 'STORE-FIGHT', kind: 'fight', act: 2, vices: ['knuckles', 'powder_trail', 'hired_gun'], gold: 64 });
    await fight(s, 'fight', { hand: [[9, 'H'], [10, 'H'], [11, 'H'], [12, 'H'], [13, 'H']], crowd: 7 });
  },
  async boss(s) {
    await enter(s, { seed: 'STORE-BOSS', kind: 'boss', act: 3, vices: ['knuckles', 'powder_trail', 'hired_gun', 'stopped_watch'], gold: 118 });
    await fight(s, 'boss', { hand: [[14, 'S'], [14, 'H'], [14, 'D'], [14, 'C'], [13, 'S']], crowd: 1, boss: true, wait: 80, at: [18, 30, 48, 70] });
  },
  async map(s) {
    await sit(s, 'STORE-MAP', { vices: ['knuckles', 'hired_gun'] });
    await clearRooms(s, ['fight', 'fight', 'fight']);
    await s.page.evaluate(() => window.deadhand.leave());
    await s.run(30);
    // The way forward takes the keyboard and says what it is, over the map; let go of it.
    await s.page.waitForTimeout(600);
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.shot('map', 3000);
  },
  async reward(s) {
    await sit(s, 'STORE-REWARD');
    await clearRooms(s, ['fight', 'elite']);
    await s.run(30);
    await s.page.waitForTimeout(600);
    await s.page.evaluate(() => document.activeElement?.blur());
    await s.shot('reward', 3000);
  },
  async shop(s) {
    await enter(s, { seed: 'STORE-SHOP', kind: 'shop', act: 2, vices: ['knuckles'], gold: 190 });
    await s.run(30);
    await s.shot('shop', 2500);
  },
};

(async () => {
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(path.join(STORE, 'screenshots'), { recursive: true });
  const browser = await chromium.launch();
  await icon(browser);
  for (const device of someDevices ? someDevices.split(',') : Object.keys(DEVICES)) {
    for (const [scene, play] of Object.entries(SCENES)) {
      const s = await open(browser, device);
      await play(s);
      if (s.errors.length) throw new Error(`${device} ${scene}: ${s.errors.join('; ')}`);
      await s.context.close();
    }
    PICK[device].forEach((shot, i) => fs.copyFileSync(path.join(out, `${device}-${shot}.jpg`),
      path.join(STORE, 'screenshots', `${device}-${i + 1}-${shot.split('-')[0]}.jpg`)));
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
