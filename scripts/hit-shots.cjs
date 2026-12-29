// Hits landing on the player in crowded rooms, as pictures, with the truth of who did it beside them.
// The same seeds give the same hits on any build, so two builds can be shown to people who are asked what hit them.
// Usage: node scripts/hit-shots.cjs <url> <outDir> [phone|desktop] [seed,seed]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const [, , base, out, device = 'phone', only] = process.argv;
const SEEDS = (only ?? 'A,B,C,D,E,F').split(',');
const PER_SEED = 3;
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const truth = [];
  for (const seed of SEEDS) {
    const phone = device === 'phone';
    const context = await browser.newContext(phone
      ? { viewport: { width: 956, height: 440 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    await page.clock.install({ time: new Date('2026-06-01T12:00:00Z') });
    await page.addInitScript(() => {
      let s = 12345;
      Math.random = () => ((s = (s * 48271) % 2147483647) / 2147483647);
      localStorage.setItem('deadhand.meta', JSON.stringify({ version: 3, runs: 5, tutorialDone: true }));
      localStorage.setItem('deadhand.hints', JSON.stringify({ on: false }));
      let now = 1000;
      let id = 0;
      const queue = new Map();
      performance.now = () => now;
      window.requestAnimationFrame = (cb) => { queue.set(++id, cb); return id; };
      window.cancelAnimationFrame = (n) => { queue.delete(n); };
      window.step = (n) => { for (let i = 0; i < n; i++) { now += 1000 / 60; const due = [...queue.values()]; queue.clear(); for (const cb of due) cb(now); } };
    });
    await page.clock.pauseAt(new Date('2026-06-01T12:00:05Z'));
    await page.goto(`${base}?debug=1`);
    const run = async (frames) => { for (let left = frames; left > 0; left -= 6) { await page.evaluate((n) => window.step(n), Math.min(6, left)); await page.clock.runFor(100); } };
    for (let i = 0; i < 100 && !(await page.evaluate(() => !!window.deadhand)); i++) { await page.clock.runFor(100); await new Promise((done) => setTimeout(done, 60)); }
    await run(20);
    // A plain fight deep in act 2 or 3, where the staff come in numbers.
    await page.evaluate((s) => {
      const d = window.deadhand;
      d.startRun({ character: 'gunslinger', stake: 0, daily: false, seed: `HIT-${s}` });
      const r = d.run.value;
      r.act = s.charCodeAt(0) % 2 ? 2 : 3;
      const first = r.map.nodes.filter((n) => n.row === 0);
      first.forEach((n) => { n.kind = 'fight'; });
      d.chooseNode(first[0].id);
    }, seed);
    await run(30);
    const keys = ['KeyD', 'KeyS', 'KeyA', 'KeyW'];
    let held = null;
    let taken = 0;
    let shots = 0;
    const had = {};
    for (let tick = 0; tick < 900 && shots < PER_SEED; tick++) {
      // Wide squares round the room: enough to bring everyone in, and not a good way to stay alive.
      const key = keys[Math.floor(tick / 28) % 4];
      if (key !== held) { if (held) await page.keyboard.up(held); await page.keyboard.down(key); held = key; }
      const hit = await page.evaluate(() => {
        const d = window.deadhand;
        const w = d.world;
        if (!w) return { gone: d.screen.value.id };
        w.player.hp = Math.max(w.player.hp, 4);
        const before = { ...w.run.stats.hurtBy };
        const at = w.run.stats.damageTaken;
        for (let i = 0; i < 2; i++) {
          window.step(1);
          if (w.run.stats.damageTaken > at) break;
        }
        const by = Object.keys(w.run.stats.hurtBy ?? {}).find((k) => (w.run.stats.hurtBy[k] ?? 0) > (before[k] ?? 0));
        return { by, total: w.run.stats.damageTaken, crowd: w.enemies.filter((e) => !e.dead && e.spawnT <= 0).length, bullets: w.bullets.length, time: w.time, kinds: [...new Set(w.enemies.filter((e) => !e.dead).map((e) => e.kind))] };
      });
      if (tick % 6 === 0) await page.clock.runFor(100);
      if (hit.gone) { console.log(seed, 'left the fight:', hit.gone); break; }
      if (!hit.by) continue;
      taken++;
      // Hits with hardly anyone about are easy: they prove nothing.
      if (hit.crowd < 5 || had[hit.by]) { await run(40); continue; }
      had[hit.by] = true;
      const name = `${device}-${seed}${++shots}`;
      // The player lets go for a moment, as people do when they are hit.
      await page.keyboard.up(held);
      held = null;
      const files = [];
      for (const [label, frames] of [['a', 3], ['b', 15], ['c', 24]]) {
        await run(frames);
        const file = `${name}-${label}.png`;
        await page.screenshot({ path: path.join(out, file) });
        files.push(file);
      }
      truth.push({ name, by: hit.by, crowd: hit.crowd, bullets: hit.bullets, kinds: hit.kinds, files });
      await run(40);
    }
    console.log(seed, `${taken} hits seen, ${shots} kept`);
    await context.close();
  }
  fs.writeFileSync(path.join(out, `truth-${device}.json`), JSON.stringify(truth, null, 1));
  for (const t of truth) console.log(t.name, t.by, 'crowd', t.crowd, 'bullets', t.bullets, t.kinds.join(','));
  await browser.close();
})();
