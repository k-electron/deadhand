// Pre-deploy smoke test: a whole run to victory and a loss through the real UI, with weakened enemies.
// Usage: node scripts/e2e.cjs [url] [shotDir]. Works on the dev server and, via ?debug, on a build
// (pnpm build && pnpm preview, then node scripts/e2e.cjs http://localhost:4173/).
const { chromium } = require('playwright');
const { deviceOnly, noPuter } = require('./device-only.cjs');

const url = new URL(process.argv[2] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const shots = process.argv[3];
const started = Date.now();
const errors = [];
const seen = new Set();

function assert(ok, what) {
  if (!ok) throw new Error(`failed: ${what}`);
}

(async () => {
  const browser = await chromium.launch();
  // Half resolution: software GL is by far the slowest part of a headless run.
  const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 0.5 });
  page.setDefaultTimeout(8000);
  await noPuter(page.context());
  // Once the renderer has been seen to work, skip the GPU work so a whole run takes seconds. All game and
  // scene code still runs; only the draw calls are dropped.
  await page.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
        const draw = gl && gl.prototype[name];
        if (draw) gl.prototype[name] = function (...a) { if (!sessionStorage.getItem('e2e.nodraw')) draw.apply(this, a); };
      }
    }
  });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });

  const ev = (f, a) => page.evaluate(f, a);
  const ready = () => page.waitForFunction(() => window.deadhand && !document.querySelector('.deadhand.guarding'), null, { timeout: 20000 });
  const screen = () => ev(() => window.deadhand.screen.value.id);
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
  const button = (name) => page.getByRole('button', { name }).first();
  const saved = () => ev(() => localStorage.getItem('deadhand.run'));
  const purse = () => ev(() => { const r = window.deadhand.run.value; return JSON.stringify([r.gold, r.hp, r.maxHp, r.deck.length, r.removalsBought]); });
  const step = (name) => console.log(`${((Date.now() - started) / 1000).toFixed(1)}s ${name}`);

  async function expectScreen(id) {
    await page.waitForFunction((want) => window.deadhand.screen.value.id === want, id);
    await ready();
    await sane(id);
  }
  async function sane(label) {
    const r = await ev(() => {
      const run = window.deadhand.run.value;
      return run && {
        hp: run.hp, maxHp: run.maxHp, gold: run.gold, deck: run.deck.length, vices: run.vices.length, slots: run.viceSlots,
        ids: new Set(run.deck.map((c) => c.id)).size, text: document.getElementById('ui').innerText,
      };
    });
    if (!r) return;
    assert(Number.isInteger(r.hp) && r.hp >= 0 && r.hp <= r.maxHp, `hp ${r.hp}/${r.maxHp} on ${label}`);
    assert(Number.isInteger(r.gold) && r.gold >= 0, `gold ${r.gold} on ${label}`);
    assert(r.deck >= 10 && r.deck === r.ids, `deck ${r.deck} (${r.ids} unique) on ${label}`);
    assert(r.vices <= r.slots, `vices ${r.vices}/${r.slots} on ${label}`);
    assert(!/undefined|NaN|\[object/.test(r.text), `broken text on ${label}`);
  }
  /** Reload, press Continue, and require the same save and the same screen. */
  async function reload(want) {
    const before = await saved();
    await page.reload();
    await ready();
    await button('Continue').click();
    await expectScreen(want);
    assert((await saved()) === before, `save unchanged by reload on ${want}`);
  }
  /** Runs game frames back to back with every enemy brought to the gun and made of paper. */
  const fight = () => ev(() => {
    const d = window.deadhand;
    for (let i = 0; i < 6000 && d.screen.value.id === 'combat'; i++) {
      const w = d.world;
      if (w.status === 'fighting') {
        w.burst = 1;
        w.player.invuln = 1;
        w.obstacles = [];
        // A Hold room is won by standing in its light, not by clearing it.
        if (w.rule?.id === 'obj:hold') Object.assign(w.player, { x: w.director.sx, y: w.director.sy });
        Object.assign(w.player.stats, { gunInterval: 0.05, gunDamage: 1e7 });
        w.enemies.forEach((e, n) => { e.spawnT = 0; e.shielded = false; e.x = w.player.x + 80 + (n % 5); e.y = w.player.y; });
      }
      d.frame(0.05);
    }
  });

  await page.goto(url.href);
  await ready();
  if (!await deviceOnly(page)) await button('Play').click();
  await expectScreen('setup');
  await page.getByRole('textbox').fill('E2E-7');
  await button('Start run').click();
  await expectScreen('map');
  await shot('map');
  await reload('map');
  step('map');

  const reloaded = new Set();
  const once = (k) => !reloaded.has(k) && !!reloaded.add(k);
  let soldVice = false;
  let firstFight = true;
  let actsSeen = new Set();

  for (let room = 0; room < 40 && (await screen()) !== 'end'; room++) {
    if ((await screen()) === 'map') {
      // Prefer a room of a kind not yet visited, or one that leads to such a room.
      const next = await ev((visited) => {
        const d = window.deadhand;
        const run = d.run.value;
        const node = (id) => run.map.nodes.find((n) => n.id === id);
        const open = run.nodeId === null ? run.map.nodes.filter((n) => n.row === 0).map((n) => n.id) : node(run.nodeId).next;
        const score = (id, deep) => (visited.includes(node(id).kind) ? 0 : 100 - deep * 10)
          + Math.max(0, ...node(id).next.map((n) => score(n, deep + 1) / 2));
        const id = [...open].sort((a, b) => score(b, 0) - score(a, 0))[0];
        return { id, kind: node(id).kind, act: run.act };
      }, [...seen]);
      actsSeen.add(next.act);
      seen.add(next.kind);
      // Enough gold that every shop and event branch can be taken.
      await ev(() => { const r = window.deadhand.run.value; if (r.gold < 400) r.gold = 400; });
      await page.locator(`button[data-node="${next.id}"]`).click();
      // A room with a marked door in reach asks which fight; the run takes the ordinary one.
      const ask = page.getByRole('dialog', { name: 'Which fight?' });
      if (await ask.count()) await ask.getByRole('button', { name: /Ordinary fight/ }).click();
    }

    const id = await screen();
    if (id === 'combat') {
      if (firstFight) {
        firstFight = false;
        // A few seconds of real input: move to draw, pick the best hand, throw it.
        await page.keyboard.down('d');
        await page.waitForTimeout(700);
        await page.keyboard.up('d');
        await page.keyboard.press('e');
        await page.mouse.click(700, 250);
        await page.waitForFunction(() => window.deadhand.run.value.stats.handsPlayed > 0);
        await page.keyboard.press('Escape');
        const t0 = await ev(() => window.deadhand.world.time);
        await page.getByRole('dialog', { name: 'Paused' }).waitFor();
        assert((await ev(() => window.deadhand.world.time)) === t0, 'time stands still while paused');
        await shot('paused');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !window.deadhand.paused.value);
        await shot('fight');
        await ev(() => sessionStorage.setItem('e2e.nodraw', '1'));
        await reload('combat');
        assert(await ev(() => window.deadhand.paused.value), 'a restored fight waits');
        await button('Resume').click();
        step('mid-fight reload');
      }
      await fight();
      const after = await screen();
      if (after === 'reward') {
        const taken = await saved();
        await page.keyboard.press('1');
        await page.keyboard.press('Enter');
        assert((await saved()) === taken, 'a key held over from the fight takes nothing');
      }
      assert(after !== 'combat', 'the fight ended');
      if (after === 'end') break;
    }

    if ((await screen()) === 'reward') {
      await expectScreen('reward');
      if (once('reward')) {
        await shot('reward'); await reload('reward'); step('reward reload');
        // Behind the turn screen of a tall window a prize's number takes nothing.
        const size = page.viewportSize();
        await page.setViewportSize({ width: size.height, height: size.width });
        await page.locator('.turn').waitFor();
        await page.keyboard.press('1');
        await page.keyboard.press('Escape');
        assert((await screen()) === 'reward' && !(await ev(() => window.deadhand.run.value === null)), 'a key took a prize behind the turn screen');
        await page.setViewportSize(size);
        await page.locator('.turn').waitFor({ state: 'detached' });
      }
      const vice = await ev(() => window.deadhand.screen.value.choices.findIndex((c) => c.kind === 'vice'));
      if (vice >= 0 && !soldVice) {
        soldVice = true;
        // Full slots: taking a vice must be refused until one is sold.
        await ev(() => {
          const r = window.deadhand.run.value;
          const offered = window.deadhand.screen.value.choices.map((c) => c.viceId);
          for (const v of ['knuckles', 'rotgut', 'razor', 'skim', 'full_tilt', 'short_stack', 'court_bribe', 'boot_ace', 'small_fry']) {
            if (r.vices.length < r.viceSlots && !offered.includes(v) && !r.vices.some((o) => o.id === v)) r.vices.push({ id: v, n: 0 });
          }
          window.deadhand.rev.value++;
        });
        await page.locator('.offers .offer').nth(vice).click();
        assert((await screen()) === 'reward', 'a full rack refuses a vice');
        await shot('reward-full');
        await page.getByRole('button', { name: /^Sell / }).first().click();
        await page.locator('.offers .offer').nth(vice).click();
        step('sold to make room');
      } else {
        await page.locator('.offers .offer').first().click();
        if ((await screen()) === 'reward') await button('Skip reward').click();
      }
      await page.waitForFunction(() => window.deadhand.screen.value.id !== 'reward');
      await ready();
      await sane('after reward');
      continue;
    }

    if ((await screen()) === 'shop') {
      await expectScreen('shop');
      const stock = page.locator('.stock .offer');
      const trick = await ev(() => window.deadhand.screen.value.shop.items.findIndex((it) => it.offer.kind === 'trick' && !it.sold));
      await stock.nth(trick).click();
      if (once('shop')) {
        await reload('shop');
        assert(await ev((i) => window.deadhand.screen.value.shop.items[i].sold, trick), 'the purchase survives a reload');
        const cut = await ev(() => window.deadhand.run.value.deck.length);
        const before = await purse();
        // Nothing is paid for a removal until the card is confirmed: back out by Escape and by the button.
        for (const back of [() => page.keyboard.press('Escape'), () => button('Cancel').click()]) {
          await page.getByRole('button', { name: /^Remove a card/ }).click();
          await page.locator('.pick .card-button').first().click();
          assert((await purse()) === before, 'choosing costs nothing');
          await back();
          await page.locator('.pick').waitFor({ state: 'detached' });
          assert((await purse()) === before, 'cancel costs nothing');
        }
        await page.getByRole('button', { name: /^Remove a card/ }).click();
        await page.locator('.pick .card-button').first().click();
        const gold = await ev(() => window.deadhand.run.value.gold);
        const price = await ev(() => window.deadhand.screen.value.shop.removalPrice);
        await page.locator('.confirm-pick').click();
        assert((await ev(() => window.deadhand.run.value.deck.length)) === cut - 1, 'removal cuts one card');
        assert((await ev(() => window.deadhand.run.value.gold)) === gold - price, 'the confirm pays for it');
        await page.getByRole('button', { name: /^Reroll/ }).click();
      }
      // Healing is not for sale at full health, and trying costs nothing.
      const heal = await ev(() => { const d = window.deadhand; const run = d.run.value; run.gold = 900; run.hp = run.maxHp; d.rev.value++; return d.screen.value.shop.items.findIndex((it) => it.offer.kind === 'heal' && !it.sold); });
      if (heal >= 0) {
        assert(/not for sale\. You are at full health/.test(await stock.nth(heal).getAttribute('aria-label')), 'the heal says why it is not for sale');
        await stock.nth(heal).click({ force: true });
        assert((await ev(() => window.deadhand.run.value.gold)) === 900, 'a refused purchase takes nothing');
      }
      // Buy it out, selling vices as the slots fill.
      for (let i = 0; i < 16; i++) {
        await ev(() => { const d = window.deadhand; if (d.run.value.gold < 300) { d.run.value.gold = 900; d.rev.value++; } });
        const want = await stock.evaluateAll((all) => {
          const labels = all.map((el) => el.getAttribute('aria-label'));
          const at = labels.findIndex((l) => l.startsWith('Buy ') || l.includes('No empty vice slot'));
          return { at, full: at >= 0 && !labels[at].startsWith('Buy ') };
        });
        if (want.at < 0) break;
        if (want.full) await page.getByRole('button', { name: /^Sell / }).first().click();
        await stock.nth(want.at).click();
      }
      await sane('bought out');
      await shot('shop-sold-out');
      await button('Leave shop').click();
      await expectScreen('map');
      step('shop');
      continue;
    }

    const room_ = await screen();
    if (room_ === 'rest' || room_ === 'event') {
      await expectScreen(room_);
      // Take a choice that needs a card picked if there is one, else the first open one.
      const open = page.locator('.choice:not([aria-disabled])');
      const picky = open.filter({ hasText: /card/i });
      const choose = async () => ((await picky.count()) ? picky : open).first().click();
      const before = await purse();
      await choose();
      const pending = await ev(() => window.deadhand.pick.value);
      if (pending && once(`pick-${room_}`)) {
        await reload(room_);
        assert(!(await ev(() => window.deadhand.pick.value)) && (await purse()) === before, 'a reload over a pick costs and gives nothing');
        await choose();
        assert(await ev(() => window.deadhand.pick.value), 'and it can be chosen again');
        step(`${room_} reload with a pick pending`);
      }
      while (await ev(() => window.deadhand.pick.value)) {
        await page.locator('.pick .card-button').first().click();
        await page.locator('.confirm-pick').click();
      }
      await sane(`${room_} outcome`);
      if ((await screen()) === room_) await button('Continue').click();
      await expectScreen('map');
      step(room_);
    }
  }

  await expectScreen('end');
  await shot('victory');
  assert(await ev(() => window.deadhand.screen.value.won), 'the run is won');
  assert(actsSeen.size === 3, `all three acts were played (${[...actsSeen]})`);
  for (const k of ['fight', 'elite', 'shop', 'rest', 'event', 'boss']) assert(seen.has(k), `visited a ${k} room (saw ${[...seen]})`);
  // The House is paid at once, and the run waits to see whether it goes on.
  assert(JSON.parse(await saved()).beyond?.mode === 'stairs', 'a won run waits at the stairs');
  assert(await ev(() => window.deadhand.meta.value.wins === 1), 'the win is booked before anything else is chosen');
  step(`victory, rooms: ${[...seen].join(' ')}`);

  // ---- Past the House: stay at the table, take a law, walk a floor's map, then get up.
  await button('Keep playing').click();
  await expectScreen('map');
  // The laws are drawn in the stairs' place: a second Enter must not take one unread.
  await page.getByRole('button', { name: /Stay at the table/i }).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  assert(await ev(() => window.deadhand.run.value.beyond.choosing && window.deadhand.run.value.laws.length === 0), 'a second Enter took a House law unread');
  await ready();
  await page.locator('button[data-law]').first().click();
  await page.locator('button.node.open').first().waitFor();
  assert(await ev(() => window.deadhand.run.value.laws.length === 1), 'one law is in force');
  await reload('map');
  await shot('endless');
  await button('Menu').click();
  await button('Abandon run').click();
  await page.getByRole('dialog', { name: 'Abandon run' }).getByRole('button', { name: 'Abandon run' }).click();
  await expectScreen('end');
  assert((await saved()) === null, 'a finished run is not left saved');
  assert(await ev(() => window.deadhand.meta.value.wins === 1 && window.deadhand.meta.value.runs === 1), 'going on did not count a second run');
  step('endless floor, then got up');

  // ---- Loss: one press to play again, then die for real.
  await button('Play again').click();
  await expectScreen('map');
  await page.locator('button.node.open').first().click();
  await ev(() => {
    const d = window.deadhand;
    d.world.player.hp = 1;
    for (let i = 0; i < 4000 && d.world && d.world.status === 'fighting'; i++) {
      const w = d.world;
      w.burst = 1;
      for (const e of w.enemies) { e.spawnT = 0; e.hp = e.maxHp; e.x = w.player.x; e.y = w.player.y; }
      w.player.stats.gunDamage = 0;
      d.frame(0.05);
    }
  });
  assert((await saved()) === null, 'a death is saved before the room fades, so a reload cannot undo it');
  await ev(() => { const d = window.deadhand; for (let i = 0; i < 60 && d.screen.value.id === 'combat'; i++) d.frame(0.05); });
  await expectScreen('end');
  await shot('defeat');
  const endText = await page.locator('#ui').innerText();
  // Lettering is drawn, so its words are in its label. In the first room of a run it can only be one of these.
  const killer = await page.locator('.killer h2 [role=img]').getAttribute('aria-label');
  assert(/^Killed by a (Chip|Die)$/.test(killer), `the end screen names what killed you, not "${killer}"`);
  assert(await page.getByRole('heading', { name: killer }).isVisible(), 'and says it aloud');
  assert(/Seed/i.test(endText) && /Best hand/i.test(endText), 'the end screen shows seed and best hand');

  await page.reload();
  await ready();
  const meta = await ev(() => window.deadhand.meta.value);
  assert(meta.runs === 2 && meta.wins === 1 && meta.markers > 0, `progress restored after reload (${JSON.stringify(meta)})`);
  assert((await page.getByRole('button', { name: 'Continue' }).count()) === 0, 'nothing to continue after a loss');
  assert(errors.length === 0, `no console errors: ${errors.slice(0, 5).join(' | ')}`);
  step('loss and reload');
  console.log('e2e passed');
  await browser.close();
})().catch(async (e) => {
  console.error(String(e.message || e).split('\n').slice(0, 12).join('\n'));
  if (errors.length) console.error('browser errors:', errors.slice(0, 8));
  process.exit(1);
});
