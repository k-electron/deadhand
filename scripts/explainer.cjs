// The explainer through real input: mouse, fingers and a stand-in pad. Words explain; they never take, buy or play.
// Usage: node scripts/explainer.cjs [url] [shotDir] [only]. Needs ?debug (added here), so a build works too.
// `only` is one of: tablet, phone, desktop, phone-screens, desktop-screens, screens.
const { chromium } = require('playwright');
const { noPuter } = require('./device-only.cjs');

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

async function open(browser, viewport, touch, meta) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  await noPuter(context);
  // A pad nobody has touched until the script presses something on it.
  await context.addInitScript(() => {
    const pad = {
      id: 'Xbox 360 Controller (STANDARD GAMEPAD)', index: 0, connected: false, mapping: 'standard', timestamp: 0,
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
    };
    navigator.getGamepads = () => (pad.connected ? [pad] : [null]);
    window.fakePad = pad;
  });
  // A career already under way, so that every screen has something on it. Seeded once, not on a reload.
  if (meta) {
    await context.addInitScript((m) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('deadhand.meta', JSON.stringify(m));
    }, meta);
  }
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
  /** The Codex entries the open note is showing, whatever their wording. */
  const entries = () => ev(() => [...document.querySelectorAll('.tip [data-entry]')].map((e) => e.dataset.entry).join(' '));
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
    const bad = await ev(() => {
      const ui = document.getElementById('ui');
      const said = [ui.innerText];
      // What a screen reader or a resting mouse is told counts as said.
      for (const attr of ['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt']) {
        for (const el of ui.querySelectorAll(`[${attr}]`)) said.push(el.getAttribute(attr));
      }
      return (said.join('\n').match(/\[[a-z][^\]\n]*\]/gi) || []).join(' ');
    });
    check(!bad, `${where}: raw marks on screen ${bad}`);
  };

  return { context, page, ev, ready, finger, tap, hold, word, middle, note, entries, state, start, show, shot, noRaw };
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
    // Unless another word stands right there, one line up.
    const taken = spot && await s.page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-term]')?.dataset.term ?? 'mult', { x: spot.x, y: spot.top - 9 }) !== 'mult';
    if (spot && !taken) {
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
        const both = await s.entries();
        check(both === 'mult chips', at(`${screen}: a word in the note opens under it, got "${both}"`));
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
    check((await s.entries()) === 'mult', at(`map: a word in the vice note opens, got "${await note()}"`));
    // An unhurried hand crosses the gold on its way, and still gets there.
    await page.mouse.move(640, 700);
    await sleep(500);
    await page.mouse.move(vice.x, vice.y, { steps: 3 });
    await sleep(300);
    const again = await word('.tip', 'mult');
    for (let i = 1; again && i <= 12; i++) {
      await page.mouse.move(vice.x + (again.x - vice.x) * i / 12, vice.y + (again.y - vice.y) * i / 12);
      await sleep(70);
    }
    await sleep(400);
    check((await s.entries()) === 'mult', at(`map: a slow hand reaches the word in the vice note, got "${await note()}"`));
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

  // Clicking the button on screen throws at an enemy, not at the button.
  await ev(() => { window.deadhand.world.run.hp = 40; window.deadhand.world.player.hp = 40; });
  // Time only moves while the player does, so walk until somebody has arrived.
  await page.keyboard.down('d');
  const foe = await page.waitForFunction(() => window.deadhand.world.enemies.some((e) => !e.dead && e.spawnT <= 0), null, { timeout: 6000 }).catch(() => null);
  await page.keyboard.up('d');
  if (foe) {
    await page.keyboard.press('e');
    await sleep(200);
    const play = await middle('.act.play');
    await page.mouse.move(play.x, play.y, { steps: 6 });
    await sleep(200);
    const off = await ev(() => {
      const w = window.deadhand.world, p = w.player;
      const near = w.enemies.filter((e) => !e.dead && e.spawnT <= 0).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      const d = Math.atan2(near.y - p.y, near.x - p.x) - p.aim;
      return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    });
    check(off < 0.1, at(`fight: over the Play button the aim is on the nearest enemy, got ${off.toFixed(2)} rad off`));
  } else check(false, at('fight: an enemy arrived to aim at'));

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

const CAREER = {
  version: 3, runs: 4, markers: 80, totals: { played: 4, losses: 3 }, contracts: ['sore'], unlocked: ['vice:grudge'],
};

/** Every screen for raw marks, and what a newcomer pressed in vain: a room, the A, a band, the fight's own figures. */
async function screens(browser, name, viewport, touch) {
  const s = await open(browser, viewport, touch, CAREER);
  const { page, ev, ready, tap, middle, note, state } = s;
  const at = (what) => `${name}: ${what}`;
  const settle = async (ms = 250) => { await ready(); await sleep(ms); };
  // Halfway down the edge: the corner is the pause button in a fight.
  const away = async () => { if (touch) await tap(viewport.width - 3, viewport.height / 2); else await page.mouse.move(3, 3); await sleep(500); };
  /** Asks about a thing: a tap, or a mouse resting on it. */
  const ask = async (selector, nth = 0) => {
    await away();
    const p = await middle(selector, nth);
    if (touch) await tap(p.x, p.y);
    else await page.mouse.move(p.x, p.y, { steps: 4 });
    await sleep(700);
    return note();
  };

  for (const id of ['title', 'setup', 'board', 'parlour', 'perks', 'bar', 'gunsmith', 'codex']) {
    await ev((i) => window.deadhand.goto(i), id);
    await settle();
    await s.noRaw(at(id));
  }

  // The map. A seed whose first act has marked doors.
  const toMap = () => ev(() => {
    const d = window.deadhand;
    d.startRun({ character: 'gunslinger', stake: 0, seed: 'marks', daily: false, sidearm: 'peacemaker', deckId: 'standard', sidegrade: false });
    d.run.value.hp = d.run.value.maxHp = 30;
  });
  /** Stands under the first marked door, so it is in reach. */
  const underDoor = async () => {
    await toMap();
    await settle();
    const id = Number(await page.locator('button.marked-door').first().getAttribute('data-door'));
    await ev((door) => {
      const d = window.deadhand;
      const r = d.run.value;
      const from = r.map.nodes.find((n) => n.next.includes(door));
      r.nodeId = from.id;
      r.visited = [from.id];
      d.screen.value = { id: 'title' };
      setTimeout(() => { d.screen.value = { id: 'map' }; }, 60);
    }, id);
    await sleep(200);
    await settle();
    return id;
  };

  await toMap();
  await settle();
  await s.noRaw(at('map'));
  const before = await state();
  const elite = await ask('span.node.k-elite');
  check(elite.includes('Elite') && elite.includes('vice'), at(`map: an elite room out of reach says what it is, got "${elite}"`));
  check((await state()) === before, at('map: asking about a room goes nowhere'));
  await s.noRaw(at('room note'));

  let door = await underDoor();
  await s.noRaw(at('map with a door in reach'));
  const room = `button.node[data-node="${door}"]`;
  await page.locator(room).click();
  const dialog = page.getByRole('dialog', { name: 'Which fight?' });
  check(await dialog.isVisible(), at('a room with a door in reach asks which fight'));
  check((await ev(() => window.deadhand.screen.value.id)) === 'map', at('and goes nowhere yet'));
  await s.noRaw(at('door question'));
  await s.shot(`${name}-door-ask`);
  await settle(500);
  await dialog.getByRole('button', { name: /Ordinary fight/ }).click();
  await settle(600);
  check(await ev((id) => window.deadhand.screen.value.id === 'combat' && !window.deadhand.world.marked && window.deadhand.run.value.nodeId === id, door), at('"Ordinary fight" is the ordinary fight'));

  door = await underDoor();
  await page.locator(room).click();
  await settle(500);
  await dialog.getByRole('button', { name: /Marked door/ }).click();
  await settle(900);
  check(await ev(() => window.deadhand.screen.value.id === 'combat' && window.deadhand.world.marked), at('"Marked door" is the marked fight'));
  check(await page.locator('.hud .ace-room').isVisible(), at('the marked fight says it is the Ace room'));
  await s.noRaw(at('marked fight'));

  // The fight's figures answer, and nothing about the fight changes for it.
  const fight = () => ev(() => {
    const w = window.deadhand.world;
    return JSON.stringify([window.deadhand.paused.value, w.hand.selected.length, w.hand.discardsLeft, document.activeElement.tagName]);
  });
  const calm = await fight();
  for (const [selector, say] of [['.hud .ace-room', 'Marked door'], ['.hud .pips', 'Health'], ['.hud .dashes', 'Dash'], ['.hud .sidearm-hud', 'gun'], ['.hud .wave', 'Wave']]) {
    const told = await ask(selector);
    check(told.toLowerCase().includes(say.toLowerCase()), at(`fight: ${selector} explains itself, got "${told}"`));
  }
  check((await fight()) === calm, at('fight: none of that pauses, picks, throws or takes focus'));
  await s.noRaw(at('fight note'));
  // Time is nearly still, so the elite of the first wave needs a moment of movement to appear.
  await away();
  await page.keyboard.down('d');
  await page.waitForTimeout(2500);
  await page.keyboard.up('d');
  const power = page.locator('.hud .powers b').first();
  check(await power.count() > 0, at('an elite in the room has its power named'));
  if (await power.count()) {
    const told = await ask('.hud .powers b');
    check(told.includes('elite power'), at(`fight: the power's name explains it, got "${told}"`));
  }
  await s.shot(`${name}-marked-fight`);

  // The buttons of the fight say what they are for: a tap where a tap does nothing, a long press where it only picks.
  await away();
  const discards = () => ev(() => window.deadhand.world.hand.discardsLeft);
  await ev(() => { window.deadhand.world.hand.selected.length = 0; });
  await settle(300);
  const spare = await discards();
  await ask('.hud .act.discard');
  check((await s.entries()) === 'discard' && (await note()).includes('you kill give you 1 back'), at(`fight: an idle Discard says how discards come back, got "${await note()}"`));
  check((await discards()) === spare, at('fight: asking spends nothing'));
  await away();
  if (touch) {
    const b = await s.middle('.hud .act.best');
    await s.hold(b.x, b.y);
  } else await ask('.hud .act.best');
  check((await s.entries()) === 'pick-best', at(`fight: Pick best says what it does, got "${await note()}"`));
  await away();

  // What a thief took is written under the gold, and a discard coming back is said.
  await ev(() => { const w = window.deadhand.world; w.enemies.find((e) => !e.dead).data.stolen = 6; w.hand.discardsLeft++; });
  await settle(400);
  check((await ev(() => document.querySelector('.hud .stolen')?.textContent ?? '')).includes('6 gold'), at('fight: stolen gold is written under the gold'));
  check((await ev(() => document.querySelector('.hud .toasts').textContent)).includes('+1 discard'), at('fight: a discard that comes back is said'));
  await s.noRaw(at('fight buttons'));

  await ev(() => window.deadhand.setPaused(true));
  await settle();
  await s.noRaw(at('pause'));
  await ev(() => window.deadhand.setPaused(false));

  // Winning behind the door shows the Ace; a band on a card says what it does.
  await toMap();
  await settle();
  await ev((card) => {
    const d = window.deadhand;
    const r = d.run.value;
    r.aces = [1];
    r.door = r.nodeId = 9;
    d.screen.value = { id: 'reward', gold: 10, taken: false, choices: [{ kind: 'card', card }, { kind: 'vice', viceId: 'knuckles' }, { kind: 'trick', hand: 'pair' }] };
  }, CARD);
  await settle(900);
  check(await page.locator('.ace-won').isVisible(), at('winning behind a door shows the Ace'));
  await s.noRaw(at('reward with an Ace'));
  await s.shot(`${name}-ace-won`);
  const untaken = await state();
  const band = await ask('.offer .foil-tag');
  check(band.includes('Gilded'), at(`a card's foil band explains itself, got "${band}"`));
  check((await state()) === untaken, at('asking about a band takes nothing'));
  if (!touch) {
    const p = await middle('.offer .foil-tag');
    await page.mouse.click(p.x, p.y);
    await sleep(300);
    check((await state()) !== untaken, at("a mouse's click on the band still takes the card"));
  }

  for (const [id, view] of [
    ['shop', { id: 'shop', message: '', shop: SHOP }],
    ['rest', { id: 'rest' }],
    ['event', { id: 'event', event: { id: 'furnace', title: 'The Furnace Room', text: 'The stoker feeds the fire.', choices: [{ label: 'Reach in', detail: 'Give two cards a [glass|Glass foil].' }] } }],
    ['end', { id: 'end', won: false, markers: 19, unlocked: [], done: ['sore'], mastery: { character: 'gunslinger', gained: 75, from: 1, to: 2, xp: 75, prizes: ['10 markers'] } }],
  ]) {
    await toMap();
    await settle();
    await ev((v) => { window.deadhand.screen.value = structuredClone(v); }, view);
    await settle(600);
    await s.noRaw(at(id));
  }
  await toMap();
  await settle();
  await page.locator('.deck-button').click();
  await settle();
  await s.noRaw(at('deck'));
  await s.context.close();
}

/** A note often lies over something that acts. A finger on the note is for the note: nothing behind it may move. */
async function guarded(browser, name, viewport) {
  const s = await open(browser, viewport, true, CAREER);
  const { page, ev, ready, tap, hold, middle, note, state } = s;
  const at = (what) => `${name}: ${what}`;
  const settle = async (ms = 250) => { await ready(); await sleep(ms); };
  const word = async (selector) => {
    const p = await middle(selector);
    await tap(p.x, p.y);
    await sleep(500);
  };
  /** Lays the open note over `target` and taps in its margin there: the target must hear nothing of it. */
  const over = async (surface, target) => {
    check((await note()) !== '', at(`${surface}: a note is open to lay over something`));
    await target.scrollIntoViewIfNeeded();
    await sleep(300);
    const b = await target.boundingBox();
    const x = b.x + b.width / 2;
    // Near its foot, clear of the words on it: there a finger means the thing and no word.
    const y = b.y + b.height - 10;
    await target.evaluate((el) => {
      window.heard = 0;
      // The fight's buttons act as the finger lands; the rest on the click.
      const acts = el.matches('.hud .act') ? 'pointerdown' : 'click';
      el.addEventListener(acts, () => { window.heard++; });
    });
    const lies = await ev(([x, y]) => {
      const tip = document.querySelector('.tip');
      if (!tip) return false;
      const area = tip.parentElement.getBoundingClientRect();
      tip.style.translate = `${x - area.x - 6}px ${y - area.y - 6}px`;
      const r = tip.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }, [x, y]);
    await sleep(100);
    const before = await state();
    await tap(x, y);
    await sleep(600);
    check(lies, at(`${surface}: the note was laid over its target`));
    check((await ev(() => window.heard)) === 0 && (await state()) === before, at(`${surface}: a tap inside a note does nothing to what is behind it`));
  };

  // A thumb that lands as a screen comes up was on its way to walk: resting there, it opens and takes nothing.
  await s.start();
  await s.show('reward');
  await sleep(800);
  // Measured while it stands, so that nothing waits on the next one to settle.
  const early = await middle('.offers .offer .offer-note, .offers .offer .offer-text');
  const untaken = await state();
  await ev(() => { const d = window.deadhand; const was = d.screen.value; d.screen.value = { id: 'map' }; setTimeout(() => { d.screen.value = was; }, 50); });
  // Just past the screen's own guard against presses, where a long press used to open its note.
  await sleep(750);
  await hold(early.x, early.y);
  check((await note()) === '', at(`reward: a finger that lands as it comes up opens nothing, got "${await note()}"`));
  check((await state()) === untaken, at('reward: and takes nothing'));
  await sleep(300);
  await hold(early.x, early.y);
  check((await note()) !== '' && (await state()) === untaken, at('reward: a long press once it stands there still explains'));

  await s.start();
  await s.show('reward');
  await sleep(800);
  await word('.offers .offer [data-term="mult"]');
  await over('reward', page.locator('.offers .offer').nth(1));

  await s.start();
  await s.show('shop');
  await sleep(800);
  await word('.stock .offer [data-term="mult"]');
  await over('shop', page.locator('.stock .offer').nth(1));

  await s.start();
  await ev(() => { window.deadhand.screen.value = { id: 'rest' }; });
  await settle(800);
  await word('.choice [data-term="health"]');
  await over('rest', page.locator('.choice').nth(1));

  await s.start();
  await ev(() => { window.deadhand.screen.value = { id: 'event', event: { id: 'furnace', title: 'The Furnace Room', text: 'The stoker takes cards.', choices: [{ label: 'Reach in', detail: 'Lose 1 [health].' }, { label: 'Tip him', detail: 'Pay 20 gold. Remove 1 card.' }] } }; });
  await settle(800);
  await word('.choice [data-term="health"]');
  await over('event', page.locator('.choice').nth(1));

  await ev(() => window.deadhand.goto('setup'));
  await settle(800);
  await word('.screen-setup [data-term]');
  await over('setup', page.getByRole('button', { name: /Start run/ }));

  await ev(() => window.deadhand.startRun({ character: 'gunslinger', stake: 0, seed: 'marks', daily: false, sidearm: 'peacemaker', deckId: 'standard', sidegrade: false }));
  await settle(800);
  await word('span.node.k-elite');
  await over('map', page.locator('button.node.open').first());

  // The fight: a note held up from one button, over another that acts as the finger lands.
  await ev(() => { const d = window.deadhand; d.run.value.hp = d.run.value.maxHp = 30; d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id); });
  await settle(900);
  const best = await middle('.hud .act.best');
  await hold(best.x, best.y);
  await over('fight', page.locator('.hud .act.discard'));

  // The lesson's reward sheet, where a tap on a word in the note once took the reward.
  await ev(() => window.deadhand.goto('title'));
  await settle();
  await page.getByRole('button', { name: /Learn to play/ }).click();
  await settle(900);
  const taken = page.locator('.lesson-sheet button', { hasText: 'Take it' });
  for (let i = 0; i < 12 && !(await taken.count()); i++) {
    await page.getByRole('button', { name: 'Skip step' }).first().click();
    await sleep(700);
  }
  await sleep(900);
  await word('.lesson-sheet [data-term="mult"]');
  await over('lesson sheet', taken);
  await s.context.close();
}

(async () => {
  const browser = await chromium.launch();
  const runs = {
    'phone-screens': () => screens(browser, 'phone-screens', { width: 844, height: 390 }, true),
    'desktop-screens': () => screens(browser, 'desktop-screens', { width: 1280, height: 720 }, false),
    'taps-screens': () => guarded(browser, 'taps', { width: 844, height: 390 }),
    tablet: () => fingers(browser, 'tablet', { width: 1133, height: 744 }),
    phone: () => fingers(browser, 'phone', { width: 844, height: 390 }),
    desktop: () => desktop(browser),
  };
  for (const [name, run] of Object.entries(runs)) {
    if (only && only !== name && !(only === 'screens' && name.endsWith('-screens'))) continue;
    try { await run(); } catch (e) { failures.push(`${name}: stopped by ${String(e).split('\n')[0]}`); }
  }
  await browser.close();
  for (const f of failures) console.log(`FAIL ${f}`);
  for (const e of [...new Set(errors)]) console.log(`ERROR ${e}`);
  console.log(`${passed} passed, ${failures.length} failed, ${errors.length} page errors`);
  process.exit(failures.length || errors.length ? 1 : 0);
})();
