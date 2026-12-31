// Plays the practice table through real mouse and keys, real touches and a simulated pad, and plays it badly:
// doing nothing, mashing, out of order, clumsily, and leaving half way with a saved run waiting.
// Every frame the game draws is looked at too: the words must never go blank or wander or be printed over each other,
// no outline may blink, the ring must be round its enemy in the same frame, and the panel must stay off the player, the
// cards, the buttons and the stick.
// A picture is taken of each step. Time is Playwright's clock, so nothing depends on how fast the machine draws.
// Each run takes about a minute on a busy machine without a graphics card: name some to run it in parts.
// The time printed is game time plus what a slow reader takes over the words; with SLOW=1 the reading is played out.
// Usage: node scripts/tutorial.cjs <url> [outDir] [only,some,runs]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { deviceOnly, noPuter } = require('./device-only.cjs');

const [, , base, out = 'tutorial-shots', only] = process.argv;
fs.mkdirSync(out, { recursive: true });
const failures = [];
const check = (ok, what) => { if (!ok) { failures.push(what); console.log(`FAIL ${what}`); } };

/** Seconds a slow reader takes over words that have just appeared: a little over two words a second. */
const reading = (text) => (text ? 1 + text.split(/\s+/).length / 2.2 : 0);

/**
 * Runs in the page, after every frame the game draws: what would be painted is checked, and what is wrong is kept.
 * The panel's place is taken from where it is going, not where its slide has got to, which runs on the real clock.
 */
function watcher() {
  const seen = window.seen = { faults: new Map(), frames: 0, sizes: new Set(), places: new Set(), moves: 0 };
  window.presses = 0;
  for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, () => { window.presses++; }, true);
  const fault = (what) => { if (!seen.faults.has(what)) seen.faults.set(what, Math.round(performance.now() / 100) / 10); };
  let lit = new Set();
  const gone = new Map();
  const since = new Map();
  let at = null;
  let movedAt = -1e9;
  let table = null;
  /** How long, in milliseconds, `what` has now been so without a break. */
  const held = (what, so) => {
    if (!so) { since.delete(what); return 0; }
    if (!since.has(what)) since.set(what, performance.now());
    return performance.now() - since.get(what);
  };
  const PARTS = {
    sidearm: '.sidearm-hud', cards: '.hand-card, .draw-pile, .preview-slot, .act.play', vices: '.vice-strip',
    dash: '.dashes, .act.dash', discard: '.act.discard, .discard-counter', best: '.act.best',
  };
  const shows = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible' && +getComputedStyle(el).opacity > 0.05;
  const meet = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;

  // New words and old are never both to be seen: sampled through their fade the moment they are swapped.
  const opacity = (el) => +getComputedStyle(el).opacity;
  new MutationObserver((changes) => {
    for (const node of changes.flatMap((c) => [...c.addedNodes])) {
      const old = node.matches?.('.lesson-panel p > .is') && node.previousElementSibling;
      if (!old?.textContent) continue;
      const fades = [...old.getAnimations(), ...node.getAnimations()];
      for (let ms = 0; ms <= 240; ms += 20) {
        for (const a of fades) { a.pause(); a.currentTime = ms; }
        if (opacity(old) > 0.05 && opacity(node) > 0.05) fault(`two sentences printed over each other ("${old.textContent}")`);
      }
      for (const a of fades) { a.currentTime = 0; a.play(); }
    }
  }).observe(document, { childList: true, subtree: true });

  window.watch = () => {
    const g = window.deadhand;
    const lesson = g?.practice.peek();
    const hud = document.querySelector('.deadhand .hud.practice');
    if (!lesson || !hud || !g.world) { lit = new Set(); gone.clear(); since.clear(); at = null; table = null; return; }
    if (g.paused.peek()) return;
    // A new lesson is a new table: nothing is carried over from the last.
    if (table !== lesson) { table = lesson; lit = new Set(); gone.clear(); since.clear(); at = null; }
    const w = g.world;
    const now = performance.now();
    const view = lesson.view;
    const sheet = g.sheet.peek() !== null;
    const panel = hud.querySelector('.lesson-panel');
    const slot = panel?.parentElement.getBoundingClientRect();
    if (!panel || !slot) return fault('no panel');
    seen.frames++;

    for (const [part, selector] of Object.entries(PARTS)) {
      if (view.shown.includes(part)) continue;
      for (const el of hud.querySelectorAll(selector)) if (shows(el)) fault(`${part} shows before it is brought in (${view.step})`);
    }

    // ---- outlines
    const on = new Set([...document.querySelectorAll('.deadhand [data-hint=""]')].map((el) =>
      el.matches('.hand-card') ? `card ${el.dataset.card}` : el.matches('.coach-ring') ? `ring ${view.marks.foe}`
        : el.matches('.lesson-spot') ? 'spot' : el.matches('.act') ? ['play', 'best', 'discard', 'dash'].find((c) => el.classList.contains(c))
          : el.matches('.btn') ? el.textContent : el.classList[0]));
    for (const key of lit) if (!on.has(key)) gone.set(key, { at: now, presses: window.presses });
    for (const key of on) {
      const was = !lit.has(key) && gone.get(key);
      if (was && now - was.at < 1000 && was.presses === window.presses) fault(`outline on ${key.replace(/ \d+$/, '')} blinked (${view.step}, ${view.line})`);
    }
    lit = on;
    const marked = sheet ? [] : (view.marks.cards ?? []).map((i) => `card ${w.hand.cards[i]?.id}`);
    const cards = [...on].filter((k) => k.startsWith('card '));
    if (held('cards', marked.length !== cards.length || marked.some((k) => !on.has(k))) > 250) fault(`the outlined cards are not the ones asked for (${view.step}, ${view.line})`);

    if (sheet) { at = null; return; }

    for (const el of hud.querySelectorAll('.toasts li, .act .back')) if (/kills/.test(el.textContent)) fault(`told of kills that gave a discard back (${view.step})`);

    // ---- the panel
    const main = panel.querySelector('.lesson-main > .is')?.textContent ?? '';
    if (!main) fault(`the panel is blank (${view.step}, ${view.line})`);
    if (!shows(panel)) fault(`the panel is not to be seen (${view.step})`);
    const y = parseFloat(panel.style.translate.split(' ')[1] ?? '0') || 0;
    const to = { left: slot.left, right: slot.right, top: slot.top + y, bottom: slot.bottom + y };
    seen.sizes.add(`${panel.offsetWidth}x${panel.offsetHeight}`);
    seen.places.add(Math.round(slot.top + y));
    if (at !== null && y !== at) {
      seen.moves++;
      if (now - movedAt < 1000 && !hud.querySelector('.preview')) fault(`the panel went to and fro (${view.step})`);
      movedAt = now;
    }
    at = y;
    const box = panel.getBoundingClientRect();
    for (const el of panel.querySelectorAll('p > .is')) {
      const b = el.getBoundingClientRect();
      if (el.textContent && (b.top < box.top - 1 || b.bottom > box.bottom + 1 || b.left < box.left - 1 || b.right > box.right + 1)) fault(`words do not fit the panel: "${el.textContent}"`);
    }

    // ---- what it must not cover
    const pads = '.hand-card, .act, .sort button, .draw-pile, .lesson-bar .btn, .lesson-pips, .pause-button, .vitals-hud > *, .purse > *, .stick';
    for (const el of hud.querySelectorAll(pads)) {
      if (shows(el) && meet(to, el.getBoundingClientRect())) fault(`the panel covers ${el.className.split(' ').slice(0, 2).join('.')} (${view.step})`);
    }
    const sum = hud.querySelector('.preview');
    if (held('sum', !!sum && shows(sum) && meet(to, sum.getBoundingClientRect())) > 300) fault(`the panel covers the sum (${view.step})`);
    const screen = window.__lens?.toScreen;
    if (!screen) return fault('no way to find the player on screen');
    const zoom = Math.abs(screen(w.player.x + 100, w.player.y).x - screen(w.player.x, w.player.y).x) / 100;
    const under = (place, o) => { const c = screen(o.x, o.y); const r = o.r * zoom * 0.7; return meet(place, { left: c.x - r, right: c.x + r, top: c.y - r, bottom: c.y + r }); };
    const foe = w.enemies.find((e) => e.id === view.marks.foe && !e.dead);
    const ring = hud.querySelector('.coach-ring[data-hint=""]');
    if (ring && foe) {
      const b = ring.getBoundingClientRect();
      const c = screen(foe.x, foe.y);
      const off = Math.hypot((b.left + b.right) / 2 - c.x, (b.top + b.bottom) / 2 - c.y);
      if (off > 4) fault(`the ring is beside the enemy, not round it (${view.step})`);
    }
    // In its other place it never covers the player, drawn and all.
    const drawn = screen(w.player.x, w.player.y);
    const half = 30 * zoom;
    if (held('low', !!y && meet(to, { left: drawn.x - half, right: drawn.x + half, top: drawn.y - half, bottom: drawn.y + half })) > 500) fault(`the panel's other place covers the player (${view.step})`);
    const rank = (place) => (under(place, w.player) ? 2 : foe && under(place, foe) ? 1 : 0);
    // Staying is only wrong while the other place would hide less.
    if (y) seen.by = y;
    const dy = y ? 0 : seen.by;
    const there = dy === undefined ? 0 : rank({ ...to, top: slot.top + dy, bottom: slot.bottom + dy });
    const here = rank(to);
    // It waits a moment before it moves, so that it cannot flip to and fro.
    if (held('covered', here > there) > 1200) fault(`the panel stays over ${here === 2 ? 'the player' : 'the enemy the words mean'} (${view.step})`);
  };
}

async function open(browser, { name, width, height, input, storage }) {
  const touch = input === 'touch';
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  await noPuter(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // Where the table is on screen, for what the panel must not cover.
  await context.route(/assets\/index-.*\.js$/, async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace('={toScreen:null,blame:null}', '=window.__lens={toScreen:null,blame:null}');
    await route.fulfill({ response: res, body });
  });
  await page.clock.install({ time: new Date('2026-06-01T12:00:00Z') });
  await page.addInitScript(watcher);
  await page.addInitScript(({ seed, pad }) => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
        const draw = gl && gl.prototype[n];
        if (draw) gl.prototype[n] = function (...a) { if (!window.nodraw) draw.apply(this, a); };
      }
    }
    // Twenty-five frames a second of the faked clock: well under the game's longest step, and far less to draw.
    // What is checked is what Preact has finished with: a moment after each frame.
    window.requestAnimationFrame = (cb) => window.setTimeout(() => { cb(performance.now()); window.setTimeout(window.watch, 1); }, 40);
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
  // A phone's notch and home bar, where the screen has them.
  if (touch && width > 700 && width < 1000) await page.addStyleTag({ content: ':root, .deadhand { --safe-l: 62px !important; --safe-r: 62px !important; --safe-b: 21px !important; }' });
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
      step: l?.step ?? null, line: l?.view.line ?? null, result: l?.view.result ?? null, aside: l?.view.aside ?? null,
      nudge: l?.view.nudge ?? 0, spot: l?.view.spot ?? null, parts: l?.view.marks.parts ?? [],
      marked: (l?.view.marks.cards ?? []).map((i) => name(w.hand.cards[i])),
      said: [...document.querySelectorAll('.lesson-panel p > .is')].map((e) => e.textContent).filter(Boolean).join(' '),
      hp: w?.player.hp, maxHp: w?.player.maxHp, status: w?.status, x: w?.player.x, y: w?.player.y,
      die: w?.enemies.filter((e) => e.kind === 'die' && !e.dead).map((e) => Math.hypot(e.x - w.player.x, e.y - w.player.y))[0] ?? null,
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
  let HOME = null;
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
    await page.evaluate((n) => { window.pad.buttons[n] = { pressed: true, value: 1 }; window.presses++; }, i);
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
        // Where the game draws the resting stick: where a thumb goes first.
        HOME ??= await page.evaluate(() => { const b = document.querySelector('.stick').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; });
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
    else {
      // With a mouse a hand with an enemy to go at is thrown at it; the flush is asked for on its button.
      const ring = (await t.state()).step === 'flush' ? null : await page.locator('.coach-ring[data-hint=""]').boundingBox().catch(() => null);
      if (ring) await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height / 2);
      else await t.press('.act.play');
      await t.run(100);
    }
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
  /** Reads out what the watcher has found: before a reload, which would lose it, and at the end. */
  t.report = async () => {
    const seen = await page.evaluate(() => ({ ...window.seen, faults: [...window.seen.faults], sizes: [...window.seen.sizes], places: [...window.seen.places] }));
    for (const [what, when] of seen.faults) check(false, `${name}: ${what}, ${when}s in`);
    if (seen.frames) {
      console.log(`${name}: ${seen.frames} frames watched, panel ${seen.sizes} at y ${seen.places}, moved ${seen.moves} times`);
      check(seen.sizes.length === 1, `${name}: the panel changed size (${seen.sizes})`);
      check(seen.places.length <= 2, `${name}: the panel has more than its two places (${seen.places})`);
    }
  };
  t.done = async () => {
    check(!errors.length, `${name}: errors ${errors.slice(0, 3).join(' | ')}`);
    await t.report();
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

/** Whether the step has been passed and is saying what it showed. */
const passedNow = (s, step) => s.step === step && s.line === null && s.result === `${step}-done`;

async function paceUntil(t, step, seconds = 20) {
  for (let i = 0; i < seconds * 2; i++) {
    const s = await t.state();
    if (s.step !== step || s.sheet || passedNow(s, step)) break;
    await t.move(i % 2 ? -1 : 1, 0);
    await t.run(500);
  }
  await t.move(0, 0);
  await passed(t, step);
}

/** A passed step says what was done before the next begins: waits it out, as a reader would. */
async function passed(t, step) {
  if (!passedNow(await t.state(), step)) return;
  await readIt(t);
  for (let i = 0; i < 24 && (await t.state()).step === step; i++) await t.run(250);
}

const kings = (cards) => cards.filter((c) => c[0] === 'K').slice(0, 2);
const SPADES = ['QS', 'JS', '9S', '7S', '5S'];
const holds = (s, names) => names.every((n) => s.cards.includes(n));

/** Walks to and fro until the table is as a step needs it. */
async function gather(t, ready, what) {
  for (let i = 0; i < 40 && !ready(await t.state()); i++) {
    await t.move(i % 2 ? -1 : 1, 0);
    await t.run(500);
  }
  await t.move(0, 0);
  await t.run(300);
  check(ready(await t.state()), `${t.name}: ${what} never came`);
}

/** Picks what is outlined, as a learner does, until nothing more is asked for. */
async function follow(t) {
  for (let i = 0; i < 8; i++) {
    const s = await t.state();
    if (!s.marked.length || s.line === 'wrong' || s.line === 'extra') break;
    await t.pick(s.marked.slice(0, 1));
    await t.run(200);
  }
}

/** Waits for the hand to be dealt and its outlines to be up. */
const outlined = (t, what) => gather(t, (s) => s.marked.length > 0, what);

async function toTheRing(t) {
  for (let i = 0; i < 60; i++) {
    const now = await t.state();
    if (now.line !== 'walk' || !now.spot) break;
    await t.move(now.spot.x - now.x, now.spot.y - now.y);
    await t.run(150);
  }
  await t.move(0, 0);
}

/** Off the die's line, then walking while the gun does the rest. */
async function shootTheDie(t, picture = async () => {}) {
  let s = await t.state();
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
  return s;
}

/** Does what each step asks, reading first. */
async function playThrough(t, shots = true) {
  // Nothing but drawing may change what is left to draw, so it only ever goes down.
  let left = 52;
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
  check((await t.state()).cards.length === 0, `${t.name}: cards before they are taught`);
  await picture('1-walk');
  await readIt(t);
  await toTheRing(t);
  await t.run(200);
  await readIt(t);
  await picture('1b-here');
  for (let i = 0; i < 12 && !passedNow(await t.state(), 'walk'); i++) await t.run(250);
  check(passedNow(await t.state(), 'walk'), `${t.name}: not told that time stopped`);
  check((await t.state()).hp === (await t.state()).maxHp, `${t.name}: hurt on the way straight to the ring`);
  await picture('1c-stopped');
  await passed(t, 'walk');
  await is('gun');
  let s = await readIt(t);
  check(s.line === 'charge', `${t.name}: the die did not show its charge (${s.line})`);
  await picture('2-charge');
  s = await shootTheDie(t, picture);
  check(s.hp === s.maxHp, `${t.name}: the die hit someone who stepped off its line`);
  await picture('2c-gun');
  await paceUntil(t, 'gun');
  await t.run(500);
  await is('pair');
  await outlined(t, 'the kings');
  await readIt(t);
  await picture('3-pair');
  await follow(t);
  await t.run(300);
  s = await readIt(t);
  check(s.line === 'pair-play' && s.parts.includes('play'), `${t.name}: with both kings picked, not sent to Play (${s.line})`);
  await picture('3b-pair-picked');
  await t.play();
  await t.run(400);
  await readIt(t);
  await picture('3c-pair-flying');
  await paceUntil(t, 'pair');
  await t.run(300);
  if ((await t.state()).step === 'draw') {
    await readIt(t);
    await picture('4-draw');
    await paceUntil(t, 'draw');
    await t.run(500);
  }
  await is('vice');
  s = await t.state();
  check(s.sheet === 'vice', `${t.name}: no reward sheet`);
  await t.run(900);
  await picture('5-reward');
  await reads(t, await t.page.locator('.lesson-sheet').innerText());
  if (t.input === 'pad') await t.padButton(0);
  else await t.press('.lesson-sheet button:has-text("Take it")');
  await t.run(400);
  s = await t.state();
  check(s.sheet === null && s.step === 'vice', `${t.name}: reward not taken`);
  await outlined(t, 'kings for the vice');
  await readIt(t);
  await picture('5b-vice');
  await follow(t);
  await t.run(300);
  await readIt(t);
  await picture('5c-vice-picked');
  await t.play();
  await t.run(200);
  await paceUntil(t, 'vice');
  await t.run(400);
  await is('dash');
  await readIt(t);
  await picture('6-dash');
  await t.dash();
  await t.run(250);
  check(passedNow(await t.state(), 'dash'), `${t.name}: the first dash did not pass (${(await t.state()).line})`);
  await picture('6b-dashed');
  await passed(t, 'dash');
  await t.run(400);
  await is('swap');
  await outlined(t, 'what to swap');
  await readIt(t);
  await picture('7-swap');
  await follow(t);
  await t.run(300);
  s = await readIt(t);
  check(s.line === 'swap-press' && s.parts.includes('discard'), `${t.name}: not sent to Discard (${s.line})`);
  await picture('7b-swap-picked');
  await t.discard();
  await t.run(300);
  await readIt(t);
  await picture('7c-swapped');
  await paceUntil(t, 'swap');
  await t.run(400);
  await is('flush');
  await gather(t, (now) => now.line === 'flush' && holds(now, SPADES), 'the finale');
  await t.run(600);
  await readIt(t);
  await picture('8-flush');
  await t.pick(SPADES);
  await t.run(300);
  await readIt(t);
  await picture('8b-flush-picked');
  await t.play();
  await t.run(120);
  await picture('8c-flush-thrown');
  for (let i = 0; i < 20 && !passedNow(await t.state(), 'flush'); i++) await t.run(250);
  await picture('8d-flush-done');
  await passed(t, 'flush');
  await t.run(400);
  s = await t.state();
  check(s.sheet === 'end', `${t.name}: did not reach the last card (${s.step})`);
  await t.run(900);
  await picture('9-end');
  await reads(t, await t.page.locator('.lesson-sheet').innerText());
  check(s.hp >= s.maxHp - 1 && s.status === 'fighting', `${t.name}: hurt for good`);
}

/** Every saved byte but the list of things explained. */
const saved = (page) => page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => k !== 'deadhand.learned').sort().map((k) => [k, localStorage.getItem(k)])));

/** Seconds a hesitant player adds, on top of reading, before acting on words that are new to them. */
const HESITATES = 4;

const skipTo = async (t, step) => {
  await t.start();
  for (let i = 0; i < 9 && (await t.state()).step !== step; i++) {
    const now = await t.state();
    await t.press(now.sheet ? '.lesson-sheet button:has-text("Skip step")' : '.lesson-bar button:has-text("Skip step")');
    await t.run(200);
  }
};

/** One press of Dash, and whether that was enough. */
async function oneDash(t, how) {
  await t.dash();
  await t.run(300);
  const s = await t.state();
  check(passedNow(s, 'dash') && s.hp === s.maxHp, `${t.name}: dashing ${how} did not get through (${s.line}, ${s.hp} of ${s.maxHp})`);
}

/** The vice taken and tried on, as quickly as it can be. */
async function viceStep(t) {
  // A sheet takes no press the moment it opens: a press still on its way from the fight must not answer it.
  await t.run(900);
  if ((await t.state()).sheet === 'vice') await t.press('.lesson-sheet button:has-text("Take it")');
  await outlined(t, 'kings for the vice');
  await follow(t);
  await t.run(300);
  await t.play();
  await t.run(200);
  await paceUntil(t, 'vice');
  await t.run(400);
}

/** A run that has been played before: the title offers the lesson again, and Play for real the choice of a run. */
const FINISHED_A_RUN = { 'deadhand.meta': JSON.stringify({ version: 3, runs: 5, tutorialDone: true }) };

/** A run left in a fight: what is saved of it. */
async function savedRun(browser) {
  const t = await open(browser, { name: 'leaver-seed', width: 844, height: 390, input: 'touch' });
  await t.page.evaluate(() => {
    const g = window.deadhand;
    g.startRun({ character: 'gunslinger', stake: 0, seed: 'kept' });
    g.chooseNode(g.run.value.map.nodes.find((n) => n.row === 0).id);
  });
  await t.run(1500);
  const storage = await t.page.evaluate(() => ({ ...localStorage }));
  await t.done();
  return storage;
}

/** A newcomer's whole lesson on one screen, ending back at the title with nothing else saved. */
async function whole(browser, device, { leave = true } = {}) {
  const t = await open(browser, device);
  await t.shot('0-title');
  const before = await saved(t.page);
  await playThrough(t);
  console.log(`${t.name}: ${took(t)}`);
  if (!leave) return t;
  // Settings and the like written by the title itself are not the tutorial's; nothing else may change.
  await t.press('.lesson-sheet button:has-text("Back to title")');
  await t.run(400);
  check((await t.state()).screen === 'title', `${t.name}: not back at the title`);
  check(await saved(t.page) === before, `${t.name}: storage changed ${await saved(t.page)} from ${before}`);
  const learned = await t.page.evaluate(() => localStorage.getItem('deadhand.learned') ?? '');
  check(learned.includes('tutorial:done') && learned.includes(':x:dash') && !learned.includes(':x:boss'), `${t.name}: learned ${learned}`);
  await t.shot('z-title-after');
  await t.done();
  return t;
}

const RUNS = {
  desktop: (browser) => whole(browser, { name: 'desktop', width: 1280, height: 720, input: 'keys' }),
  laptop: (browser) => whole(browser, { name: 'laptop', width: 1024, height: 640, input: 'keys' }),
  phone: (browser) => whole(browser, { name: 'phone', width: 956, height: 440, input: 'touch' }),
  small: (browser) => whole(browser, { name: 'small', width: 667, height: 375, input: 'touch' }),
  tablet: (browser) => whole(browser, { name: 'tablet', width: 1133, height: 744, input: 'touch' }),
  async pad(browser) {
    const t = await whole(browser, { name: 'pad', width: 1280, height: 720, input: 'pad' }, { leave: false });
    await t.padButton(13);
    await t.done();
  },
  // What "Play for real" does: a newcomer goes straight to a map, with no note opened by a mouse that only rests;
  // someone who has finished a run chooses one; someone with a run saved goes back into it.
  async handover(browser) {
    // A note waits for a mouse that moves: a word that merely appears under a resting one says nothing.
    {
      const t = await open(browser, { name: 'resting', width: 1280, height: 720, input: 'keys' });
      /** To the reward sheet by no press of the mouse, so that where it is left is up to us. */
      const toSheet = async () => {
        for (let i = 0; i < 6 && (await t.state()).sheet !== 'vice'; i++) {
          await t.page.evaluate(() => window.deadhand.skipStep());
          await t.run(200);
        }
        // Its way in is a CSS animation, on the real clock.
        await t.page.waitForTimeout(1000);
        await t.run(900);
      };
      const word = () => t.page.locator('.lesson-sheet .offer [data-term]').first().boundingBox();
      await t.start();
      await toSheet();
      const first = await word();
      // The card with the word on it lifts under a mouse, by ten pixels: aim where the word is then.
      const at = { x: first.x + first.width / 2, y: first.y + first.height / 2 - 10 };
      await t.press('.lesson-sheet button:has-text("Leave")');
      await t.run(300);
      await t.page.waitForTimeout(600);
      await t.start();
      await t.page.mouse.move(at.x, at.y);
      await t.run(300);
      await toSheet();
      const second = await word();
      check(Math.abs(second.y + 10 - first.y) < 4 && Math.abs(second.x - first.x) < 4, `resting: the word is not under the mouse (${JSON.stringify([first, second])})`);
      check(await t.page.locator('.tip').count() === 0, 'resting: a note opened under a mouse that had not moved');
      await t.page.mouse.move(at.x + 2, at.y);
      await t.run(900);
      check(await t.page.locator('.tip').count() === 1, 'resting: the word did not explain itself to a mouse that moved on it');
      await t.done();
    }
    const who = [
      ['newcomer', undefined, 'map'],
      ['finished', FINISHED_A_RUN, 'setup'],
      ['saved', await savedRun(browser), 'combat'],
    ];
    for (const [name, storage, screen] of who) {
      const t = await open(browser, { name: `handover-${name}`, width: 1280, height: 720, input: 'keys', storage });
      await skipTo(t, 'end');
      await t.run(1200);
      await t.press('.lesson-sheet button:has-text("Play for real")');
      await t.run(1500);
      // Where the build has cloud save, a newcomer is asked about it before the first run.
      if (await deviceOnly(t.page, t.press)) await t.run(1500);
      const s = await t.state();
      check(s.screen === screen && s.step === null, `${t.name}: play for real led to ${s.screen}, not ${screen}`);
      check(await t.page.locator('.tip').count() === 0, `${t.name}: a note opened by itself under the resting mouse`);
      await t.shot('after');
      if (name === 'newcomer') {
        const run = await t.page.evaluate(() => { const r = window.deadhand.run.value; return r && [r.character, r.stake, r.sidearm ?? 'peacemaker']; });
        check(run && run[0] === 'gunslinger' && run[1] === 0, `${t.name}: not the usual first run (${run})`);
      }
      await t.done();
    }
  },
  // Does everything badly: will not stop, stands in the charge, walks the wrong way, picks the wrong card, dashes by
  // a wall before reading a word, and waits to be helped through the finale.
  async clumsy(browser) {
    const t = await open(browser, { name: 'clumsy', width: 844, height: 390, input: 'touch' });
    await t.start();
    const say = async () => {
      const s = await t.state();
      if (s.said && s.said !== t.said) {
        t.said = s.said;
        t.unread += reading(s.said) + HESITATES;
      }
      return t.state();
    };
    // Walks past the ring and back, never stopping.
    for (let i = 0; i < 30; i++) {
      const now = await say();
      const to = now.spot ?? { x: now.x, y: now.y };
      await t.move(to.x + (i % 10 < 5 ? 0 : -90) - now.x || 1, to.y + (i % 10 < 5 ? 0 : 90) - now.y);
      await t.run(200);
    }
    check((await t.state()).step === 'walk', 'clumsy: passed the walk without ever stopping');
    await toTheRing(t);
    await t.run(2200);
    await say();
    await t.shot('1-stopped');
    for (let i = 0; i < 24 && (await t.state()).step === 'walk'; i++) await t.run(250);
    // Stands in the line until hit, then wanders down and left, under the thumb and into the wall.
    await say();
    for (let i = 0; i < 16 && (await t.state()).line === 'charge'; i++) await t.run(300);
    await t.shot('2-hit');
    for (let i = 0; i < 40 && (await t.state()).line === 'charge'; i++) {
      await t.move(i % 2 ? -1 : 1, 0);
      await t.run(300);
    }
    let far = 0;
    let charged = 0;
    for (let gun = 0; gun < 40 && (await t.state()).step === 'gun'; gun++) {
      await say();
      await t.move(gun < 20 ? -1 : 1, gun < 20 ? 1 : 0.2);
      await t.run(400);
      const now = await t.state();
      if (gun === 3) await t.shot('3-gun');
      // Once it has charged and had a moment to come back: before then it is crossing the table.
      if (now.line?.startsWith('gun') && charged++ > 1 && now.die !== null) far = Math.max(far, now.die);
    }
    await t.move(0, 0);
    check(far < 220, `clumsy: the die got ${Math.round(far)} away`);
    await passed(t, 'gun');
    check((await t.state()).step === 'pair', `clumsy: stuck on the die (${(await t.state()).step})`);
    // A wrong card first, then taken back.
    await outlined(t, 'the kings');
    const other = (await t.state()).cards.find((c) => c[0] !== 'K');
    await t.pick([other]);
    await t.run(300);
    check((await t.state()).line === 'wrong', `clumsy: a wrong card went unsaid (${(await t.state()).line})`);
    await say();
    await t.shot('4-wrong');
    await t.press('.hand .hand-card', (await t.state()).cards.indexOf(other));
    await t.run(300);
    await follow(t);
    await t.run(300);
    await say();
    await t.play();
    await t.run(300);
    await paceUntil(t, 'pair');
    if ((await t.state()).step === 'draw') await paceUntil(t, 'draw');
    await t.run(500);
    check((await t.state()).sheet === 'vice', `clumsy: no reward (${(await t.state()).step})`);
    await say();
    await t.shot('5-reward');
    t.unread += reading(await t.page.locator('.lesson-sheet').innerText()) + HESITATES;
    // Tries a dotted word first: it explains itself and takes nothing.
    await t.press('.lesson-sheet .offer [data-term]:visible');
    await t.run(400);
    check((await t.state()).sheet === 'vice' && await t.page.locator('.tip').count() > 0, 'clumsy: a dotted word did not just explain itself');
    await t.shot('6-word');
    await t.press('.lesson-sheet > p:visible');
    await viceStep(t);
    // Too soon: Dash is pressed before a word of the step has been read.
    check((await t.state()).step === 'dash', `clumsy: not at the dash (${(await t.state()).step})`);
    await t.shot('7-ring');
    await oneDash(t, 'at once');
    await passed(t, 'dash');
    await outlined(t, 'what to swap');
    await say();
    await follow(t);
    await t.run(300);
    await t.discard();
    await t.run(300);
    await paceUntil(t, 'swap');
    await gather(t, (now) => now.line === 'flush' && holds(now, SPADES), 'the finale');
    await say();
    // Does nothing until helped.
    await t.run(16000);
    await outlined(t, 'help with the flush');
    check((await t.state()).line === 'flush-help', `clumsy: no help with the flush (${(await t.state()).line})`);
    await say();
    await t.shot('8-helped');
    await follow(t);
    await t.run(300);
    await t.play();
    await t.run(200);
    for (let i = 0; i < 24 && !(await t.state()).sheet; i++) await t.run(250);
    check((await t.state()).sheet === 'end', `clumsy: did not reach the last card (${(await t.state()).step})`);
    t.unread += reading(await t.page.locator('.lesson-sheet').innerText()) + HESITATES;
    console.log(`clumsy: ${Math.round(t.elapsed / 1000 + t.unread)}s with ${HESITATES}s of hesitation at every new line`);
    await t.run(1200);
    await t.press('.lesson-sheet button:has-text("Back to title")');
    await t.run(400);
    // The dash step again, each other clumsy way: walked into a wall first, still walking, and after a long wait.
    for (const [how, x, y, ms] of [['after walking into a wall', -1, 0, 4000], ['still walking', 1, 1, 1500], ['after a long wait', 0, 0, 9000]]) {
      await t.page.waitForTimeout(600);
      await skipTo(t, 'dash');
      await t.move(x, y);
      await t.run(ms);
      if (how !== 'still walking') await t.move(0, 0);
      await oneDash(t, how);
      await t.move(0, 0);
      await t.press('.lesson-bar button:has-text("Leave")');
      await t.run(300);
    }
    await t.done();
  },
  async idle(browser) {
    const t = await open(browser, { name: 'idle', width: 844, height: 390, input: 'touch' });
    await t.start();
    await t.run(42000);
    const s = await t.state();
    check(s.step === 'walk' && s.hp === s.maxHp && s.nudge === 2, `idle: ${JSON.stringify(s)}`);
    check(/Skip step/.test(s.said), `idle: never told how to move on (${s.said})`);
    await t.shot('waited');
    // Skip everything, one press at a time, standing still throughout.
    for (let i = 0; i < 8; i++) {
      const now = await t.state();
      if (now.step === 'flush') break;
      if (now.sheet === 'vice') await t.press('.lesson-sheet button:has-text("Skip step")');
      else await t.press('.lesson-bar button:has-text("Skip step")');
      await t.run(300);
    }
    // The finale left alone: first the cards are outlined, later Pick best is brought in.
    await gather(t, (now) => now.line === 'flush' && holds(now, SPADES), 'the finale');
    await t.run(16000);
    check((await t.state()).line === 'flush-help', `idle: no help with the flush (${(await t.state()).line})`);
    await t.shot('flush-help');
    await t.run(26000);
    let now = await t.state();
    check(now.line === 'flush-best' && now.parts.includes('best'), `idle: Pick best never offered (${now.line})`);
    await t.shot('flush-best');
    await t.press('.act.best');
    await t.run(300);
    await t.play();
    await t.run(300);
    for (let i = 0; i < 24 && !(await t.state()).sheet; i++) await t.run(250);
    check((await t.state()).sheet === 'end', `idle: did not reach the end (${(await t.state()).step})`);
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
    await t.page.waitForTimeout(600);
    // Presses for cards, a swap and a dash before any has been brought in: nothing answers.
    for (const key of ['Digit1', 'Digit2', 'KeyE', 'KeyF', 'KeyQ', 'Space', 'KeyF']) {
      await t.page.keyboard.press(key);
      await t.run(150);
    }
    await t.page.mouse.click(640, 620);
    await t.run(200);
    let s = await t.state();
    check(s.step === 'walk' && s.cards.length === 0 && s.hp === s.maxHp, `disorder: the early presses did something (${s.step}, ${s.cards.length} cards)`);
    await toTheRing(t);
    for (let i = 0; i < 16 && (await t.state()).step === 'walk'; i++) await t.run(300);
    check((await t.state()).step === 'gun', 'disorder: stuck on the walk');
    await shootTheDie(t);
    await paceUntil(t, 'gun');
    // One card where two are asked for.
    await outlined(t, 'the kings');
    await t.press('.hand .hand-card', (await t.state()).cards.findIndex((c) => c[0] === 'K'));
    await t.run(200);
    await t.press('.act.play');
    await t.run(400);
    check((await t.state()).line === 'pair-single', `disorder: one card thrown went unsaid (${(await t.state()).line})`);
    await t.shot('1-single');
    await gather(t, (now) => kings(now.cards).length === 2 && now.marked.length > 0, 'another king');
    await follow(t);
    await t.run(200);
    await t.play();
    await t.run(300);
    await paceUntil(t, 'pair');
    if ((await t.state()).step === 'draw') await paceUntil(t, 'draw');
    await t.run(500);
    await viceStep(t);
    await oneDash(t, 'as it comes');
    await passed(t, 'dash');
    // At the swap a spade is picked, and then a hand is thrown where it should be swapped.
    await outlined(t, 'what to swap');
    const spade = (await t.state()).cards.find((c) => c[1] === 'S');
    await t.pick([spade]);
    await t.run(200);
    check((await t.state()).line === 'wrong', `disorder: a picked spade went unsaid (${(await t.state()).line})`);
    await t.press('.hand .hand-card', (await t.state()).cards.indexOf(spade));
    await t.run(200);
    await t.pick((await t.state()).marked.slice(0, 1));
    await t.run(200);
    await t.press('.act.play');
    await t.run(400);
    check(['swap-threw', 'swap', 'redraw'].includes((await t.state()).line), `disorder: thrown, not swapped (${(await t.state()).line})`);
    await t.shot('2-threw');
    await gather(t, (now) => now.marked.length > 0, 'something to swap');
    await follow(t);
    await t.run(200);
    await t.discard();
    await t.run(300);
    await paceUntil(t, 'swap');
    await gather(t, (now) => now.line === 'flush' && holds(now, SPADES), 'the finale');
    // Something that is no flush first.
    await t.pick([(await t.state()).cards.find((c) => c[1] !== 'S')]);
    await t.run(200);
    await t.press('.act.play');
    await t.run(400);
    check((await t.state()).line === 'flush-again', `disorder: a miss at the finale went unsaid (${(await t.state()).line})`);
    await t.shot('3-miss');
    await gather(t, (now) => holds(now, SPADES), 'the flush');
    await t.pick(SPADES);
    await t.run(200);
    await t.press('.act.play');
    await t.run(300);
    for (let i = 0; i < 24 && !(await t.state()).sheet; i++) await t.run(250);
    check((await t.state()).sheet === 'end', `disorder: did not reach the end (${(await t.state()).step})`);
    await t.done();
  },
  async leaver(browser) {
    // A run is left in a fight, then the tutorial is opened over it, left half way, and reloaded in the middle.
    const storage = await savedRun(browser);
    const t = await open(browser, { name: 'leaver', width: 844, height: 390, input: 'touch', storage });
    await t.shot('0-title');
    const before = await saved(t.page);
    await t.start();
    await t.move(1, -1); await t.run(1200); await t.move(0, 0);
    await t.press('.lesson-bar button:has-text("Skip step")');
    await t.run(2500);
    await t.page.keyboard.press('Escape');
    await t.run(200);
    check((await t.state()).paused, 'leaver: back did not pause');
    await t.shot('paused');
    await t.press('.pause button:has-text("Leave")');
    await t.run(300);
    check((await t.state()).screen === 'title', 'leaver: Leave did not go to the title');
    check(await saved(t.page) === before, 'leaver: storage changed by leaving');
    await t.page.waitForTimeout(600);
    await t.start();
    await t.press('.lesson-bar button:has-text("Skip step")');
    await t.run(2000);
    await t.report();
    await t.page.reload();
    await t.page.clock.runFor(400);
    await t.page.waitForFunction(() => window.deadhand, null, { polling: 50 });
    await t.page.evaluate(() => { window.nodraw = true; });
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
