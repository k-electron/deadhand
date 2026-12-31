// Plays the first two fights from a fresh profile with real inputs, like someone who only knows what the hints say.
// Usage: node scripts/play.cjs [outDir] [url] [kbm|keys|touch-p|touch-l|pad]. The pad is a made-up
// Gamepad object: no physical controller is involved. On a build, the url needs ?debug=1.
// node scripts/play.cjs [outDir] [url] [act-p|act-l|act-s] [seed] plays a whole first act by touch alone (act-s is a
// 360x640 phone). The bot reads the world through ?debug to decide; every action is a finger on the glass.
const { chromium } = require('playwright');
const { deviceOnly, noPuter } = require('./device-only.cjs');

const out = process.argv[2] || '.playtest/play';
const url = new URL(process.argv[3] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const mode = process.argv[4] || 'kbm';
const whole = mode.startsWith('act');
const touch = mode.startsWith('touch') || whole;
const viewport = mode === 'touch-p' || mode === 'act-p' ? { width: 1133, height: 744 } : mode === 'touch-l' || mode === 'act-l' ? { width: 844, height: 390 }
  : mode === 'act-s' ? { width: 640, height: 360 } : { width: 1280, height: 720 };
const seed = process.argv[5] || '';
const LIMIT_MS = (whole ? 25 : 6) * 60 * 1000;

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
  await noPuter(context);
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
  // A notch and a home bar, as on the phones these shapes belong to.
  if (mode === 'act-p') await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34 } }).catch(() => {});
  if (mode === 'act-l') await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, bottom: 21 } }).catch(() => {});
  const points = new Map();
  const finger = async (type, id, x, y) => {
    // A touchEnd naming a point lifts that finger alone; leaving it out of a touchMove does not.
    if (type === 'up') {
      const gone = points.get(id);
      points.delete(id);
      return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [gone] });
    }
    points.set(id, { id, x, y });
    await cdp.send('Input.dispatchTouchEvent', { type: type === 'down' ? 'touchStart' : 'touchMove', touchPoints: [...points.values()] });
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
  /** Everything from the map to the end of the first act, by finger. */
  async function firstAct() {
    const report = { cleared: false, rooms: [], throws: 0, lostThrows: 0, aimed: 0, lostAimed: 0, dashes: 0, lostDashes: 0, discards: 0, stuck: [], minutes: 0 };
    const began = Date.now();
    const look = () => ev(() => {
      const w = window.deadhand.world;
      if (!w) return null;
      const p = w.player;
      return {
        status: w.status, x: p.x, y: p.y, speed: p.stats.moveSpeed, hp: p.hp, dashT: p.dashT, charges: p.dashCharges, invuln: p.invuln,
        aw: w.arena.w, ah: w.arena.h, real: w.realTime, cards: w.hand.cards.length, selected: w.hand.selected.length,
        preview: w.hand.preview && w.hand.preview.type, discards: w.hand.discardsLeft, played: w.run.stats.handsPlayed,
        obstacles: w.obstacles.filter((o) => !o.dead).map((o) => [o.x, o.y, o.r]),
        enemies: w.enemies.filter((e) => !e.dead).map((e) => [e.x - p.x, e.y - p.y, e.r, e.boss ? 1 : 0, e.state, e.spawnT > 0 ? 1 : 0]),
        bullets: w.bullets.filter((b) => !b.dead && Math.hypot(b.x - p.x, b.y - p.y) < 320).map((b) => [b.x - p.x, b.y - p.y, b.vx, b.vy, b.r]),
        zones: w.effects.filter((f) => !f.dead && f.damage === 0 && f.data.hostile).map((f) => [f.x - p.x, f.y - p.y, f.r]),
        pickups: w.pickups.filter((k) => !k.dead && k.kind === 'heart').map((k) => [k.x - p.x, k.y - p.y]),
      };
    });
    /** The best of sixteen ways to be in a moment, or staying put. */
    function steer(s) {
      let best = [0, 0];
      let bestCost = Infinity;
      const boss = s.enemies.find((e) => e[3]);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const vx = Math.cos(a), vy = Math.sin(a);
        let cost = 0;
        for (const t of [0.12, 0.3, 0.55]) {
          const px = vx * s.speed * t, py = vy * s.speed * t;
          for (const [bx, by, bvx, bvy, r] of s.bullets) {
            const d = Math.hypot(bx + bvx * t - px, by + bvy * t - py) - r;
            if (d < 46) cost += (46 - d) * 12;
          }
          for (const [ex, ey, r, big, st] of s.enemies) {
            const d = Math.hypot(ex - px, ey - py) - r;
            const room = (big ? 150 : 90) + (st === 'windup' ? 60 : 0);
            if (d < room) cost += (room - d) * (st === 'lunge' || st === 'dash' ? 4 : 1);
          }
          const x = s.x + px, y = s.y + py;
          const wall = Math.min(x, y, s.aw - x, s.ah - y);
          if (wall < 110) cost += (110 - wall) * 1.5;
          for (const [ox, oy, r] of s.obstacles) if (Math.hypot(ox - x, oy - y) < r + 20) cost += 60;
          for (const [zx, zy, r] of s.zones) if (Math.hypot(zx - px, zy - py) < r + 20) cost += 120;
        }
        // Otherwise keep circling the middle, at a range the gun reaches.
        const turn = s.real * 0.9;
        const gx = s.aw / 2 + Math.cos(turn) * 300 - s.x, gy = s.ah / 2 + Math.sin(turn) * 190 - s.y;
        cost -= ((vx * gx + vy * gy) / (Math.hypot(gx, gy) || 1)) * 30;
        if (boss) cost += Math.abs(Math.hypot(boss[0] - vx * 90, boss[1] - vy * 90) - 320) * 0.05;
        for (const [hx, hy] of s.pickups) if (s.hp < 5) cost -= ((vx * hx + vy * hy) / (Math.hypot(hx, hy) || 1)) * 40;
        if (cost < bestCost) { bestCost = cost; best = [vx, vy]; }
      }
      return best;
    }
    const rest = {};
    const spot = async (name) => {
      if (!rest[name]) rest[name] = await centre(page.locator(`.act.${name}`));
      return rest[name];
    };
    const thumb = async (name) => { const c = await spot(name); await finger('down', 2, c.x, c.y); await sleep(30); await finger('up', 2); };
    async function fight(label) {
      delete rest.best; delete rest.play; delete rest.dash; delete rest.discard;
      // The left thumb goes down a third of the way up the open table and stays there.
      const anchor = viewport.width > viewport.height ? { x: 150, y: viewport.height - 170 } : { x: 95, y: viewport.height - 330 };
      await finger('down', 1, anchor.x, anchor.y);
      let lastThink = 0, lastDash = 0, throws = 0, shotIn = false, lastHp = 0;
      const room = { label, hits: 0, seconds: 0, hp: 0 };
      const t0 = Date.now();
      while ((await screen()) === 'combat' && Date.now() - began < LIMIT_MS) {
        const s = await look();
        if (!s || s.status !== 'fighting') { await sleep(150); continue; }
        if (lastHp && s.hp < lastHp) room.hits += lastHp - s.hp;
        lastHp = s.hp;
        if (await ev(() => window.deadhand.paused.value)) { report.stuck.push(`${label}: paused by itself`); await tapOn(page.locator('.pause .btn.primary')); }
        const [x, y] = steer(s);
        await finger('move', 1, anchor.x + x * 52, anchor.y + y * 52);
        const crowding = s.bullets.some(([bx, by]) => Math.hypot(bx, by) < 45) || s.enemies.some(([ex, ey, r, , st]) => Math.hypot(ex, ey) - r < 40 || ((st === 'lunge' || st === 'dash') && Math.hypot(ex, ey) < 130));
        if (crowding && s.charges > 0 && s.invuln <= 0 && Date.now() - lastDash > 500) {
          lastDash = Date.now();
          await thumb('dash');
          await sleep(60);
          const after = await look();
          report.dashes++;
          if (after && after.status === 'fighting' && after.charges >= s.charges && after.dashT <= 0) report.lostDashes++;
        }
        const live = s.enemies.filter((e) => !e[5]);
        if (Date.now() - lastThink > 900 && s.cards >= 5 && live.length) {
          lastThink = Date.now();
          if (!s.selected) await thumb('best');
          await sleep(60);
          let now = await look();
          if (!now || now.status !== 'fighting') continue;
          if (now.preview === 'high' && now.discards > 0 && now.cards >= 7 && live.length > 1 && !live.some((e) => e[3])) {
            await thumb('discard');
            report.discards++;
          } else if (now.selected) {
            throws++;
            const b = await spot('play');
            // Every third throw is aimed by dragging from Play, at whatever is nearest.
            if (throws % 3 === 0) {
              const [ex, ey] = live.reduce((p, q) => (Math.hypot(q[0], q[1]) < Math.hypot(p[0], p[1]) ? q : p));
              const len = Math.hypot(ex, ey) || 1;
              await finger('down', 2, b.x, b.y);
              await finger('move', 2, b.x + (ex / len) * 70, b.y + (ey / len) * 70);
              await sleep(60);
              await finger('up', 2);
              report.aimed++;
            } else await thumb('play');
            await sleep(250);
            const after = await look();
            report.throws++;
            if (after && after.status === 'fighting' && after.played === now.played) { report.lostThrows++; if (throws % 3 === 0) report.lostAimed++; }
          }
        }
        if (!shotIn && Date.now() - t0 > 6000) { shotIn = true; await shot(`${label}-fight`); }
        if (Date.now() - t0 > 6 * 60 * 1000) { report.stuck.push(`${label}: fight over six minutes`); break; }
        await sleep(30);
      }
      await finger('up', 1);
      room.seconds = Math.round((Date.now() - t0) / 1000);
      room.hp = await ev(() => window.deadhand.run.value?.hp);
      report.rooms.push(room);
      console.log(JSON.stringify(room));
    }
    let lastScreen = '', same = 0, n = 0;
    while (Date.now() - began < LIMIT_MS) {
      await ready();
      const id = await screen();
      const run = await ev(() => { const r = window.deadhand.run.value; return r && { act: r.act, hp: r.hp, max: r.maxHp, gold: r.gold }; });
      if (run && run.act > 1) { report.cleared = true; await shot('act2-map'); break; }
      if (id === 'end') { await shot('end'); break; }
      same = id === lastScreen ? same + 1 : 0;
      lastScreen = id;
      if (same > 8) { report.stuck.push(`${id}: no way on`); await shot(`stuck-${id}`); break; }
      const layered = page.locator('.layer:not([inert]) .modal');
      if (await layered.count()) {
        if (await page.locator('.modal.pick').count()) {
          await page.locator('.modal.pick .card-button').first().tap();
          await page.locator('.pick-foot button').last().tap();
        } else await page.locator('.modal button').first().tap();
        await sleep(300);
      } else if (id === 'map') {
        const open = page.locator('button.node.open');
        // A room with an objective (a tag under it) asks for more than this bot knows how to do.
        const kinds = await open.evaluateAll((els) => els.map((e) => `${(e.className.match(/k-(\w+)/) || [])[1]}${e.querySelector('em') ? '+goal' : ''}`));
        const order = run.hp < run.max ? ['rest', 'treasure', 'shop', 'event', 'fight', 'fight+goal', 'elite', 'boss'] : ['treasure', 'fight', 'shop', 'event', 'rest', 'fight+goal', 'elite', 'boss'];
        const kind = order.find((k) => kinds.includes(k));
        n++;
        if (n === 1) await shot('map');
        await open.nth(kinds.indexOf(kind)).tap();
        await sleep(500);
      } else if (id === 'combat') {
        const kind = await ev(() => window.deadhand.world?.kind);
        await fight(`${String(n).padStart(2, '0')}-${kind}`);
      } else {
        await shot(`${String(n).padStart(2, '0')}-${id}`);
        const go = id === 'reward' ? page.locator('.offers .offer:not([aria-disabled="true"])').first()
          : id === 'shop' ? page.locator('button.leave')
          : page.locator('.choices .choice:not([aria-disabled])').first();
        const on = page.getByRole('button', { name: /^(Continue|Skip reward|Leave)/ }).first();
        if (await on.count() && (id === 'reward' ? same > 0 : true)) await on.tap();
        else if (await go.count()) await go.tap();
        else if (await on.count()) await on.tap();
        await sleep(600);
      }
    }
    report.minutes = +((Date.now() - began) / 60000).toFixed(1);
    return report;
  }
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
  if (!await deviceOnly(page, (s) => choose(page.locator(s)))) await choose(page.getByRole('button', { name: 'Play', exact: true }));
  await page.waitForFunction(() => window.deadhand.screen.value.id === 'setup');
  if (seed) await page.locator('.seed input').fill(seed);
  await choose(page.getByRole('button', { name: 'Start run' }));
  await page.waitForFunction(() => window.deadhand.screen.value.id === 'map');
  await ready();
  await shot('01-map');
  await ev(() => { window.__nodraw = true; });

  if (whole) {
    const report = await firstAct();
    console.log(JSON.stringify({ mode, ...report, errors: errors.slice(0, 5) }));
    await browser.close();
    process.exitCode = errors.length || !report.cleared ? 1 : 0;
    return;
  }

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
