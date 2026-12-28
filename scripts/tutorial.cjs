// Plays the practice table through real mouse and keys, real touches and a simulated pad, and plays it badly:
// doing nothing, mashing, out of order, and leaving half way with a saved run waiting.
// A picture is taken of each step. Time is Playwright's clock, so nothing depends on how fast the machine draws.
// Takes about three minutes on four cores without a graphics card.
// The time printed is game time plus what a slow reader takes over the words; with SLOW=1 the reading is played out.
// Usage: node scripts/tutorial.cjs <url> [outDir] [only,some,runs]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const [, , base, out = 'tutorial-shots', only] = process.argv;
fs.mkdirSync(out, { recursive: true });
const failures = [];
const check = (ok, what) => { if (!ok) { failures.push(what); console.log(`FAIL ${what}`); } };

/** Seconds a slow reader takes over words that have just appeared: a little over two words a second. */
const reading = (text) => (text ? 1 + text.split(/\s+/).length / 2.2 : 0);

async function open(browser, { name, width, height, input, storage }) {
  const touch = input === 'touch';
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install({ time: new Date('2026-06-01T12:00:00Z') });
  await page.addInitScript(({ seed, pad }) => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
        const draw = gl && gl.prototype[n];
        if (draw) gl.prototype[n] = function (...a) { if (!window.nodraw) draw.apply(this, a); };
      }
    }
    // Twenty-five frames a second of the faked clock: well under the game's longest step, and far less to draw.
    window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 40);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    if (seed && !sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    }
    if (pad) {
      const state = { id: 'Xbox Wireless Controller', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      window.pad = state;
      Object.defineProperty(navigator, 'getGamepads', { value: () => [state, null, null, null] });
    }
  }, { seed: storage, pad: input === 'pad' });
  const url = new URL(base);
  url.searchParams.set('debug', '1');
  await page.goto(url.href);
  await page.clock.runFor(400);
  await page.waitForFunction(() => window.deadhand, null, { polling: 50 });
  // Only now: the sprites are painted into an atlas once, as the game starts.
  const quiet = () => page.evaluate(() => { window.nodraw = true; });
  await quiet();
  const cdp = touch ? await context.newCDPSession(page) : null;

  const t = { page, context, errors, name, width, height, input, elapsed: 0, unread: 0, said: '' };
  t.run = async (ms) => {
    for (let left = ms; left > 0; left -= 250) {
      await page.clock.runFor(Math.min(250, left));
      t.elapsed += Math.min(250, left);
    }
  };
  t.state = () => page.evaluate(() => {
    const g = window.deadhand;
    const l = g.practice.value;
    const w = g.world;
    const name = (c) => '23456789TJQKA'[c.rank - 2] + c.suit;
    return {
      screen: g.screen.value.id, paused: g.paused.value, sheet: g.sheet.value,
      step: l?.step ?? null, line: l?.view.line ?? null, nudge: l?.view.nudge ?? 0, spot: l?.view.spot ?? null,
      said: document.querySelector('.hud .coach:not([hidden])')?.textContent ?? '',
      hp: w?.player.hp, maxHp: w?.player.maxHp, status: w?.status, x: w?.player.x, y: w?.player.y,
      cards: w?.hand.cards.map(name) ?? [], left: w?.hand.draw.length, picked: w ? w.hand.cards.filter((c) => w.hand.selected.includes(c.id)).map(name) : [],
    };
  });
  t.shot = async (label) => {
    await page.evaluate(() => { window.nodraw = false; });
    await page.clock.runFor(100);
    await page.screenshot({ path: path.join(out, `${name}-${label}.png`) });
    await page.evaluate(() => { window.nodraw = true; });
  };

  // ---------- Hands on the device ----------
  const centre = async (selector, nth = 0) => {
    const box = await page.locator(selector).nth(nth).boundingBox();
    if (!box) throw new Error(`${name}: nothing to press at ${selector} [${nth}]`);
    // A fanned card shows its left edge.
    return { x: box.x + Math.min(box.width / 2, 18), y: box.y + Math.min(box.height / 2, 30) };
  };
  let thumb = null;
  const HOME = { x: Math.round(width * 0.2), y: Math.round(height * 0.55) };
  const finger = async (at) => {
    const held = thumb ? [{ ...thumb, id: 1 }] : [];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [...held, { ...at, id: 2 }] });
    await page.clock.runFor(40);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: held.length ? [{ ...at, id: 2 }] : [] });
    await page.clock.runFor(40);
  };
  t.press = async (selector, nth) => {
    const at = await centre(selector, nth);
    if (touch) await finger(at);
    else await page.mouse.click(at.x, at.y);
    await t.run(100);
  };
  const keys = new Set();
  const padButton = async (i) => {
    await page.evaluate((n) => { window.pad.buttons[n] = { pressed: true, value: 1 }; }, i);
    await t.run(80);
    await page.evaluate((n) => { window.pad.buttons[n] = { pressed: false, value: 0 }; }, i);
    await t.run(80);
  };
  t.padButton = padButton;
  /** Walks the way (dx, dy) points until told otherwise; (0, 0) stands. */
  t.move = async (dx, dy) => {
    if (input === 'pad') {
      await page.evaluate(([x, y]) => { window.pad.axes[0] = x; window.pad.axes[1] = y; }, [dx, dy]);
    } else if (touch) {
      if (!dx && !dy) {
        if (thumb) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        thumb = null;
        return;
      }
      if (!thumb) {
        thumb = { ...HOME };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...thumb, id: 1 }] });
      }
      const len = Math.hypot(dx, dy) || 1;
      thumb = { x: HOME.x + (dx / len) * 60, y: HOME.y + (dy / len) * 60 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...thumb, id: 1 }] });
    } else {
      const far = Math.hypot(dx, dy) || 1;
      const [x, y] = [dx / far, dy / far];
      const want = new Set([x > 0.38 && 'KeyD', x < -0.38 && 'KeyA', y > 0.38 && 'KeyS', y < -0.38 && 'KeyW'].filter(Boolean));
      for (const k of keys) if (!want.has(k)) { await page.keyboard.up(k); keys.delete(k); }
      for (const k of want) if (!keys.has(k)) { await page.keyboard.down(k); keys.add(k); }
    }
  };
  t.pick = async (names) => {
    for (const card of names) {
      const s = await t.state();
      const i = s.cards.indexOf(card);
      if (i < 0 || s.picked.includes(card)) continue;
      if (input === 'pad') {
        // The cursor starts wherever it was left: walk it to the card.
        const at = await page.evaluate(() => [...document.querySelectorAll('.hand .hand-card')].findIndex((e) => e.matches('.cursor')));
        for (let k = at < 0 ? 0 : at; k !== i; k += Math.sign(i - k)) await padButton(k < i ? 15 : 14);
        await padButton(0);
      } else await t.press('.hand .hand-card', i);
    }
  };
  t.play = async () => {
    if (input === 'pad') await padButton(7);
    else if (touch) await t.press('.act.play');
    else { await page.mouse.click(Math.round(width / 2), Math.round(height * 0.3)); await t.run(100); }
  };
  t.discard = async () => {
    if (input === 'pad') await padButton(3);
    else if (touch) await t.press('.act.discard');
    else { await page.keyboard.press('KeyQ'); await t.run(100); }
  };
  t.dash = async () => {
    if (input === 'pad') await padButton(1);
    else if (touch) await t.press('.act.dash');
    else { await page.keyboard.press('Space'); await t.run(100); }
  };
  t.start = async () => {
    // A screen's way in is a CSS animation, which runs on the real clock: nothing can be pressed until it is over.
    await page.waitForTimeout(600);
    if (input === 'pad') {
      // Wake the pad, then walk the ring of focus to the button.
      await padButton(12);
      for (let i = 0; i < 12; i++) {
        if (await page.evaluate(() => document.activeElement?.matches('.learn, .learn-again'))) break;
        await padButton(i < 6 ? 13 : 12);
      }
      await padButton(0);
    } else await t.press('.screen-title button:is(.learn, .learn-again)');
    await t.run(300);
  };
  t.done = async () => {
    check(!errors.length, `${name}: errors ${errors.slice(0, 3).join(' | ')}`);
    await context.close();
  };
  return t;
}

/** Counts, or with SLOW=1 waits out, the time a slow reader takes over words before acting on them. */
async function reads(t, text) {
  if (process.env.SLOW) await t.run(Math.round(reading(text) * 1000));
  else t.unread += reading(text);
}
async function readIt(t) {
  const s = await t.state();
  if (s.said && s.said !== t.said) {
    t.said = s.said;
    await reads(t, s.said);
  }
  return t.state();
}
const took = (t) => `${Math.round(t.elapsed / 1000 + t.unread)}s for a slow reader (${Math.round(t.unread)}s of it over words)`;

async function paceUntil(t, step, seconds = 20) {
  for (let i = 0; i < seconds * 2; i++) {
    const s = await t.state();
    if (s.step !== step || s.sheet) break;
    await t.move(i % 2 ? -1 : 1, 0);
    await t.run(500);
  }
  await t.move(0, 0);
}

const kings = (cards) => cards.filter((c) => c[0] === 'K').slice(0, 2);
const holds = (s, names) => names.every((n) => s.cards.includes(n));

/** Walks to and fro until the cards a step asks for have been drawn. */
async function gather(t, ready, what) {
  for (let i = 0; i < 40 && !ready(await t.state()); i++) {
    await t.move(i % 2 ? -1 : 1, 0);
    await t.run(500);
  }
  await t.move(0, 0);
  await t.run(200);
  check(ready(await t.state()), `${t.name}: never drew ${what}`);
}

/** Does what each step asks, reading first. */
async function playThrough(t, shots = true) {
  // Nothing but drawing may change what is left to draw, so it only ever goes down.
  let left = 44;
  const picture = async (label) => {
    const now = await t.state();
    if (now.left !== undefined) {
      check(now.left <= left, `${t.name}: left to draw rose from ${left} to ${now.left} at ${label}`);
      left = now.left;
    }
    if (shots) await t.shot(label);
  };
  const is = async (step) => check((await t.state()).step === step, `${t.name}: expected ${step}, at ${(await t.state()).step}`);
  await t.start();
  await is('walk');
  await t.run(600);
  await picture('1-walk');
  let s = await readIt(t);
  const toward = async (scale = 1) => {
    const now = await t.state();
    if (now.spot) await t.move((now.spot.x - now.x) * scale, (now.spot.y - now.y) * scale);
    else await t.move(0, 0);
  };
  await toward();
  await t.run(300);
  await t.move(0, 0);
  await t.run(1600);
  await picture('1b-stopped');
  await readIt(t);
  for (let i = 0; i < 40 && (await t.state()).step === 'walk'; i++) {
    await toward();
    await t.run(150);
  }
  await t.move(0, 0);
  await t.run(600);
  await is('gun');
  s = await readIt(t);
  check(s.line === 'charge', `${t.name}: the die did not show its charge (${s.line})`);
  await picture('2-charge');
  // Off the line, as told.
  await t.move(0, -1);
  await t.run(900);
  await t.move(0, 0);
  await t.run(300);
  await picture('2b-charging');
  for (let i = 0; i < 20 && (await t.state()).line === 'charge'; i++) {
    await t.move(i % 2 ? -1 : 1, 0);
    await t.run(300);
  }
  await t.move(0, 0);
  await t.run(400);
  s = await readIt(t);
  check(s.hp === s.maxHp, `${t.name}: the die hit someone who stepped off its line`);
  await picture('2c-gun');
  await paceUntil(t, 'gun');
  await t.run(500);
  await is('pair');
  await readIt(t);
  await picture('3-pair');
  await t.pick(kings((await t.state()).cards));
  await t.run(300);
  await readIt(t);
  await picture('3b-pair-picked');
  await t.play();
  await t.run(400);
  await readIt(t);
  await picture('3c-pair-flying');
  await paceUntil(t, 'pair');
  await t.run(300);
  await is('draw');
  await readIt(t);
  await picture('4-draw');
  await paceUntil(t, 'draw');
  await t.run(500);
  await is('flush');
  await gather(t, (now) => holds(now, ['QS', 'JS', '9S', '7S', '5S']), 'the spades');
  await readIt(t);
  await picture('5-flush');
  await t.pick(['QS', 'JS', '9S', '7S', '5S']);
  await t.run(300);
  await readIt(t);
  await picture('5b-flush-picked');
  await t.play();
  await t.run(120);
  await picture('5c-flush-thrown');
  await paceUntil(t, 'flush');
  await t.run(300);
  await is('swap');
  await readIt(t);
  await picture('6a-swap-drawing');
  await gather(t, (now) => holds(now, ['4H', '3D', '2C']) && kings(now.cards).length === 2, 'the kings');
  await readIt(t);
  await picture('6-swap');
  await t.pick(['4H', '3D', '2C']);
  await t.run(300);
  await readIt(t);
  await picture('6b-swap-picked');
  await t.discard();
  await t.run(300);
  await readIt(t);
  await paceUntil(t, 'swap');
  await t.run(300);
  await is('dash');
  await readIt(t);
  await t.run(600);
  await picture('7-dash');
  // Toward the middle of the table, where nothing is in the way.
  for (let i = 0; i < 4 && (await t.state()).step === 'dash'; i++) {
    const at = await t.state();
    await t.move(640 - at.x, 400 - at.y);
    await t.run(80);
    await t.dash();
    await t.run(250);
    await t.move(0, 0);
    if (!i) await picture('7b-dashed');
    await t.run(1500);
    await readIt(t);
  }
  await t.run(900);
  await is('vice');
  s = await t.state();
  check(s.sheet === 'vice', `${t.name}: no reward sheet`);
  await picture('8-reward');
  await t.run(900);
  await reads(t, await t.page.locator('.lesson-sheet').innerText());
  if (t.input === 'pad') await t.padButton(0);
  else await t.press('.lesson-sheet .offer');
  await t.run(400);
  s = await readIt(t);
  check(s.sheet === null && s.step === 'vice', `${t.name}: reward not taken`);
  await picture('8b-vice');
  await gather(t, (now) => kings(now.cards).length === 2, 'kings for the vice');
  await t.pick(kings((await t.state()).cards));
  await t.run(300);
  await readIt(t);
  await picture('8c-vice-picked');
  await t.play();
  await t.run(200);
  await paceUntil(t, 'vice');
  await t.run(1500);
  s = await t.state();
  check(s.sheet === 'end', `${t.name}: did not reach the last card (${s.step})`);
  await picture('9-end');
  await reads(t, await t.page.locator('.lesson-sheet').innerText());
  await t.run(1200);
  check(s.hp >= s.maxHp - 1 && s.status === 'fighting', `${t.name}: hurt for good`);
}

/** Every saved byte but the list of things explained. */
const saved = (page) => page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => k !== 'deadhand.learned').sort().map((k) => [k, localStorage.getItem(k)])));

const RUNS = {
  async desktop(browser) {
    const t = await open(browser, { name: 'desktop', width: 1280, height: 720, input: 'keys' });
    await t.shot('0-title');
    const before = await saved(t.page);
    await playThrough(t);
    console.log(`desktop: ${took(t)}`);
    // Settings and the like written by the title itself are not the tutorial's; nothing else may change.
    await t.press('.lesson-sheet button:has-text("Back to title")');
    await t.run(400);
    check((await t.state()).screen === 'title', 'desktop: not back at the title');
    check(await saved(t.page) === before, `desktop: storage changed ${await saved(t.page)} from ${before}`);
    const learned = await t.page.evaluate(() => localStorage.getItem('deadhand.learned') ?? '');
    check(learned.includes('tutorial:done') && learned.includes(':x:dash') && !learned.includes(':x:boss'), `desktop: learned ${learned}`);
    await t.shot('z-title-after');
    await t.done();
  },
  async portrait(browser) {
    const t = await open(browser, { name: 'portrait', width: 390, height: 844, input: 'touch' });
    await t.shot('0-title');
    await playThrough(t);
    console.log(`portrait: ${took(t)}`);
    await t.press('.lesson-sheet button:has-text("Play for real")');
    await t.run(400);
    check((await t.state()).screen === 'setup', 'portrait: play for real did not open the choice of a run');
    await t.done();
  },
  async landscape(browser) {
    const t = await open(browser, { name: 'landscape', width: 844, height: 390, input: 'touch' });
    await t.shot('0-title');
    await playThrough(t);
    console.log(`landscape: ${took(t)}`);
    await t.done();
  },
  async pad(browser) {
    const t = await open(browser, { name: 'pad', width: 1280, height: 720, input: 'pad' });
    await playThrough(t);
    console.log(`pad: ${took(t)}`);
    await t.padButton(13);
    await t.done();
  },
  async idle(browser) {
    const t = await open(browser, { name: 'idle', width: 390, height: 844, input: 'touch' });
    await t.start();
    await t.run(22000);
    const s = await t.state();
    check(s.step === 'walk' && s.hp === s.maxHp && s.nudge === 2, `idle: ${JSON.stringify(s)}`);
    check(await t.page.locator('.lesson-stuck').count() === 1, 'idle: never told how to move on');
    await t.shot('waited');
    // Skip everything, one press at a time, standing still throughout.
    for (let i = 0; i < 8; i++) {
      const now = await t.state();
      if (now.sheet === 'end') break;
      if (now.sheet === 'vice') await t.press('.lesson-sheet button:has-text("Skip step")');
      else await t.press('.lesson-bar button:has-text("Skip step")');
      await t.run(300);
    }
    check((await t.state()).sheet === 'end', `idle: skipping did not reach the end (${(await t.state()).step})`);
    await t.done();
  },
  async masher(browser) {
    const t = await open(browser, { name: 'masher', width: 1280, height: 720, input: 'keys' });
    await t.start();
    let seed = 3;
    const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyF', 'KeyQ', 'KeyE', 'KeyH', 'Enter', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit8'];
    for (let i = 0; i < 120; i++) {
      const s = await t.state();
      if (s.sheet === 'end') break;
      if (s.screen !== 'combat') { check(false, `masher: fell out to ${s.screen}`); break; }
      // Carried on a step now and then, so that every table gets mashed.
      if (i % 15 === 14) {
        await t.press(s.sheet ? '.lesson-sheet button:has-text("Skip step")' : '.lesson-bar button:has-text("Skip step")');
        continue;
      }
      if (i % 5 === 0) await t.page.mouse.click(200 + rand(900), 200 + rand(450));
      else {
        const k = KEYS[rand(KEYS.length)];
        await t.page.keyboard.down(k);
        await t.run(60 + rand(300));
        await t.page.keyboard.up(k);
      }
      await t.run(60);
    }
    const s = await t.state();
    check(s.status === 'fighting' && s.hp > 0, `masher: ${JSON.stringify(s)}`);
    await t.shot('after');
    console.log(`masher: got as far as ${s.step}`);
    await t.done();
  },
  async disorder(browser) {
    const t = await open(browser, { name: 'disorder', width: 1280, height: 720, input: 'keys' });
    await t.start();
    // Throws cards and swaps them before being asked for either.
    await t.page.waitForTimeout(600);
    await t.press('.hand .hand-card', 1);
    await t.press('.hand .hand-card', 4);
    await t.play();
    await t.move(1, 0); await t.run(1500); await t.move(0, 0);
    await t.press('.hand .hand-card', 0);
    await t.discard();
    await paceUntil(t, 'walk', 4);
    for (let i = 0; i < 40 && (await t.state()).step === 'walk'; i++) {
      const now = await t.state();
      if (!now.spot) break;
      if (i === 3) await t.run(1500);
      await t.move((now.spot.x - now.x), (now.spot.y - now.y));
      await t.run(150);
      if (i % 3 === 0) { await t.move(0, 0); await t.run(1400); }
    }
    await t.move(0, 0);
    await t.run(1400);
    check((await t.state()).step !== 'walk', 'disorder: stuck on the walk');
    await paceUntil(t, 'gun');
    await t.run(1600);
    const s = await t.state();
    check(['draw', 'flush'].includes(s.step), `disorder: a pair thrown early should pass its step, at ${s.step}`);
    await t.done();
  },
  async leaver(browser) {
    // A run is left in a fight, then the tutorial is opened over it, left half way, and reloaded in the middle.
    const first = await open(browser, { name: 'leaver-seed', width: 390, height: 844, input: 'touch' });
    await first.page.evaluate(() => {
      const g = window.deadhand;
      g.startRun({ character: 'gunslinger', stake: 0, seed: 'kept' });
      g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id);
    });
    await first.run(1500);
    const storage = await first.page.evaluate(() => ({ ...localStorage }));
    await first.done();
    const t = await open(browser, { name: 'leaver', width: 390, height: 844, input: 'touch', storage });
    await t.shot('0-title');
    const before = await saved(t.page);
    await t.start();
    await t.move(1, -1); await t.run(1200); await t.move(0, 0);
    await t.press('.lesson-bar button:has-text("Skip step")');
    await paceUntil(t, 'gun');
    await t.run(1500);
    await t.page.keyboard.press('Escape');
    await t.run(200);
    check((await t.state()).paused, 'leaver: back did not pause');
    await t.shot('paused');
    await t.press('.pause button:has-text("Leave")');
    await t.run(300);
    check((await t.state()).screen === 'title', 'leaver: Leave did not go to the title');
    check(await saved(t.page) === before, 'leaver: storage changed by leaving');
    await t.start();
    await t.press('.lesson-bar button:has-text("Skip step")');
    await t.run(2000);
    await t.page.reload();
    await t.run(800);
    check(await saved(t.page) === before, 'leaver: storage changed by a reload half way');
    check((await t.state()).screen === 'title', 'leaver: reload did not come back to the title');
    await t.start();
    await t.press('.lesson-bar button:has-text("Leave")');
    await t.run(300);
    await t.page.waitForTimeout(600);
    await t.press('.screen-title .btn.primary');
    await t.run(500);
    const s = await t.state();
    check(s.screen === 'combat' && s.step === null, `leaver: could not continue the run (${s.screen})`);
    await t.done();
  },
};

(async () => {
  const browser = await chromium.launch();
  const wanted = only ? only.split(',') : Object.keys(RUNS);
  // A few tabs of the one browser side by side; JOBS=1 where the machine is busy.
  const queue = [...wanted];
  await Promise.all(Array.from({ length: Number(process.env.JOBS) || 3 }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const t0 = Date.now();
      try { await RUNS[name](browser); } catch (e) { check(false, `${name}: ${e.message.split('\n')[0]}`); }
      console.log(`${name} done in ${Math.round((Date.now() - t0) / 1000)}s`);
    }
  }));
  await browser.close();
  console.log(failures.length ? `${failures.length} FAILED` : 'all passed');
  process.exitCode = failures.length ? 1 : 0;
})();
