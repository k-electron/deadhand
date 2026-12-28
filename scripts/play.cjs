// Plays the first two fights from a fresh profile with real inputs, like someone who only knows what the hints say.
// Usage: node scripts/play.cjs [outDir] [url] [kbm|keys|touch-p|touch-l|pad]. The pad is a made-up
// Gamepad object: no physical controller is involved. On a build, the url needs ?debug=1.
const { chromium } = require('playwright');

const out = process.argv[2] || '.playtest/play';
const url = new URL(process.argv[3] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const mode = process.argv[4] || 'kbm';
const touch = mode.startsWith('touch');
const viewport = mode === 'touch-p' ? { width: 390, height: 844 } : mode === 'touch-l' ? { width: 844, height: 390 } : { width: 1280, height: 720 };
const LIMIT_MS = 6 * 60 * 1000;

const fakePad = () => {
  const pad = {
    index: 0, id: 'Fake pad (standard)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  window.__pad = pad;
  navigator.getGamepads = () => [pad];
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  if (mode === 'pad') await page.addInitScript(fakePad);
  // Software GL is the slowest thing here, so frames are only drawn for the screenshots.
  await page.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const draw = gl && gl.prototype[name];
        if (draw) gl.prototype[name] = function (...a) { if (!window.__nodraw) draw.apply(this, a); };
      }
    }
  });
  await page.goto(url.href);
  await page.waitForFunction(() => window.deadhand);

  const ev = (f, a) => page.evaluate(f, a);
  const screen = () => ev(() => window.deadhand.screen.value.id);
  const ready = () => page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
  const sleep = (ms) => page.waitForTimeout(ms);
  const shot = async (name) => {
    await ev(() => { window.__nodraw = false; });
    await sleep(120);
    await page.screenshot({ path: `${out}/${mode}-${name}.png` });
    await ev(() => { window.__nodraw = true; });
  };

  // ---- hands: each mode presses things its own way.
  const cdp = touch ? await context.newCDPSession(page) : null;
  const points = new Map();
  const finger = async (type, id, x, y) => {
    if (type === 'up') points.delete(id);
    else points.set(id, { id, x, y });
    const kind = type === 'down' ? 'touchStart' : points.size ? 'touchMove' : 'touchEnd';
    await cdp.send('Input.dispatchTouchEvent', { type: kind, touchPoints: [...points.values()] });
  };
  const padButton = async (i) => {
    for (const on of [true, false]) {
      await ev(([b, v]) => { window.__pad.buttons[b] = { pressed: v, value: v ? 1 : 0 }; }, [i, on]);
      await sleep(70);
    }
  };
  const centre = async (locator) => {
    const b = await locator.boundingBox();
    return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const tapOn = async (locator) => {
    const c = await centre(locator);
    if (!c) return;
    await finger('down', 2, c.x, c.y);
    await sleep(40);
    await finger('up', 2);
  };

  const held = new Set();
  // The thumb goes down on the ring the screen draws for it.
  let stickAt = null;
  async function move(x, y) {
    if (mode === 'pad') return ev(([mx, my]) => { window.__pad.axes[0] = mx; window.__pad.axes[1] = my; }, [x, y]);
    if (touch) {
      if (!x && !y) { if (points.has(1)) await finger('up', 1); return; }
      if (!points.has(1)) {
        stickAt = await centre(page.locator('.stick'));
        await finger('down', 1, stickAt.x, stickAt.y);
      }
      return finger('move', 1, stickAt.x + x * 52, stickAt.y + y * 52);
    }
    const want = new Set([x > 0.4 && 'd', x < -0.4 && 'a', y > 0.4 && 's', y < -0.4 && 'w'].filter(Boolean));
    for (const k of held) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
  }
  const press = {
    async best() {
      if (mode === 'pad') return padButton(2);
      if (touch) return tapOn(page.locator('.act.best'));
      return page.keyboard.press('e');
    },
    async play(aim) {
      if (mode === 'pad') return padButton(7);
      if (touch) return tapOn(page.locator('.act.play'));
      if (mode === 'keys') return page.keyboard.press('f');
      return page.mouse.click(aim.x, aim.y);
    },
    async dash() {
      if (mode === 'pad') return padButton(6);
      if (touch) return tapOn(page.locator('.act.dash'));
      return page.keyboard.press('Space');
    },
  };
  /** Choose a control on a menu the way this player would. */
  async function choose(locator) {
    await ready();
    if (touch) return locator.tap();
    if (mode === 'kbm') return locator.click();
    // Keys and pad: walk the focus with directions until it is on the control.
    const on = () => locator.evaluate((el) => el === document.activeElement);
    const route = [13, 13, 13, 13, 15, 15, 15, 12, 12, 12, 14, 14, 14, 13, 13, 13, 13, 13, 13];
    const arrow = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
    for (const b of route) {
      if (await on()) break;
      if (mode === 'pad') await padButton(b);
      else await page.keyboard.press(arrow[b]);
    }
    if (!(await on())) throw new Error(`could not reach ${await locator.getAttribute('aria-label')} by ${mode}`);
    if (mode === 'pad') return padButton(0);
    return page.keyboard.press('Enter');
  }

  const stats = { taps: 0, deadPlays: 0, menuSteps: [] };
  const state = () => ev(() => {
    const d = window.deadhand;
    const w = d.world;
    if (!w) return null;
    const p = w.player;
    let near = null;
    let dist = 1e9;
    for (const e of w.enemies) {
      if (e.dead || e.spawnT > 0) continue;
      const r = Math.hypot(e.x - p.x, e.y - p.y) - e.r;
      if (r < dist) { dist = r; near = { dx: e.x - p.x, dy: e.y - p.y }; }
    }
    const threats = w.bullets.filter((b) => !b.dead && Math.hypot(b.x - p.x, b.y - p.y) < 110).map((b) => ({ dx: b.x - p.x, dy: b.y - p.y }));
    return {
      px: p.x, py: p.y, hp: p.hp, aw: w.arena.w, ah: w.arena.h, near, dist, threats, cards: w.hand.cards.length,
      selected: w.hand.selected.length, played: w.run.stats.handsPlayed, time: w.time, real: w.realTime, kills: w.kills,
      status: w.status, hint: document.querySelector('.hint')?.textContent ?? '',
    };
  });

  await ready();
  await shot('00-title');
  await choose(page.getByRole('button', { name: 'Play', exact: true }));
  await page.waitForFunction(() => window.deadhand.screen.value.id === 'setup');
  await choose(page.getByRole('button', { name: 'Start run' }));
  await page.waitForFunction(() => window.deadhand.screen.value.id === 'map');
  await ready();
  await shot('01-map');
  await ev(() => { window.__nodraw = true; });

  const started = Date.now();
  const hints = new Set();
  let fights = 0;
  while (fights < 2 && Date.now() - started < LIMIT_MS) {
    const id = await screen();
    if (id === 'map') {
      const open = page.locator('button.node.open.k-fight').first();
      if (!(await open.count())) break;
      await choose(open);
      await page.waitForFunction(() => window.deadhand.screen.value.id === 'combat');
      await sleep(300);
      await shot(`fight${fights + 1}-start`);
      let lastThink = Date.now();
      let shown = false;
      let low = 6;
      while ((await screen()) === 'combat' && Date.now() - started < LIMIT_MS) {
        const s = await state();
        if (!s || s.status !== 'fighting') { await move(0, 0); await sleep(150); continue; }
        low = Math.min(low, s.hp);
        if (s.hint && !hints.has(s.hint)) { hints.add(s.hint); console.log('hint:', s.hint); }
        // Away from what is close, else round the middle of the room.
        const a = s.real * 1.4;
        let x = s.aw / 2 + Math.cos(a) * 300 - s.px;
        let y = s.ah / 2 + Math.sin(a) * 180 - s.py;
        let n = Math.hypot(x, y) || 1;
        x /= n; y /= n;
        for (const t of [...s.threats, ...(s.dist < 160 && s.near ? [s.near, s.near] : [])]) {
          n = Math.hypot(t.dx, t.dy) || 1;
          x -= (t.dx / n) * 1.5; y -= (t.dy / n) * 1.5;
        }
        n = Math.hypot(x, y) || 1;
        await move(x / n, y / n);
        if (s.dist < 45) await press.dash();
        if (Date.now() - lastThink > 2500 && s.cards >= 2 && s.near) {
          lastThink = Date.now();
          await move(0, 0);
          await press.best();
          await sleep(150);
          if (!shown && fights === 0) { shown = true; await shot('fight1-picked'); }
          const before = (await state())?.played;
          const scale = Math.min(viewport.width / 1280, viewport.height / 720);
          await press.play({ x: viewport.width / 2 + s.near.dx * scale, y: viewport.height / 2 + s.near.dy * scale });
          stats.taps++;
          await sleep(200);
          const after = await state();
          if (after && after.played === before) stats.deadPlays++;
        }
        await sleep(60);
      }
      await move(0, 0);
      fights++;
      const r = await ev(() => { const run = window.deadhand.run.value; return { hp: run?.hp, hands: run?.stats.handsPlayed }; });
      console.log(`fight ${fights}: ${await screen()}, hp ${r.hp} (lowest ${low}), hands played ${r.hands}`);
    } else if (id === 'reward') {
      await ready();
      await shot(`fight${fights}-reward`);
      await choose(page.locator('.offers .offer').first());
      await sleep(400);
    } else {
      break;
    }
  }
  console.log(JSON.stringify({ mode, fights, ...stats, finalScreen: await screen(), errors: errors.slice(0, 5) }));
  await browser.close();
  process.exitCode = errors.length || fights < 2 ? 1 : 0;
})().catch((e) => { console.error(String(e).split('\n').slice(0, 8).join('\n')); process.exit(1); });
