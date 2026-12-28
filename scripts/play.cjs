// Drives the real game with real input and saves screenshots. Usage: node scripts/play.cjs [outDir] [url]
const { chromium } = require('playwright');
const out = process.argv[2] || '.playtest/play';
const url = process.argv[3] || 'http://localhost:5180/';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(String(e)));
  const shot = (n) => p.screenshot({ path: `${out}/${n}.png` });
  const screen = () => p.evaluate(() => window.deadhand?.screen.value.id);
  await p.goto(url); await p.waitForFunction(() => window.deadhand, null, { timeout: 20000 });
  await p.waitForTimeout(800); await shot('01-title');
  console.log('buttons', await p.locator('button').allInnerTexts());
  await p.getByRole('button', { name: /play|new run|deal/i }).first().click(); await p.waitForTimeout(500); await shot('02-setup');
  console.log(await screen(), await p.locator('button').allInnerTexts());
  await p.getByRole('button', { name: /start|deal|sit down|begin/i }).last().click(); await p.waitForTimeout(500); await shot('03-map');
  console.log(await screen());
  const id = await p.evaluate(() => { const d = window.deadhand; return d.run.value.map.nodes.filter((n) => n.row === 0)[0].id; });
  const nodes = p.locator('[data-node], [role=button], button');
  console.log('map controls', await nodes.count());
  await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
  if (await screen() === 'map') { console.log('keyboard did not enter a node; using the action'); await p.evaluate((i) => window.deadhand.chooseNode(i), id); }
  await p.waitForTimeout(800); await shot('04-fight-start');
  const keys = ['d', 's', 'a', 'w'];
  for (let i = 0; i < 11 && (await screen()) === 'combat'; i++) {
    const k = keys[i % 4];
    await p.keyboard.down(k); await p.waitForTimeout(700); await p.keyboard.up(k);
    const t = await p.evaluate(() => { const w = window.deadhand.world; if (!w) return null; const e = w.enemies.find((x) => !x.dead); return e ? { x: e.x, y: e.y } : null; });
    void t;
    await p.mouse.move(640 + 300 * Math.cos(i), 360 + 200 * Math.sin(i));
    await p.keyboard.press('e'); await p.waitForTimeout(250);
    if (i === 3 || i === 8 || i === 15) await shot(`05-fight-${String(i).padStart(2, '0')}`);
    await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(120);
    if (i === 5 || i === 10) await shot(`06-play-${String(i).padStart(2, '0')}`);
    if (i % 6 === 0) console.log(await p.evaluate(() => { const w = window.deadhand.world; return w && { t: +w.time.toFixed(1), real: +w.realTime.toFixed(1), hp: w.player.hp, hand: w.hand.cards.length, enemies: w.enemies.length, bullets: w.bullets.length, kills: w.kills, wave: w.wave }; }));
  }
  await shot('07-later'); console.log('screen', await screen(), 'errors', errors.slice(0, 10));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
