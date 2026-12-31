// Both thumbs at once, with real multi-touch events: lost, doubled and stuck presses, palms, cancels, rotation,
// backgrounding, edges and browser gestures, and a laptop with both a touchscreen and a mouse. A fight is set up
// through ?debug (and the player made unhittable); everything under test goes through real input events.
// Usage: node scripts/touch-check.cjs [url] [nameFilter]
const { chromium } = require('playwright');
const { noPuter } = require('./device-only.cjs');

const url = new URL(process.argv[2] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const only = process.argv[3];

const PHONES = {
  tablet: { viewport: { width: 1133, height: 744 }, insets: { top: 24, bottom: 20 } },
  phone: { viewport: { width: 852, height: 393 }, insets: { left: 59, right: 59, bottom: 21 } },
};
const LAPTOP = { viewport: { width: 1280, height: 720 }, insets: {}, laptop: true };

async function phone(browser, { viewport, insets, laptop }) {
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: !laptop, deviceScaleFactor: 1 });
  await noPuter(context);
  // A laptop's primary pointer is the fine one, whatever else it has.
  if (laptop) {
    await context.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: false, addEventListener() {}, removeEventListener() {} } : real(q));
    });
  }
  // Software GL is the slowest thing here and nothing under test is drawn.
  await context.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[n]) gl.prototype[n] = () => {};
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets }).catch(() => {});
  await page.goto(url.href);
  // Loading takes as long as the machine is busy; everything after it is held to the short timeout.
  await page.waitForFunction(() => window.deadhand, null, { timeout: 40000 });

  const points = new Map();
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const frames = (n = 3) => page.evaluate((n) => new Promise((done) => {
    const tick = () => (n-- > 0 ? requestAnimationFrame(tick) : done());
    tick();
  }), n);
  const finger = {
    async down(id, p, extra) { points.set(id, { id, x: p.x, y: p.y, ...extra }); await send('touchStart', [...points.values()]); await frames(2); },
    async move(id, p) { points.set(id, { ...points.get(id), x: p.x, y: p.y }); await send('touchMove', [...points.values()]); await frames(2); },
    // A touchEnd naming a point lifts that finger alone; an empty list lifts every one.
    async up(id) { const p = points.get(id); points.delete(id); await send('touchEnd', [p]); await frames(2); },
    async cancel() { points.clear(); await send('touchCancel', []); await frames(2); },
    async tap(id, p) { await finger.down(id, p); await finger.up(id); },
  };
  const at = async (selector) => {
    const b = await page.locator(selector).first().boundingBox();
    if (!b) throw new Error(`no ${selector}`);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const state = () => page.evaluate(() => {
    const d = window.deadhand;
    const w = d.world;
    return w && {
      vx: w.player.vx, vy: w.player.vy, x: w.player.x, speed: w.player.stats.moveSpeed, dashes: w.player.dashCharges,
      selected: w.hand.selected.length, cards: w.hand.cards.length, played: w.run.stats.handsPlayed,
      discards: w.hand.discardsLeft, paused: d.paused.value,
    };
  });
  /** A fresh fight, full hand, nothing able to end it, every finger up. */
  const fight = async () => {
    if (points.size) await finger.cancel();
    await page.evaluate(() => {
      const d = window.deadhand;
      d.startRun({ character: 'gunslinger', stake: 0, seed: 'touch' });
      d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id);
    });
    await page.waitForSelector('.hud .act.play');
    await page.evaluate(() => {
      const w = window.deadhand.world;
      w.player.invuln = 1e9;
      w.obstacles = [];
      Object.assign(w.player, { x: w.arena.w / 2, y: w.arena.h / 2 });
    });
    // The deal animates cards in from the side; a finger aims at where they settle.
    await page.waitForTimeout(260);
    await frames(2);
  };
  return { page, context, finger, at, state, fight, frames, errors, points, viewport };
}

/** Where a thumb rests: low on the left of the table, clear of the cards. */
const thumb = (s) => (s.viewport.height > s.viewport.width ? { x: 90, y: 520 } : { x: 150, y: 190 });
const right = (p, n = 60) => ({ x: p.x + n, y: p.y });
const moving = (st) => Math.hypot(st.vx, st.vy);

/** The stick held over to the right, checked to be driving. */
async function drive(s, id = 1) {
  const p = thumb(s);
  await s.finger.down(id, p);
  await s.finger.move(id, right(p));
  await s.frames(6);
  const st = await s.state();
  if (!(st.vx > st.speed * 0.8)) throw new Error(`stick not driving: vx ${st.vx.toFixed(0)}`);
}
async function stillDriving(s) {
  await s.frames(3);
  const st = await s.state();
  if (!(st.vx > st.speed * 0.8)) throw new Error(`stick lost: vx ${st.vx.toFixed(0)}`);
}
async function stopped(s) {
  await s.frames(20);
  const st = await s.state();
  if (moving(st) > 5) throw new Error(`still moving at ${moving(st).toFixed(0)}: stuck stick`);
}
function want(ok, what) {
  if (!ok) throw new Error(what);
}

const CASES = {
  async 'move and pick cards'(s) {
    await drive(s);
    await s.finger.tap(2, await s.at('.hand-card:nth-child(1)'));
    want((await s.state()).selected === 1, 'card not picked');
    await s.finger.tap(2, await s.at('.hand-card:nth-child(2)'));
    want((await s.state()).selected === 2, 'second card not picked');
    await stillDriving(s);
  },
  async 'move and press Best'(s) {
    await drive(s);
    const b = await s.at('.act.best');
    await s.finger.down(2, b);
    want((await s.state()).selected > 0, 'Best did not act on press');
    await s.finger.up(2);
    want((await s.state()).selected > 0, 'Best undone by release');
    await stillDriving(s);
  },
  async 'move and press Play'(s) {
    await s.finger.tap(2, await s.at('.act.best'));
    await drive(s);
    await s.finger.tap(2, await s.at('.act.play'));
    await s.frames(4);
    want((await s.state()).played === 1, `hands played ${(await s.state()).played}, wanted 1`);
    await stillDriving(s);
  },
  async 'move and drag from Play to aim'(s) {
    await s.finger.tap(2, await s.at('.act.best'));
    await drive(s);
    const b = await s.at('.act.play');
    await s.finger.down(2, b);
    want((await s.state()).played === 0, 'threw on the press, so nothing could be aimed');
    await s.finger.move(2, { x: b.x - 90, y: b.y });
    await s.frames(4);
    const aim = await s.page.evaluate(() => Math.abs(window.deadhand.world.player.aim));
    want(Math.abs(aim - Math.PI) < 0.1, `aim ${aim.toFixed(2)} while dragging left`);
    await s.finger.up(2);
    await s.frames(4);
    want((await s.state()).played === 1, 'letting go did not throw');
    await stillDriving(s);
  },
  async 'drag back to cancel'(s) {
    await s.finger.tap(2, await s.at('.act.best'));
    const b = await s.at('.act.play');
    await s.finger.down(2, b);
    await s.finger.move(2, { x: b.x - 80, y: b.y - 60 });
    await s.finger.move(2, { x: b.x - 4, y: b.y });
    await s.finger.up(2);
    await s.frames(4);
    want((await s.state()).played === 0, 'a cancelled aim threw');
    await s.finger.down(2, b);
    await s.finger.move(2, { x: b.x - 80, y: b.y });
    await s.finger.cancel();
    await s.frames(4);
    want((await s.state()).played === 0, 'a touch the system took away threw');
    await s.finger.tap(2, b);
    await s.frames(4);
    want((await s.state()).played === 1, 'the next tap did not play');
  },
  async 'pause under an aiming finger'(s) {
    await s.finger.tap(2, await s.at('.act.best'));
    const b = await s.at('.act.play');
    await s.finger.down(2, b);
    await s.finger.move(2, { x: b.x - 80, y: b.y });
    await s.finger.down(3, await s.at('.pause-button'));
    await s.finger.up(3);
    await s.page.waitForSelector('.pause .btn.primary');
    await s.finger.tap(3, await s.at('.pause .btn.primary'));
    await s.page.waitForTimeout(150);
    want(!(await s.state()).paused, 'not resumed');
    await s.finger.up(2);
    await s.frames(6);
    want((await s.state()).played === 0, 'the finger held through the pause threw on lifting');
  },
  async 'aim with nothing picked'(s) {
    const b = await s.at('.act.play');
    await s.finger.tap(2, b);
    await s.frames(3);
    const first = await s.state();
    want(first.played === 0 && first.selected > 0, `a tap with nothing picked played ${first.played}, picked ${first.selected}`);
    await s.finger.tap(2, await s.at('.act.best'));
    await s.finger.down(2, b);
    await s.finger.move(2, { x: b.x - 80, y: b.y });
    await s.frames(3);
    want((await s.state()).selected > 0, 'nothing picked to aim');
    await s.finger.up(2);
    await s.frames(4);
    want((await s.state()).played === 1, 'the drag did not throw');
  },
  async 'move and press Dash'(s) {
    await drive(s);
    const before = (await s.state()).dashes;
    await s.finger.tap(2, await s.at('.act.dash'));
    await s.frames(3);
    want((await s.state()).dashes === before - 1, `dash charges ${before} -> ${(await s.state()).dashes}`);
    await s.frames(12);
    await stillDriving(s);
  },
  async 'move and press Discard'(s) {
    await s.finger.tap(2, await s.at('.act.best'));
    await drive(s);
    const before = (await s.state()).discards;
    await s.finger.tap(2, await s.at('.act.discard'));
    await s.frames(3);
    want((await s.state()).discards === before - 1, `discards ${before} -> ${(await s.state()).discards}`);
    await stillDriving(s);
  },
  async 'move and press Pause'(s) {
    await drive(s);
    await s.finger.tap(2, await s.at('.pause-button'));
    await s.frames(3);
    want((await s.state()).paused, 'pause press lost while the other thumb was down');
  },
  async 'a second thumb on the pause menu'(s) {
    await drive(s);
    await s.finger.tap(2, await s.at('.pause-button'));
    await s.page.waitForSelector('.pause .btn.primary');
    await s.finger.tap(2, await s.at('.pause .btn.primary'));
    await s.page.waitForTimeout(150);
    want(!(await s.state()).paused, 'Resume ignored while the other thumb rested');
    // And exactly once: the sheet opened by one press must not have opened twice.
    await s.finger.tap(2, await s.at('.pause-button'));
    await s.page.waitForSelector('.pause .btn.primary');
    // Settings: after Resume, the Codex and View deck.
    await s.finger.tap(2, await s.at('.pause .btn:nth-of-type(4)'));
    await s.page.waitForTimeout(150);
    want((await s.page.locator('.modal.settings').count()) === 1, `${await s.page.locator('.modal.settings').count()} settings sheets`);
    await s.finger.up(1);
  },
  async 'lift and replace the moving thumb'(s) {
    await drive(s);
    await s.finger.up(1);
    await stopped(s);
    await drive(s);
    await s.finger.up(1);
    await stopped(s);
  },
  async 'lift the moving thumb while the other stays down'(s) {
    await drive(s);
    await s.finger.down(2, await s.at('.act.best'));
    await s.finger.up(1);
    await stopped(s);
    await drive(s, 3);
    await s.finger.up(2);
    await stillDriving(s);
  },
  async 'slide off a button'(s) {
    await s.finger.tap(2, await s.at('.act.best'));
    const picked = (await s.state()).selected;
    const b = await s.at('.act.best');
    await s.finger.down(2, b);
    await s.finger.move(2, { x: b.x, y: b.y - 120 });
    await s.finger.up(2);
    // The second press of Best clears what the first picked: once, not twice.
    want(picked > 0 && (await s.state()).selected === 0, `selected ${(await s.state()).selected} after one press that slid off`);
    await s.finger.tap(2, await s.at('.act.best'));
    want((await s.state()).selected === picked, 'the button did not work after sliding off it');
  },
  async 'a third finger while both thumbs are down'(s) {
    await drive(s);
    await s.finger.down(2, await s.at('.act.best'));
    const p = thumb(s);
    await s.finger.down(3, { x: p.x + 20, y: p.y - 60 });
    await s.finger.move(3, { x: p.x - 80, y: p.y - 60 });
    await stillDriving(s);
    await s.finger.up(3);
    await stillDriving(s);
  },
  async 'a palm resting where the thumb goes'(s) {
    const p = thumb(s);
    await s.finger.down(4, { x: 14, y: p.y + 40 }, { radiusX: 45, radiusY: 45 });
    await drive(s);
    await s.finger.up(1);
    await stopped(s);
  },
  async 'a resting finger before the thumb'(s) {
    // As small as a fingertip, but it never moves.
    await s.finger.down(4, { x: 14, y: thumb(s).y + 40 });
    await s.frames(30);
    await drive(s);
  },
  async 'the system cancels the touch'(s) {
    await drive(s);
    await s.finger.cancel();
    await stopped(s);
    await drive(s);
  },
  async 'rotate mid-drag'(s) {
    await drive(s);
    const { width, height } = s.viewport;
    await s.page.setViewportSize({ width: height, height: width });
    await s.frames(10);
    if (width > height) {
      // Held upright: covered and paused, and the finger still down drives nothing.
      want(await s.page.locator('.turn').isVisible(), 'held upright, it is not asked to turn');
      want((await s.state()).paused, 'the fight ran on behind the turn screen');
      const spot = () => s.page.evaluate(() => { const { x, y } = window.deadhand.world.player; return `${x},${y}`; });
      const before = await spot();
      await s.finger.move(1, { x: height * 0.5, y: width * 0.5 });
      await s.frames(10);
      want((await spot()) === before, 'moving behind the turn screen');
      await s.finger.up(1);
      // A keyboard or a pad can be paired to a tablet held upright.
      await s.page.keyboard.press('Escape');
      await s.frames(10);
      want((await s.state()).paused, 'Escape ran the fight on behind the turn screen');
      await s.page.setViewportSize(s.viewport);
      await s.frames(10);
      want(!(await s.page.locator('.turn').count()), 'still asked to turn once turned');
      want((await s.state()).paused, 'the fight started by itself after turning');
      await s.page.getByRole('button', { name: 'Resume' }).tap();
      await s.frames(5);
      await drive(s);
      await s.finger.up(1);
      return;
    }
    const land = { x: Math.round(height * 0.2), y: Math.round(width * 0.5) };
    // The same finger, now somewhere else on a turned screen: it must not be read against the old anchor.
    await s.finger.move(1, land);
    await s.frames(6);
    const jumped = await s.state();
    want(moving(jumped) < jumped.speed * 0.3, `runaway after rotating: vx ${jumped.vx.toFixed(0)} vy ${jumped.vy.toFixed(0)}`);
    await s.finger.move(1, right(land));
    await s.frames(6);
    const again = await s.state();
    want(again.vx > again.speed * 0.8 && Math.abs(again.vy) < again.speed * 0.3, `stick wrong after rotating: vx ${again.vx.toFixed(0)} vy ${again.vy.toFixed(0)}`);
    await s.finger.up(1);
    await s.page.setViewportSize(s.viewport);
    await s.frames(5);
  },
  async 'background mid-drag'(s) {
    await drive(s);
    await s.page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));
      delete document.hidden;
    });
    await s.frames(3);
    want((await s.state()).paused, 'not paused');
    await s.finger.cancel();
    await s.page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
    await s.finger.tap(1, await s.at('.pause .btn.primary'));
    await s.frames(3);
    want(!(await s.state()).paused, 'Resume did not resume');
    await stopped(s);
    await drive(s);
  },
  async 'a drag that begins at the left edge'(s) {
    const p = { x: 16, y: thumb(s).y };
    await s.finger.down(1, p);
    await s.finger.move(1, { x: 2, y: p.y });
    await s.frames(8);
    const st = await s.state();
    want(st.vx < -st.speed * 0.6, `cannot move toward the edge: vx ${st.vx.toFixed(0)}`);
    await s.finger.move(1, right(p, 52));
    await s.frames(10);
    want((await s.state()).vx > st.speed * 0.8, 'cannot turn back from the edge');
  },
  async 'turning back after a long drag'(s) {
    const p = thumb(s);
    await s.finger.down(1, p);
    await s.finger.move(1, right(p, 80));
    await s.finger.move(1, right(p, 150));
    await s.finger.move(1, right(p, 60));
    await s.frames(8);
    const st = await s.state();
    want(st.vx < -st.speed * 0.5, `90px back and still not reversing: vx ${st.vx.toFixed(0)}`);
  },
  async 'long press, double tap, pinch and pull'(s) {
    await s.page.evaluate(() => {
      window.__menus = [];
      window.addEventListener('contextmenu', (e) => window.__menus.push(e.defaultPrevented));
      window.__same = true;
    });
    const card = await s.at('.hand-card:nth-child(1)');
    await s.finger.down(2, card);
    await s.page.waitForTimeout(800);
    await s.finger.up(2);
    want((await s.state()).selected === 1, `a long press picked ${(await s.state()).selected} cards, at ${JSON.stringify(card)}`);
    const p = thumb(s);
    await s.finger.down(1, p);
    await s.page.waitForTimeout(700);
    await s.finger.up(1);
    for (let i = 0; i < 2; i++) await s.finger.tap(1, { x: s.viewport.width / 2, y: p.y - 60 });
    await s.finger.down(1, { x: p.x + 40, y: p.y });
    await s.finger.down(2, { x: p.x + 60, y: p.y });
    for (let d = 20; d <= 100; d += 40) { await s.finger.move(1, { x: p.x + 40 - d * 0.5, y: p.y }); await s.finger.move(2, { x: p.x + 60 + d, y: p.y }); }
    await s.finger.cancel();
    await s.finger.down(1, { x: s.viewport.width / 2, y: 100 });
    await s.finger.move(1, { x: s.viewport.width / 2, y: s.viewport.height - 60 });
    await s.finger.up(1);
    const r = await s.page.evaluate(() => ({
      menus: window.__menus, text: String(getSelection()), zoom: visualViewport.scale, scroll: scrollY + document.documentElement.scrollTop, same: window.__same === true,
    }));
    want(r.menus.every(Boolean), 'a long-press menu was allowed');
    want(!r.text && r.zoom === 1 && r.scroll === 0 && r.same, `selection "${r.text}" zoom ${r.zoom} scroll ${r.scroll} reloaded ${!r.same}`);
  },
};

const look = (s) => s.page.evaluate(() => {
  const d = window.deadhand;
  return { touch: d.touch.value, aim: d.world.player.aim, stick: !!document.querySelector('.stick-zone'), aiming: !!document.querySelector('.act.play.aiming') };
});
/** Where the mouse points, as the game reads it. */
async function mouseAim(s, x, y, angle) {
  await s.page.mouse.move(x, y);
  await s.page.waitForTimeout(150);
  const got = (await look(s)).aim;
  const off = Math.atan2(Math.sin(got - angle), Math.cos(got - angle));
  want(Math.abs(off) < 0.3, `mouse aim ${got.toFixed(2)}, wanted ${angle.toFixed(2)}`);
}

const LAPTOP_CASES = {
  async 'mouse, finger and mouse again in one fight'(s) {
    want(!(await look(s)).touch && !(await look(s)).stick, 'did not start as a desktop');
    await mouseAim(s, 1200, 360, 0);
    await mouseAim(s, 640, 40, -Math.PI / 2);
    await s.finger.tap(1, await s.at('.act.best'));
    await s.page.waitForSelector('.stick-zone');
    await drive(s);
    // A click while the thumb is still on the stick: the stick goes, and the player must not run on.
    await s.page.mouse.click(1000, 200);
    await s.page.waitForTimeout(200);
    want(!(await look(s)).touch && !(await look(s)).stick, 'the mouse did not take back');
    await stopped(s);
    await s.finger.up(1);
    const x = (await s.state()).x;
    await s.page.keyboard.down('a');
    await s.page.waitForTimeout(300);
    await s.page.keyboard.up('a');
    want((await s.state()).x < x - 20, 'A did not walk left');
    await mouseAim(s, 100, 360, Math.PI);
    await s.finger.tap(2, await s.at('.act.best'));
    const b = await s.at('.act.play');
    await s.finger.down(2, b);
    await s.finger.move(2, { x: b.x - 120, y: b.y - 20 });
    await s.page.waitForTimeout(150);
    want((await look(s)).aiming, 'no aim from the finger');
    await s.page.mouse.click(1000, 120);
    await s.page.waitForTimeout(300);
    want(!(await look(s)).aiming, 'the mouse left the finger aiming');
    const played = (await s.state()).played;
    await s.finger.up(2);
    await s.frames(8);
    want((await s.state()).played === played, 'the abandoned finger threw as well');
    await mouseAim(s, 640, 700, Math.PI / 2);
    await s.finger.tap(1, { x: 200, y: 450 });
    await s.page.waitForSelector('.stick-zone');
    await s.finger.down(1, { x: 200, y: 450 });
    await s.finger.move(1, { x: 260, y: 450 });
    await stillDriving(s);
    await s.finger.up(1);
    await stopped(s);
  },
  async 'the pause sheet says where a right thumb drags'(s) {
    const was = await s.page.evaluate(() => localStorage.getItem('deadhand.access'));
    const seat = async (access) => {
      await s.page.evaluate((a) => (a ? localStorage.setItem('deadhand.access', a) : localStorage.removeItem('deadhand.access')), access);
      await s.page.reload();
      await s.page.waitForFunction(() => window.deadhand, null, { timeout: 40000 });
    };
    await seat(JSON.stringify({ thumb: 'right' }));
    try {
      await s.fight();
      await s.page.locator('.pause-button').tap();
      const says = await s.page.locator('.pause .ladder dl').textContent();
      want(/anywhere on the table/.test(says), `it says: ${says}`);
    } finally {
      await seat(was);
    }
  },
  async 'a mouse on the pause button still acts on the click'(s) {
    const b = await s.page.locator('.pause-button').boundingBox();
    await s.page.mouse.move(b.x + 10, b.y + 10);
    await s.page.mouse.down();
    await s.page.mouse.move(b.x - 200, b.y + 200);
    await s.page.mouse.up();
    await s.frames(4);
    want(!(await s.state()).paused, 'paused by a press that slid off');
    await s.page.locator('.pause-button').click();
    await s.frames(4);
    want((await s.state()).paused, 'a click did not pause');
  },
};

(async () => {
  const started = Date.now();
  const browser = await chromium.launch();
  let failed = 0;
  let ran = 0;
  const devices = [...Object.entries(PHONES).map(([name, spec]) => [name, spec, CASES]), ['laptop', LAPTOP, LAPTOP_CASES]];
  await Promise.all(devices.map(async ([name, spec, cases]) => {
    const s = await phone(browser, spec);
    for (const [label, run] of Object.entries(cases)) {
      if (only && !label.includes(only)) continue;
      ran++;
      try {
        await s.fight();
        await run(s);
        console.log(`pass ${name}: ${label}`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${name}: ${label}: ${String(e.message).split('\n')[0]}`);
        if (s.page.viewportSize().width !== spec.viewport.width) await s.page.setViewportSize(spec.viewport);
      }
    }
    if (s.errors.length) { failed++; console.log(`FAIL ${name}: page errors: ${s.errors.slice(0, 3).join(' | ')}`); }
    await s.context.close();
  }));
  await browser.close();
  if (!ran) { console.log(`no case is called "${only}"`); process.exit(1); }
  console.log(`${ran} ran, ${failed} failed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(failed ? 1 : 0);
})();
