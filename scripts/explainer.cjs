// The explainer through real input: mouse, fingers and a stand-in pad. Words explain; they never take, buy or play.
// Usage: node scripts/explainer.cjs [url] [shotDir] [only]. Needs ?debug (added here), so a build works too.
// `only` is one of: phone, landscape, desktop.
const { chromium } = require('playwright');

const url = new URL(process.argv[2] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const shots = process.argv[3];
const only = process.argv[4];

const failures = [];
const errors = [];
let passed = 0;
const check = (ok, what) => {
  if (ok) passed++;
  else failures.push(what);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CARD = { id: 9001, rank: 14, suit: 'S', foil: 'gilded' };
const CHOICES = [{ kind: 'vice', viceId: 'knuckles' }, { kind: 'trick', hand: 'pair' }, { kind: 'card', card: CARD }];
const SHOP = {
  items: [
    { offer: { kind: 'vice', viceId: 'rotgut' }, price: 40, sold: false },
    { offer: { kind: 'trick', hand: 'flush' }, price: 35, sold: false },
    { offer: { kind: 'heal', amount: 2 }, price: 30, sold: false },
    { offer: { kind: 'card', card: CARD }, price: 25, sold: false },
  ],
  removalPrice: 30, removalUsed: false, rerollPrice: 10,
};

async function open(browser, viewport, touch) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  // A pad nobody has touched until the script presses something on it.
  await context.addInitScript(() => {
    const pad = {
      id: 'Xbox 360 Controller (STANDARD GAMEPAD)', index: 0, connected: false, mapping: 'standard', timestamp: 0,
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
    };
    navigator.getGamepads = () => (pad.connected ? [pad] : [null]);
    window.fakePad = pad;
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url.href);
  const ev = (f, a) => page.evaluate(f, a);
  const ready = () => page.waitForFunction(() => window.deadhand && !document.querySelector('.deadhand.guarding'), null, { timeout: 20000 });
  await ready();
  const cdp = touch ? await context.newCDPSession(page) : null;
  const finger = (type, x, y, id = 1) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id }],
  });
  const tap = async (x, y) => { await finger('touchStart', x, y); await sleep(60); await finger('touchEnd', x, y); await sleep(250); };
  const hold = async (x, y, ms = 800) => { await finger('touchStart', x, y); await sleep(ms); await finger('touchEnd', x, y); await sleep(250); };
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

  /** The box of the first place `word` is written inside `inside`. Works whether or not the word is marked. */
  const word = (inside, text) => ev(([sel, w]) => {
    for (const root of document.querySelectorAll(sel)) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const at = n.textContent.toLowerCase().indexOf(w.toLowerCase());
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(n, at);
        range.setEnd(n, at + w.length);
        n.parentElement.scrollIntoView({ block: 'nearest' });
        const r = range.getBoundingClientRect();
        if (r.width) return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.y, bottom: r.bottom, left: r.x, right: r.right };
      }
    }
    return null;
  }, [inside, text]);
  const middle = async (selector, nth = 0) => {
    const el = page.locator(selector).nth(nth);
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  /** What the open note says, or '' with none open. */
  const note = () => ev(() => {
    const tip = document.querySelector('.tip');
    return tip && getComputedStyle(tip).visibility !== 'hidden' ? tip.innerText.replace(/\s+/g, ' ') : '';
  });
  const state = () => ev(() => {
    const d = window.deadhand;
    const s = d.screen.value;
    const r = d.run.value;
    return JSON.stringify([s.id, r.gold, r.hp, r.maxHp, r.deck.length, r.vices.map((v) => v.id), r.handLevels, s.shop && s.shop.items.map((i) => i.sold)]);
  });

  const start = () => ev(() => {
    const d = window.deadhand;
    d.startRun({ character: 'gunslinger', stake: 0, seed: 'explain', daily: false, sidearm: 'peacemaker', deckId: 'standard', sidegrade: false });
    d.run.value.gold = 500;
    d.run.value.hp = 4;
  });
  const show = async (which) => {
    await ev(([id, choices, shop]) => {
      const d = window.deadhand;
      const s = id === 'reward' ? { id, gold: 10, choices, taken: false } : { id, shop: structuredClone(shop) };
      d.screen.value = { id: 'map' };
      d.screen.value = s;
    }, [which, CHOICES, SHOP]);
    await ready();
    await sleep(150);
  };
  /** Nothing that reads like a mark may ever be on screen. */
  const noRaw = async (where) => {
    const bad = await ev(() => (document.getElementById('ui').innerText.match(/\[[a-z][^\]]*\]/gi) || []).join(' '));
    check(!bad, `${where}: raw marks on screen ${bad}`);
  };

  return { context, page, ev, ready, finger, tap, hold, word, middle, note, state, start, show, shot, noRaw };
}

async function fingers(browser, name, viewport) {
  const s = await open(browser, viewport, true);
  const { ev, tap, hold, word, middle, note, state, show } = s;
  const at = (what) => `${name}: ${what}`;
  await s.start();

  for (const [screen, list, terms] of [
    ['reward', '.offers .offer', [['mult', 'Mult'], ['chips', 'Chips']]],
    ['shop', '.stock .offer', [['mult', 'Mult'], ['chips', 'Chips']]],
  ]) {
    await show(screen);
    await s.noRaw(at(screen));
    await s.shot(`${name}-${screen}`);
    const before = await state();

    for (const [w, title] of terms) {
      await show(screen);
      await tap(viewport.width - 3, 3);
      const spot = await word(`${list} .offer-text`, w);
      check(!!spot, at(`${screen}: "${w}" is on a ticket`));
      if (!spot) continue;
      await tap(spot.x, spot.y);
      check((await state()) === before, at(`${screen}: a tap on "${w}" takes nothing`));
      check((await note()).includes(title), at(`${screen}: a tap on "${w}" explains it, got "${await note()}"`));
      if (w === 'mult') await s.shot(`${name}-${screen}-tap`);

      await show(screen);
      await tap(viewport.width - 3, 3);
      const again = await word(`${list} .offer-text`, w);
      await hold(again.x, again.y);
      check((await state()) === before, at(`${screen}: a long press on "${w}" takes nothing`));
      check((await note()).includes(title), at(`${screen}: a long press on "${w}" explains it, got "${await note()}"`));
    }

    // A finger's width above the word is still the word.
    await show(screen);
    await tap(viewport.width - 3, 3);
    const spot = await word(`${list} .offer-text`, 'mult');
    if (spot) {
      await tap(spot.x, spot.top - 9);
      check((await state()) === before, at(`${screen}: a tap just above "mult" takes nothing`));
      check((await note()).includes('Mult'), at(`${screen}: a tap just above "mult" explains it, got "${await note()}"`));
    }

    // Anywhere else on the ticket, held, explains the ticket and does not take it.
    await show(screen);
    await tap(viewport.width - 3, 3);
    const art = await middle(`${list} .offer-art`);
    await hold(art.x, art.y);
    check((await state()) === before, at(`${screen}: a long press on the picture takes nothing`));
    const all = await note();
    check(all.includes('Mult') && all.includes('Vice'), at(`${screen}: a long press on a ticket explains all its terms, got "${all}"`));
    await s.shot(`${name}-${screen}-held`);

    // A tap on the note puts it away without reaching what it covers.
    const lies = await s.page.locator('.tip').boundingBox();
    if (lies) {
      await tap(lies.x + lies.width / 2, lies.y + 12);
      check((await note()) === '', at(`${screen}: a tap on the note closes it, got "${await note()}"`));
      check((await state()) === before, at(`${screen}: a tap on the note takes nothing`));
    }

    // Away from it, the note goes.
    await show(screen);
    const word2 = await word(`${list} .offer-text`, 'mult');
    if (word2) await tap(word2.x, word2.y);
    await tap(viewport.width - 3, 3);
    check((await note()) === '', at(`${screen}: a tap elsewhere closes the note`));

    // A finger that scrolls opens nothing.
    await show(screen);
    const from = await word(`${list} .offer-text`, 'mult');
    if (from) {
      await s.finger('touchStart', from.x, from.y);
      for (let i = 1; i <= 8; i++) { await s.finger('touchMove', from.x, from.y - i * 14); await sleep(20); }
      await s.finger('touchEnd');
      await sleep(600);
      check((await note()) === '', at(`${screen}: a scroll opens no note`));
      check((await state()) === before, at(`${screen}: a scroll takes nothing`));
    }

    // The second thumb, with the first resting on the heading.
    await show(screen);
    const second = await word(`${list} .offer-text`, 'mult');
    // An empty corner, so that resting there scrolls nothing and presses nothing.
    const rest = { x: viewport.width - 3, y: 3 };
    if (second) {
      await s.context.newCDPSession(s.page).then(async (two) => {
        const send = (type, touchPoints) => two.send('Input.dispatchTouchEvent', { type, touchPoints });
        await send('touchStart', [{ x: rest.x, y: rest.y, id: 1 }]);
        await send('touchStart', [{ x: rest.x, y: rest.y, id: 1 }, { x: second.x, y: second.y, id: 2 }]);
        await sleep(60);
        await send('touchEnd', [{ x: rest.x, y: rest.y, id: 1 }]);
        await sleep(200);
        await send('touchEnd', []);
        await sleep(250);
      });
      check((await state()) === before, at(`${screen}: a second finger on "mult" takes nothing`));
    }

    // The rest of the ticket works as it did.
    await show(screen);
    await tap(viewport.width - 3, 3);
    check((await note()) === '', at(`${screen}: a tap on nothing leaves no note`));
    const title = await middle(screen === 'reward' ? `${list} .offer-title` : `${list} .price`);
    await tap(title.x, title.y);
    check((await state()) !== before, at(`${screen}: a tap on the rest of the ticket still ${screen === 'reward' ? 'takes' : 'buys'} it`));
    await s.start();
  }

  // The fight: the bar above the cards explains, and nothing about the fight changes for it.
  await s.start();
  await ev(() => {
    const d = window.deadhand;
    const run = d.run.value;
    d.chooseNode(run.map.nodes.find((n) => n.row === 0).id);
  });
  await s.ready();
  await sleep(1500);
  await ev(() => window.deadhand.bestHand());
  await s.page.locator('.preview').waitFor();
  await sleep(400);
  const fightState = () => ev(() => {
    const w = window.deadhand.world;
    return JSON.stringify([window.deadhand.paused.value, w.run.stats.handsPlayed, w.hand.selected.length, w.hand.discardsLeft, document.activeElement.tagName]);
  });
  const calm = await fightState();
  const chips = await middle('.preview .chips');
  await tap(chips.x, chips.y);
  check((await note()).includes('Chips'), at(`fight: a tap on the chips box explains it, got "${await note()}"`));
  check((await fightState()) === calm, at('fight: that tap changes nothing in the fight'));
  await s.shot(`${name}-fight`);
  const play = await middle('.act.play');
  await tap(play.x, play.y);
  await sleep(300);
  check(await ev(() => window.deadhand.run.value.stats.handsPlayed > 0 || window.deadhand.world.hand.selected.length === 0), at('fight: Play still plays with a note open'));
  await s.context.close();
}

async function desktop(browser) {
  const s = await open(browser, { width: 1280, height: 720 }, false);
  const { page, ev, word, middle, note, state, show } = s;
  const at = (what) => `desktop: ${what}`;
  await s.start();

  for (const [screen, list] of [['reward', '.offers .offer'], ['shop', '.stock .offer']]) {
    await show(screen);
    await s.noRaw(at(screen));
    const before = await state();
    // Where things are laid out, which the lift of a ticket under the mouse does not change.
    const boxes = () => ev((sel) => [...document.querySelectorAll(`${sel}, ${sel} .offer-text`)].map((el) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight].join()).join(';'), list);
    await page.mouse.move(5, 5);
    await sleep(300);
    const was = await boxes();

    const spot = await word(`${list} .offer-text`, 'mult');
    check(!!spot, at(`${screen}: "mult" is on a ticket`));
    if (spot) {
      await page.mouse.move(spot.x, spot.y);
      await sleep(300);
      check((await note()).includes('Mult'), at(`${screen}: hover explains "mult", got "${await note()}"`));
      check((await boxes()) === was, at(`${screen}: the note moves nothing`));
      await s.shot(`desktop-${screen}-hover`);

      // Across to the note, and open the word inside it.
      const inner = await word('.tip', 'chips');
      check(!!inner, at(`${screen}: the note itself marks "chips"`));
      if (inner) {
        await page.mouse.move(inner.x, inner.y, { steps: 8 });
        await sleep(500);
        const both = await note();
        check(both.includes('The second damage number') && both.includes('base damage'), at(`${screen}: a word in the note opens under it, got "${both}"`));
        await s.shot(`desktop-${screen}-nested`);
      }
      await page.mouse.move(5, 5);
      await sleep(600);
      check((await note()) === '', at(`${screen}: the note goes when the mouse does`));

      const click = await word(`${list} .offer-text`, 'mult');
      await page.mouse.click(click.x, click.y);
      await sleep(200);
      check((await state()) === before, at(`${screen}: a click on "mult" takes nothing`));

      // Held, then slid onto the rest of the ticket.
      await page.mouse.move(click.x, click.y);
      await page.mouse.down();
      await sleep(700);
      await page.mouse.move(click.x, click.top - 40, { steps: 4 });
      await page.mouse.up();
      await sleep(200);
      check((await state()) === before, at(`${screen}: a press that began on a word takes nothing`));
      await show(screen);
    }

    // The keyboard on a ticket: every term on it, beside it.
    await page.mouse.move(5, 5);
    await page.keyboard.press('Tab');
    await ev((sel) => document.querySelector(sel).focus(), list);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await sleep(300);
    const keyed = await note();
    check(keyed.includes('Vice') && keyed.includes('Mult'), at(`${screen}: arrow keys on a ticket explain its terms, got "${keyed}"`));
    await show(screen);

    // A mouse on the ticket, clear of any word, opens no note and clicking still takes it.
    const art = await middle(`${list} ${screen === 'reward' ? '.offer-art' : '.price'}`);
    await page.mouse.move(art.x, art.y, { steps: 3 });
    await sleep(300);
    check((await note()) === '', at(`${screen}: the mouse on a ticket alone opens nothing`));
    await page.mouse.click(art.x, art.y);
    await sleep(300);
    check((await state()) !== before, at(`${screen}: a click on the rest of the ticket works`));
    await s.start();
  }

  // The number keys still take.
  await show('reward');
  await sleep(700);
  const held = await state();
  await page.keyboard.press('1');
  await sleep(200);
  check((await state()) !== held, at('reward: the number key still takes'));

  // A vice note, and the word in it.
  await s.start();
  await ev(() => { window.deadhand.run.value.vices.push({ id: 'knuckles', n: 0 }); });
  await show('shop');
  await ev(() => { window.deadhand.screen.value = { id: 'map' }; });
  await s.ready();
  const vice = await middle('.vicebar .vice');
  await page.mouse.move(vice.x, vice.y, { steps: 3 });
  await sleep(300);
  check((await note()).includes('Brass Knuckles'), at('map: hover describes a vice'));
  await s.noRaw(at('vice note'));
  const inside = await word('.tip', 'mult');
  check(!!inside, at('map: the vice note marks "mult"'));
  if (inside) {
    await page.mouse.move(inside.x, inside.y, { steps: 8 });
    await sleep(500);
    check((await note()).includes('The second damage number'), at(`map: a word in the vice note opens, got "${await note()}"`));
    await s.shot('desktop-vice-nested');
  }
  await page.mouse.move(5, 5);

  // The fight: hover reads, a click still throws.
  await s.start();
  await ev(() => { const d = window.deadhand; d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id); });
  await s.ready();
  await sleep(1200);
  await page.keyboard.press('e');
  await page.locator('.preview').waitFor();
  await sleep(400);
  const mult = await middle('.preview .mult');
  await page.mouse.move(mult.x, mult.y, { steps: 4 });
  await sleep(700);
  check((await note()).includes('Mult'), at(`fight: hover on the mult box explains it, got "${await note()}"`));
  check(!(await ev(() => window.deadhand.paused.value)), at('fight: hover does not pause'));
  await s.shot('desktop-fight');
  const thrown = await ev(() => window.deadhand.run.value.stats.handsPlayed);
  await page.mouse.click(mult.x, mult.y);
  await sleep(400);
  check((await ev(() => window.deadhand.run.value.stats.handsPlayed)) > thrown, at('fight: a click over the bar still throws the hand'));

  // The pause list is in the Codex's words.
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Paused' }).waitFor();
  await s.noRaw(at('pause'));
  await s.shot('desktop-pause');
  await page.keyboard.press('Escape');

  // A pad: the d-pad moves along the tickets, the note follows, A takes.
  await s.start();
  await show('reward');
  await sleep(700);
  const press = async (button) => {
    await ev((i) => { const p = window.fakePad; p.connected = true; p.timestamp++; p.buttons[i] = { pressed: true, value: 1, touched: true }; }, button);
    await sleep(120);
    await ev((i) => { const p = window.fakePad; p.timestamp++; p.buttons[i] = { pressed: false, value: 0, touched: false }; }, button);
    await sleep(250);
  };
  const untaken = await state();
  await press(15);
  await press(14);
  const padded = await note();
  check(padded.includes('Vice') && padded.includes('Mult'), at(`pad: focus on a ticket explains its terms, got "${padded}"`));
  await s.shot('desktop-pad');
  check((await state()) === untaken, at('pad: moving takes nothing'));
  await press(0);
  check((await state()) !== untaken, at('pad: A still takes'));
  await s.context.close();
}

(async () => {
  const browser = await chromium.launch();
  const runs = {
    phone: () => fingers(browser, 'phone', { width: 390, height: 844 }),
    landscape: () => fingers(browser, 'landscape', { width: 844, height: 390 }),
    desktop: () => desktop(browser),
  };
  for (const [name, run] of Object.entries(runs)) {
    if (only && only !== name) continue;
    try { await run(); } catch (e) { failures.push(`${name}: stopped by ${String(e).split('\n')[0]}`); }
  }
  await browser.close();
  for (const f of failures) console.log(`FAIL ${f}`);
  for (const e of [...new Set(errors)]) console.log(`ERROR ${e}`);
  console.log(`${passed} passed, ${failures.length} failed, ${errors.length} page errors`);
  process.exit(failures.length || errors.length ? 1 : 0);
})();
