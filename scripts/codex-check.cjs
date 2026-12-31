// Walks every page of the Codex and the pause sheet on four saves and fails if anything not yet met is in the page,
// then goes through every topic by keyboard, pad and touch.
// Usage: node scripts/codex-check.cjs [url] [spoilers|input|all] [one save or one way of pressing]. Uses ?debug=1.
const { chromium } = require('playwright');
const { noPuter } = require('./device-only.cjs');
const { knowledge, saves } = require('./codex-saves.cjs');

const url = new URL(process.argv[2] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const only = process.argv[3];
const one = process.argv[4];
const failures = [];
const fail = (what) => { if (!failures.includes(what)) failures.push(what); };

const fakePad = () => {
  const pad = {
    index: 0, id: 'Fake pad (standard)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  window.__pad = pad;
  navigator.getGamepads = () => [pad];
};

async function open(browser, save, { width, height, touch = false, pad = false }) {
  // A phone poses as the installed Android app, which is where the system's own back is caught.
  const userAgent = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce', ...(touch ? { userAgent } : {}) });
  await noPuter(context);
  if (touch) {
    await context.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q.includes('display-mode') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q));
    });
  }
  if (save) {
    await context.addInitScript(({ meta, codex }) => {
      localStorage.setItem('deadhand.meta', JSON.stringify(meta));
      localStorage.setItem('deadhand.codex', JSON.stringify(codex));
    }, save);
  }
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => fail(`page error: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') fail(`console: ${m.text()}`); });
  if (pad) await page.addInitScript(fakePad);
  // Software GL is by far the slowest thing here, and nothing drawn on the canvas is looked at.
  await page.addInitScript(() => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        if (gl) gl.prototype[name] = () => {};
      }
    }
  });
  await page.goto(url.href);
  await page.waitForFunction(() => window.deadhand);
  await settle(page);
  return page;
}
const settle = async (page) => {
  await page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
  await page.waitForTimeout(60);
};

// ---- What may not be on the page.

const fold = (s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function inspect(page, codex, where, selector) {
  const got = await page.evaluate((selector) => {
    const roots = [...document.querySelectorAll(selector)];
    const of = (q, f) => roots.flatMap((r) => [...r.querySelectorAll(q)].map(f));
    return {
      found: roots.length,
      text: roots.map((r) => r.textContent).join(' '),
      spoken: [...roots, ...of('*', (e) => e)].flatMap((e) => ['aria-label', 'title', 'alt', 'aria-description', 'value'].map((a) => e.getAttribute(a)).filter(Boolean)),
      ids: [...of('[data-entry]', (e) => e.dataset.entry), ...of('[data-term]', (e) => e.dataset.term)],
      classes: of('[class]', (e) => e.getAttribute('class')).join(' '),
      names: of('h2, h3, b, button, .codex-row-name, li > b', (e) => e.textContent),
      meta: window.deadhand.meta.value,
      run: window.deadhand.run.value,
    };
  }, selector);
  if (!got.found) { fail(`${where}: nothing matched ${selector}`); return; }
  const c = codex.context(got.meta, got.run);
  const all = `${fold(got.text)} | ${fold(got.spoken.join(' | '))}`;
  const known = codex.ENTRIES.filter((e) => codex.tell(e.id, c));
  const knownText = fold(known.map((e) => { const t = codex.tell(e.id, c); return [t.name, codex.plain(t.short), t.long ? codex.plain(t.long) : ''].join(' '); }).join(' '));
  const classes = new Set(got.classes.split(/\s+/));
  for (const e of codex.ENTRIES) {
    if (codex.tell(e.id, c)) continue;
    if (got.ids.includes(e.id)) fail(`${where}: points at ${e.id}`);
    if (classes.has(`p-${e.id.replace(':', '-')}`)) fail(`${where}: draws ${e.id}`);
    const name = fold(e.name);
    if (got.names.some((n) => fold(n).replace(/ ?new$/, '') === name)) fail(`${where}: a heading or button reads "${e.name}"`);
    // A common word such as "chip" or "boss" is in plenty of sentences that are fair to show.
    const word = new RegExp(`(^|[^a-z])${escaped(name)}s?($|[^a-z])`);
    // Straight Flush and Royal Flush are ordinary poker: their names may show, their attacks may not.
    if (word.test(all) && !word.test(knownText)) fail(`${where}: names "${e.name}" (${e.id})`);
    for (const t of texts(codex, e, got.meta, got.run)) if (t.length >= 30 && all.includes(t) && !knownText.includes(t)) fail(`${where}: tells ${e.id}: "${t}"`);
  }
  // Nothing counts what there is to find.
  if (selector === '.screen-codex' && /\b\d+ (of|\/) ?\d+\b/.test(all.replace(/you (hold|have)[^.]*\./g, ''))) fail(`${where}: a count of things, "${all.match(/.{20}\b\d+ (of|\/) ?\d+\b.{20}/)?.[0]}"`);
}

/** An entry's words whether or not it may be told. */
function texts(codex, e, meta, run) {
  const c = codex.context(meta, run);
  const read = (t) => (typeof t === 'function' ? t(c) : t);
  return [e.short, e.long].filter(Boolean).map((t) => { try { return fold(codex.plain(read(t))); } catch { return ''; } });
}

// ---- Every page, for every save.

async function spoilers(browser, codex) {
  for (const [kind, save] of Object.entries(saves(codex))) {
    if (one && kind !== one) continue;
    const page = await open(browser, save, { width: 1280, height: 720 });
    let pages = 0;
    const look = async (where) => { pages++; await inspect(page, codex, `${kind} ${where}`, '.layer:not([inert]) .screen-codex'); };
    const press = async (q) => { await page.locator(`.layer:not([inert]) ${q}`).first().click(); await settle(page); };
    await press('.codex-door');
    await look('front');
    const topics = await page.$$eval('[data-topic]', (els) => els.map((e) => e.dataset.topic));
    let entries = 0;
    for (const topic of topics) {
      await press(`[data-topic="${topic}"]`);
      await look(topic);
      const ids = await page.$$eval('.layer:not([inert]) .codex-row', (els) => els.map((e) => e.dataset.entry));
      for (const id of ids) {
        await press(`.codex-row[data-entry="${id}"]`);
        const numbers = page.locator('.layer:not([inert]) .codex-numbers button');
        if (await numbers.count()) { await numbers.click(); await settle(page); }
        await look(`${topic}/${id}`);
        entries++;
        await page.keyboard.press('Escape');
        await settle(page);
      }
      await page.keyboard.press('Escape');
      await settle(page);
    }
    // Searching for what has not been met finds nothing of it.
    const c = codex.context(await page.evaluate(() => window.deadhand.meta.value), null);
    const hidden = codex.ENTRIES.filter((e) => !codex.tell(e.id, c)).map((e) => e.name);
    for (const q of [...hidden.filter((_, i) => i % Math.ceil(hidden.length / 14 || 1) === 0), 'five of', 'flush', 'the']) {
      await page.locator('.codex-find input').fill(q);
      await settle(page);
      // What was typed is the player's own, so the box itself is left out.
      await inspect(page, codex, `${kind} search "${q}"`, '.layer:not([inert]) .codex-list, .layer:not([inert]) .codex-topics, .layer:not([inert]) .screen-codex .note');
    }
    await page.locator('.codex-find input').fill('');
    await page.keyboard.press('Escape');
    await settle(page);
    // The pause sheet, in a fight.
    await page.evaluate(() => {
      const d = window.deadhand;
      d.startRun({ character: 'gunslinger', stake: 0, seed: 'layout' });
      const r = d.run.value;
      const first = r.map.nodes.filter((n) => n.row === 0);
      first.forEach((n) => { n.kind = 'fight'; });
      d.chooseNode(first[0].id);
    });
    await page.waitForFunction(() => window.deadhand.screen.value.id === 'combat');
    await page.evaluate(() => window.deadhand.setPaused(true));
    await settle(page);
    await inspect(page, codex, `${kind} pause`, '.modal.pause');
    await press('.codex-door');
    await look('front, from the pause sheet');
    console.log(`${kind}: ${topics.length} topics, ${entries} entries, ${pages + 1} pages walked`);
    await page.context().close();
  }
}

// ---- Over the reward screen: a word's note leads in, and a number typed in the Codex takes no prize.

async function overReward(browser) {
  const page = await open(browser, null, { width: 1280, height: 720 });
  await page.evaluate(() => {
    const d = window.deadhand;
    d.startRun({ character: 'gunslinger', stake: 0, seed: 'layout' });
    d.chooseNode(d.run.value.map.nodes.filter((n) => n.row === 0)[0].id);
    for (let i = 0; i < 6000 && d.screen.value.id === 'combat'; i++) {
      const w = d.world;
      if (w.status === 'fighting') {
        w.burst = 1;
        w.player.invuln = 1;
        w.obstacles = [];
        Object.assign(w.player.stats, { gunInterval: 0.05, gunDamage: 1e7 });
        w.enemies.forEach((e, n) => { e.spawnT = 0; e.shielded = false; e.x = w.player.x + 80 + (n % 5); e.y = w.player.y; });
      }
      d.frame(0.05);
    }
  });
  await page.waitForFunction(() => window.deadhand.screen.value.id === 'reward');
  await page.waitForTimeout(900);
  await settle(page);
  const words = page.locator('.screen-reward [data-term]');
  if (!(await words.count())) { console.log('reward: no marked word on this screen, not tested'); await page.context().close(); return; }
  await words.first().hover();
  await page.locator('button.term-more').click();
  await settle(page);
  if (!(await page.locator('.screen-codex.codex-at-entry').count())) fail('reward: the note did not open its entry');
  const before = await page.evaluate(() => JSON.stringify(window.deadhand.run.value));
  for (const key of ['1', '2', '3']) await page.keyboard.press(key);
  await page.waitForTimeout(150);
  if ((await page.evaluate(() => JSON.stringify(window.deadhand.run.value))) !== before) fail('reward: a number typed over the Codex took a prize');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  if (await page.locator('.screen-codex').count()) fail('reward: Escape did not close the entry');
  if ((await page.evaluate(() => window.deadhand.screen.value.id)) !== 'reward') fail('reward: closing the Codex left the reward screen');
  console.log('reward: opened from a word, numbers held, closed back to the prizes');
  await page.context().close();
}

// ---- Every topic, by keyboard, by pad and by finger: in, to an entry, and back out to where one was.

async function walk(browser, codex, how) {
  const touch = how.startsWith('touch');
  const size = how === 'touch tablet' ? { width: 1133, height: 744 } : how === 'touch sideways' ? { width: 844, height: 390 } : { width: 1280, height: 720 };
  const page = await open(browser, saves(codex).act2, { ...size, touch, pad: how === 'pad' });
  const at = () => page.evaluate(() => {
    const e = document.activeElement;
    return { key: e?.dataset.topic ?? e?.dataset.entry ?? (e?.classList.contains('codex-door') ? 'door' : e?.tagName), ring: !!e && e !== document.body };
  });
  const tapPad = async (button) => {
    await page.evaluate((b) => { window.__pad.buttons[b] = { pressed: true, value: 1 }; }, button);
    await page.waitForTimeout(80);
    await page.evaluate((b) => { window.__pad.buttons[b] = { pressed: false, value: 0 }; }, button);
    await page.waitForTimeout(80);
    await settle(page);
  };
  const ok = async () => {
    if (how === 'pad') return tapPad(0);
    await page.keyboard.press('Enter');
    await settle(page);
  };
  const backOut = async () => {
    if (how === 'pad') return tapPad(1);
    if (touch) await page.locator('.layer:not([inert]) .screen-codex .back').tap();
    else await page.keyboard.press('Escape');
    await settle(page);
  };
  /** Gets the focus onto the thing wanted by the directions alone, heading for where it is. */
  const reach = async (q, want) => {
    const press = { up: [12, 'ArrowUp'], down: [13, 'ArrowDown'], left: [14, 'ArrowLeft'], right: [15, 'ArrowRight'] };
    const step = async (dir) => {
      if (how === 'pad') await tapPad(press[dir][0]);
      else { await page.keyboard.press(press[dir][1]); await page.waitForTimeout(30); }
    };
    const tried = new Map();
    for (let n = 0; n < 60; n++) {
      const where = (await at()).key;
      if (where === want) return true;
      const ways = await page.evaluate((q) => {
        const t = document.querySelector(q).getBoundingClientRect();
        const f = document.activeElement.getBoundingClientRect();
        const dx = t.x + t.width / 2 - (f.x + f.width / 2);
        const dy = t.y + t.height / 2 - (f.y + f.height / 2);
        const v = dy > 0 ? 'down' : 'up';
        const h = dx > 0 ? 'right' : 'left';
        return Math.abs(dy) > 10 ? [v, h, v === 'down' ? 'up' : 'down'] : [h, v, h === 'right' ? 'left' : 'right'];
      }, q);
      // Coming through the same place again, the next way is tried.
      const times = tried.get(where) ?? 0;
      tried.set(where, times + 1);
      await step(ways[times % ways.length]);
    }
    return false;
  };
  const use = async (q, want) => {
    if (touch) { await page.locator(`.layer:not([inert]) ${q}`).first().tap(); await settle(page); return true; }
    if (!(await reach(`.layer:not([inert]) ${q}`, want))) { fail(`${how}: cannot reach ${want}`); return false; }
    await ok();
    return true;
  };
  const top = () => page.evaluate(() => [...document.querySelectorAll('.layer:not([inert]) .screen')].at(-1)?.className ?? '');

  if (!(await use('.codex-door', 'door'))) return;
  const topics = await page.$$eval('[data-topic]', (els) => els.map((e) => e.dataset.topic));
  let visited = 0;
  for (const topic of topics) {
    if (!(await use(`[data-topic="${topic}"]`, topic))) continue;
    if (!(await top()).includes('codex-at-section') && topic !== 'runs') fail(`${how}: ${topic} did not open (${await top()})`);
    const rows = await page.$$eval('.layer:not([inert]) .codex-row', (els) => els.map((e) => e.dataset.entry));
    if (rows.length) {
      // The last row too: a long page has to scroll to it.
      for (const id of [...new Set([rows[0], rows.at(-1)])]) {
        if (!(await use(`.codex-row[data-entry="${id}"]`, id))) continue;
        if (!(await top()).includes('codex-at-entry')) fail(`${how}: ${id} did not open`);
        await backOut();
        if (!(await top()).includes('codex-at-section')) fail(`${how}: back from ${id} did not return to ${topic}`);
        if (!touch && (await at()).key !== id) fail(`${how}: back from ${id} left the focus on ${(await at()).key}`);
      }
    }
    await backOut();
    if (!(await top()).includes('codex-at-home')) fail(`${how}: back from ${topic} did not return to the front`);
    if (!touch && (await at()).key !== topic) fail(`${how}: back from ${topic} left the focus on ${(await at()).key}`);
    visited++;
  }
  await backOut();
  if ((await top()).includes('screen-codex')) fail(`${how}: back from the front did not close the Codex`);
  if (!touch && (await at()).key !== 'door') fail(`${how}: closing left the focus on ${(await at()).key}`);

  // The system's own back, and Close from deep in.
  await page.locator('.codex-door').click();
  await settle(page);
  await page.locator('.layer:not([inert]) [data-topic="damage"]').click();
  await settle(page);
  if (touch) {
    await page.evaluate(() => history.back());
    await page.waitForTimeout(250);
    await settle(page);
    if (!(await top()).includes('codex-at-home')) fail(`${how}: the system's back did not step one page (${await top()})`);
  } else {
    await backOut();
  }
  await page.locator('.layer:not([inert]) [data-topic="damage"]').click();
  await settle(page);
  await page.locator('.layer:not([inert]) .codex-row[data-entry="chips"]').click();
  await settle(page);
  await page.locator('.layer:not([inert]) .codex-close').click();
  await page.waitForTimeout(150);
  if (await page.locator('.screen-codex').count()) fail(`${how}: Close left a page of the Codex up`);
  console.log(`${how}: ${visited}/${topics.length} topics walked`);
  await page.context().close();
}

(async () => {
  const { codex, close } = await knowledge();
  const browser = await chromium.launch();
  try {
    if (only !== 'input') await spoilers(browser, codex);
    if (only !== 'spoilers') for (const how of ['keyboard', 'pad', 'touch tablet', 'touch sideways']) if (!one || how === one) await walk(browser, codex, how);
    if (only !== 'spoilers' && (!one || one === 'reward')) await overReward(browser);
  } finally {
    await browser.close();
    await close();
  }
  if (failures.length) { console.log(`FAILED (${failures.length})\n${failures.slice(0, 40).join('\n')}`); process.exit(1); }
  console.log('codex check passed');
})().catch((e) => { console.log(failures.join('\n')); console.error(e.message.split('\n').slice(0, 8).join('\n')); process.exit(1); });
