// Scripted newcomers, each missing something different, playing a build through real keys, clicks and touches.
// Every hint that appears is logged: when, why it left, how long it was up, and whether it hid anything.
// Time is Playwright's clock, so a run does not depend on how fast the machine draws.
// With TOUR=1 it also pictures, in order, what a first-time player meets: each screen, the first cards picked,
// the fight under way and the pause sheet. Those pictures are what a blind reviewer is given.
// Usage: node scripts/hints-play.cjs <url> <outDir> <persona> [WxH] [gameSeconds] [wallSeconds]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { DEVICE_ONLY, noPuter } = require('./device-only.cjs');

const [, , base, out, persona = 'competent', size = '844x390', gameSeconds = '240', wallSeconds = '600'] = process.argv;
const [W, H] = size.split('x').map(Number);
const touch = !(W >= 1000 && H >= 600);
const P = {
  competent: { move: true, pick: 'best', discard: true, dash: true, shop: 'buy', read: 900 },
  newcomer: { move: true, pick: 'best', discard: true, dash: true, shop: 'buy', read: 4000 },
  nodiscard: { move: true, pick: 'best', discard: false, dash: true, shop: 'buy', read: 2500 },
  singles: { move: true, pick: 'one', discard: false, dash: true, shop: 'buy', read: 3000 },
  nodash: { move: true, pick: 'best', discard: true, dash: false, shop: 'buy', read: 2500 },
  still: { move: false, pick: 'slow', discard: false, dash: false, shop: 'buy', read: 6000 },
  noshop: { move: true, pick: 'best', discard: true, dash: true, shop: 'ignore', read: 3500 },
  tapper: { move: true, pick: 'mash', discard: false, dash: false, shop: 'ignore', read: 200 },
}[persona];
if (!P) throw new Error(`no persona ${persona}`);
const dir = path.join(out, `${persona}-${size}`);
fs.mkdirSync(dir, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  await noPuter(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install({ time: new Date('2026-06-01T12:00:00Z') });
  await page.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
        const draw = gl && gl.prototype[name];
        if (draw) gl.prototype[name] = function (...a) { if (!window.nodraw) draw.apply(this, a); };
      }
    }
  });
  const cdp = await context.newCDPSession(page);
  const url = new URL(base);
  url.searchParams.set('debug', '1');
  await page.goto(url.href);
  await page.clock.runFor(500);
  await page.waitForFunction(() => window.deadhand, null, { polling: 50 });

  let gameMs = 0;
  let doing = 'start';
  const run = async (ms) => { doing = 'clock'; await page.clock.runFor(ms); gameMs += ms; };
  if (process.env.WATCH) setInterval(() => console.log('watch', doing, Math.round(gameMs / 1000)), 3000).unref();
  const ev = (f, a) => page.evaluate(f, a);

  // ---------- Hands on the device ----------
  let stick = null;
  const points = (extra) => [...(stick ? [{ x: stick.x, y: stick.y, id: 1 }] : []), ...(extra ? [{ ...extra, id: 2 }] : [])];
  const press = async (at) => {
    if (!at) return false;
    doing = `press ${Math.round(at.x)},${Math.round(at.y)}`;
    if (!touch) { await page.mouse.click(at.x, at.y); return true; }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(at) });
    await run(32);
    // Over CDP, touchEnd lifts the points it lists: only the finger that pressed, so the thumb stays down.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...at, id: 2 }] });
    return true;
  };
  const where = (selector, nth = 0) => ev(([s, n]) => {
    const layers = document.querySelectorAll('.deadhand > .layer');
    const el = layers[layers.length - 1]?.querySelectorAll(s)[n];
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    return r.width ? { x: r.left + Math.min(r.width / 2, 20), y: r.top + r.height / 2 } : null;
  }, [selector, nth]);
  const tap = async (selector, nth) => press(await where(selector, nth));

  const held = new Set();
  const steer = async (x, y) => {
    doing = 'steer';
    if (!touch) {
      const want = new Set([x < -0.3 && 'a', x > 0.3 && 'd', y < -0.3 && 'w', y > 0.3 && 's'].filter(Boolean));
      for (const k of held) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
      for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
      return;
    }
    if (!x && !y) {
      if (stick) { stick = null; await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
      return;
    }
    const ax = 80;
    const ay = H - (H > W ? 300 : 130);
    if (!stick) { stick = { x: ax, y: ay }; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points() }); }
    const len = Math.hypot(x, y) || 1;
    stick = { x: ax + (x / len) * 56, y: ay + (y / len) * 56 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points() });
  };
  const key = async (k) => { await page.keyboard.press(k); };

  // ---------- What is on screen ----------
  const look = () => ev(() => {
    const d = window.deadhand;
    const w = d.world;
    const s = d.screen.value;
    const r = d.run.value;
    const state = { screen: s.id, paused: d.paused.value, room: r ? `${r.act}:${r.stats.roomsCleared}` : '', gold: r?.gold, hp: r?.hp, outcome: !!s.outcome, pick: !!d.pick.value, guarding: !!document.querySelector('.deadhand.guarding') };
    if (w && s.id === 'combat') {
      const h = w.hand;
      Object.assign(state, {
        real: w.realTime, status: w.status, px: w.player.x, py: w.player.y, aw: w.arena.w, ah: w.arena.h, dashes: w.player.dashCharges, discards: h.discardsLeft, limit: w.player.stats.handSize,
        cards: h.cards.map((c) => ({ rank: c.rank, suit: c.suit, on: h.selected.includes(c.id) })), preview: h.preview?.type ?? null,
        foes: w.enemies.filter((e) => !e.dead).map((e) => ({ x: e.x, y: e.y, r: e.r, state: e.state })),
        bullets: w.bullets.map((b) => ({ x: b.x, y: b.y })),
        walls: w.obstacles.map((o) => ({ x: o.x, y: o.y, r: o.r })),
      });
    }
    // What a player could see of the hints, and what it lies over.
    const shown = [...document.querySelectorAll('.coach:not([hidden]), .coach-screen:not(.away), .intro:not(.coach-screen)')].filter((el) => {
      const box = el.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden';
    });
    state.hints = shown.map((el) => {
      const b = el.getBoundingClientRect();
      const over = [...el.closest('.layer').querySelectorAll('button')].filter((x) => {
        const r = x.getBoundingClientRect();
        return r.width && getComputedStyle(x).visibility !== 'hidden' && r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1;
      }).map((x) => x.className || x.textContent.slice(0, 20));
      // Where the words are against each thing they are about: how far, on which side, and where the point is.
      const named = [...el.closest('.layer').querySelectorAll('[data-hint], .coach-ring:not([hidden])')];
      const groups = new Map();
      for (const x of named) {
        const r = x.getBoundingClientRect();
        if (!r.width) continue;
        const kind = x.classList.contains('hand-card') ? 'cards' : x.classList.contains('coach-ring') ? 'enemy' : ['play', 'best', 'discard', 'dash'].find((c) => x.classList.contains(c)) ?? x.classList[0];
        const g = groups.get(kind);
        groups.set(kind, g ? { left: Math.min(g.left, r.left), top: Math.min(g.top, r.top), right: Math.max(g.right, r.right), bottom: Math.max(g.bottom, r.bottom) } : { left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
      const targets = [...groups].map(([kind, r]) => {
        const dx = Math.max(0, r.left - b.right, b.left - r.right);
        const dy = Math.max(0, r.top - b.bottom, b.top - r.bottom);
        const side = dy ? (b.bottom <= r.top ? 'above' : 'below') : dx ? (b.right <= r.left ? 'left of' : 'right of') : 'over';
        return { kind, side, gap: Math.round(Math.hypot(dx, dy)), off: Math.round((b.left + b.right) / 2 - (r.left + r.right) / 2) };
      });
      const ring = groups.get('enemy');
      const point = el.classList.contains('pinned') && ring ? Math.round(b.left + parseFloat(el.style.getPropertyValue('--pin')) - (ring.left + ring.right) / 2) : null;
      // A line that cannot be seen has not been shown, whatever its clock says.
      const below = b.bottom > innerHeight + 1 || b.top < -1;
      return { text: el.querySelector('span')?.textContent ?? el.textContent.replace(/ ×$/, ''), fight: el.classList.contains('coach'), faint: el.classList.contains('faint'), over, targets, point, below, box: { l: b.left, t: b.top, r: b.right, b: b.bottom } };
    });
    state.lit = document.querySelectorAll('[data-hint]').length;
    return state;
  });

  const seen = new Map();
  const rows = [];
  let shots = 0;
  let maxAtOnce = 0;
  let covered = 0;
  const shoot = async (label) => {
    doing = 'shot';
    await ev(() => { window.nodraw = false; });
    await page.clock.runFor(96);
    await page.screenshot({ path: path.join(dir, `${String(++shots).padStart(2, '0')}-${label}.png`) });
    await ev(() => { window.nodraw = true; });
  };
  const toured = new Set();
  const once = (label) => !!process.env.TOUR && !toured.has(label) && (toured.add(label), true);
  const note = async (s) => {
    maxAtOnce = Math.max(maxAtOnce, s.hints.length);
    const now = new Set(s.hints.map((h) => h.text));
    for (const h of s.hints) {
      let row = seen.get(h.text);
      if (!row) {
        row = { text: h.text, where: s.screen, room: s.room, from: gameMs / 1000, to: gameMs / 1000, box: Object.values(h.box).map(Math.round), over: new Set(), faint: 0, samples: 0, targets: {}, point: null, below: 0 };
        seen.set(h.text, row);
        rows.push(row);
        if (shots < 36) await shoot(s.screen);
      }
      row.to = gameMs / 1000;
      row.samples++;
      h.over.forEach((o) => row.over.add(o));
      if (h.faint) row.faint++;
      if (h.below) row.below++;
      // The farthest each got from its thing.
      for (const g of h.targets) if (!row.targets[g.kind] || g.gap >= row.targets[g.kind].gap) row.targets[g.kind] = g;
      if (h.point !== null && (row.point === null || Math.abs(h.point) > Math.abs(row.point))) row.point = h.point;
      if (h.over.length) covered++;
    }
    for (const [text] of seen) if (!now.has(text)) seen.delete(text);
  };

  // ---------- The player ----------
  let t = 0;
  let thinkUntil = 0;
  let step = 0;
  let screenSince = 0;
  let lastScreen = '';
  let rooms = 0;
  let deaths = 0;
  const started = Date.now();

  const fight = async (s) => {
    const beat = touch ? 200 : 180;
    // Away from bodies and shots, round the middle of the table.
    let x = 0;
    let y = 0;
    const push = (o, reach, weight) => {
      const dx = s.px - o.x;
      const dy = s.py - o.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < reach) { x += (dx / d) * weight * (1 - d / reach); y += (dy / d) * weight * (1 - d / reach); }
    };
    s.foes.forEach((e) => push(e, 280, 2));
    s.bullets.forEach((b) => push(b, 170, 3));
    s.walls.forEach((o) => push(o, o.r + 70, 2));
    const cx = s.aw / 2 - s.px;
    const cy = s.ah / 2 - s.py;
    const far = Math.hypot(cx, cy) || 1;
    x += (cx / far) * Math.max(0, far / 300 - 0.4) - (cy / far) * 0.6;
    y += (cy / far) * Math.max(0, far / 300 - 0.4) + (cx / far) * 0.6;
    // Never standing by default: a walking player with nothing near still walks.
    if (Math.hypot(x, y) < 0.3) { x = Math.cos(t / 900); y = Math.sin(t / 900); }
    const age = t - screenSince;
    const thinking = t < thinkUntil;
    if (P.move && !thinking && age >= (persona === 'competent' ? 0 : 1800)) await steer(x, y);
    else await steer(0, 0);

    if (P.dash && s.dashes > 0 && s.bullets.some((b) => Math.hypot(b.x - s.px, b.y - s.py) < 75)) {
      if (touch) await tap('.act.dash');
      else await key('Space');
    }
    const picked = s.cards.filter((c) => c.on).length;
    const act = ++step;
    const every = { newcomer: 12, competent: 6, nodiscard: 9, singles: 7, nodash: 9, still: 22, noshop: 9, tapper: 2 }[persona];
    if (age < (persona === 'competent' ? 300 : persona === 'tapper' ? 200 : 2500)) return beat;
    if (P.pick === 'mash') {
      if (act % every === 0) {
        if (picked < 2 && s.cards.length) await tap('.hand .hand-card', act % s.cards.length);
        else await tap('.act.play');
      }
      return beat;
    }
    if (picked) {
      // A beat to read the preview, then throw it.
      if (act % (P.pick === 'slow' ? 14 : 3) === 0) {
        if (touch) await tap('.act.play');
        else await key('f');
      }
      return beat;
    }
    if (act % every !== 0 || !s.cards.length) return beat;
    const ranks = new Map();
    s.cards.forEach((c) => ranks.set(c.rank, (ranks.get(c.rank) ?? 0) + 1));
    const nothing = [...ranks.values()].every((n) => n < 2);
    if (P.discard && s.discards > 0 && s.cards.length >= s.limit && nothing) {
      const worst = s.cards.map((c, i) => [c.rank, i]).sort((a, b) => a[0] - b[0]).slice(0, 4);
      for (const [, i] of worst) await tap('.hand .hand-card', i);
      await run(200);
      await tap('.act.discard');
      thinkUntil = t + 600;
      return beat;
    }
    if (P.pick === 'one') {
      const high = s.cards.reduce((best, c, i) => (c.rank > s.cards[best].rank ? i : best), 0);
      await tap('.hand .hand-card', high);
    } else if (P.pick === 'slow') {
      const pair = s.cards.findIndex((c) => ranks.get(c.rank) > 1);
      if (pair >= 0) {
        for (let i = 0; i < s.cards.length; i++) if (s.cards[i].rank === s.cards[pair].rank) await tap('.hand .hand-card', i);
      } else await tap('.hand .hand-card', 0);
    } else if (touch) await tap('.act.best');
    else await key('e');
    thinkUntil = t + 500;
    return beat;
  };

  const menus = async (s) => {
    await steer(0, 0);
    for (const k of held) { await page.keyboard.up(k); held.delete(k); }
    const age = t - screenSince;
    if (s.guarding) return 100;
    if (age < P.read) return 250;
    if (s.pick) { if (!(await tap('.pick .card-button[aria-pressed=true]'))) await tap('.pick .card-button'); await run(100); await tap('.confirm-pick'); return 300; }
    if (s.screen === 'title') { if (!(await tap(DEVICE_ONLY))) await tap('.menu .btn.big'); }
    else if (s.screen === 'setup') { if (!(await tap('.btn.primary.big'))) await tap('.btn.primary'); }
    else if (s.screen === 'map') { if (!(await tap('.node.open.k-shop'))) if (!(await tap('.node.open.k-rest'))) await tap('.node.open'); }
    else if (s.screen === 'reward') { await tap('.offers .offer'); await run(800); if ((await look()).screen === 'reward') await tap('.foot .btn.big'); }
    else if (s.screen === 'shop') {
      if (P.shop === 'buy') { await tap('.stock .offer:not([aria-disabled])'); await run(1200); }
      await tap('.btn.leave');
    } else if (s.screen === 'rest' || s.screen === 'event') { if (s.outcome) await tap('.outcome .btn'); else await tap('.choice:not([aria-disabled])'); }
    else if (s.screen === 'end') { deaths++; await tap('.end-actions .btn.big'); }
    return 500;
  };

  while (gameMs < +gameSeconds * 1000 && Date.now() - started < +wallSeconds * 1000) {
    await ev(() => { window.nodraw = true; });
    const s = await look();
    if (s.screen !== lastScreen) { lastScreen = s.screen; screenSince = t; if (s.screen === 'combat') rooms++; }
    await note(s);
    const age = t - screenSince;
    // The fight's third second, and well into it; any other screen once its words have had time to show.
    if (s.screen === 'combat') {
      if (age >= 800 && once('fight-start')) await shoot('fight-start');
      if (s.cards?.some((c) => c.on) && s.status === 'fighting' && once('picked')) await shoot('cards-picked');
      if (age >= 9000 && s.status === 'fighting' && once('fight-later')) await shoot('fight-later');
      if (age >= 5000 && s.status === 'fighting' && !s.paused && once('pause')) {
        await steer(0, 0);
        await tap('.pause-button');
        await run(400);
        await shoot('pause-sheet');
        if (await ev(() => { const m = document.querySelector('.modal.pause'); if (!m || m.scrollHeight <= m.clientHeight + 4) return false; m.scrollTop = m.scrollHeight; return true; })) await shoot('pause-sheet-scrolled');
        await tap('.pause .btn.primary');
      }
    } else if (age >= Math.min(3400, P.read - 100) && once(`screen-${s.screen}`)) await shoot(s.screen);
    let beat;
    if (s.screen === 'combat') {
      if (s.paused) { await tap('.pause .btn.primary'); beat = 200; }
      else if (s.status !== 'fighting') { await steer(0, 0); beat = 300; }
      else beat = await fight(s);
    } else beat = await menus(s);
    await run(beat);
    t += beat;
  }

  const log = await ev(() => window.deadhandHints ?? []);
  const learned = await ev(() => JSON.parse(localStorage.getItem('deadhand.learned') ?? '[]'));
  const report = {
    persona, size, gameSeconds: gameMs / 1000, rooms, deaths, maxAtOnce, samplesOverAButton: covered, errors,
    hints: rows.map((r) => ({ ...r, over: [...r.over], seconds: Math.round((r.to - r.from) * 10) / 10 })),
    fightLog: log, learned,
  };
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 1));
  const perRoom = {};
  for (const r of report.hints) perRoom[r.room] = (perRoom[r.room] ?? 0) + 1;
  console.log(`${persona} ${size}: ${report.hints.length} hints over ${rooms} fights, ${deaths} deaths, ${Math.round(gameMs / 1000)}s; most at once ${maxAtOnce}; samples over a button ${covered}; errors ${errors.length}`);
  console.log('per room', JSON.stringify(perRoom));
  for (const r of report.hints) {
    const beside = Object.values(r.targets).map((g) => `${g.kind}: ${g.side} ${g.gap}px, centres ${g.off}px apart`);
    console.log(`  ${r.from.toFixed(1)}s ${r.where} ${r.room} ${r.seconds}s${r.faint ? ` faint ${Math.round((100 * r.faint) / r.samples)}%` : ''}${r.over.length ? ` OVER ${r.over.join()}` : ''}${r.below ? ` BELOW FOLD ${Math.round((100 * r.below) / r.samples)}%` : ''} | ${r.text}`);
    if (beside.length) console.log(`      ${beside.join('; ')}${r.point === null ? '' : `; point ${r.point}px off the ring centre`}`);
  }
  console.log('fight log', log.map((l) => `${l.key}:${l.left}:${l.seconds}/${l.read}`).join('  '));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
