// Every screen at five window sizes and three text sizes, checked for text and controls that are clipped,
// overlap, run off the screen or lie under something else.
// Usage: node scripts/layout.cjs [url] [screenshotDir] [sizeFilter]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const url = new URL(process.argv[2] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const shots = process.argv[3];
const only = process.argv[4];
if (shots) fs.mkdirSync(shots, { recursive: true });

const SIZES = [[1280, 720, false], [1024, 640, false], [390, 844, true], [375, 667, true], [844, 390, true]]
  .filter(([w, h]) => !only || only === `${w}x${h}`);
const TEXT = [0, 1, 2];

const source = (file) => fs.readFileSync(path.join(__dirname, '..', 'src', 'run', file), 'utf8');
const ids = (file, re) => [...source(file).matchAll(re)].map((m) => m[1]);
const VICE_IDS = ids('vices.ts', /\bvice\('([a-z_]+)'/g);
const CONTRACT_IDS = ids('contracts.ts', /\bid: '([a-z0-9_]+)'/g);
const CHARACTERS = ['gunslinger', 'counter', 'widow', 'cheat', 'undertaker', 'heiress'];

/** A save with most of the game open, so the screens carry as much as they ever will. */
const veteran = {
  version: 3, characters: CHARACTERS, contracts: CONTRACT_IDS.slice(0, 14), seenVices: VICE_IDS.slice(0, 30),
  stakes: Object.fromEntries(CHARACTERS.map((c) => [c, 8])), mastery: Object.fromEntries(CHARACTERS.map((c) => [c, 9000])),
  markers: 4321, runs: 57, wins: 9, bestAct: 3, bestHit: 123456,
  history: Array.from({ length: 8 }, (_, i) => ({
    seed: `LAYOUT${i}`, character: CHARACTERS[i % 6], stake: 8, won: i % 2 === 0, act: 3, rooms: 21, bestHit: 123456,
    vices: VICE_IDS.slice(0, 6), date: '2026-01-01', daily: false, weekly: false,
  })),
};

/** Runs in the page. Looks only at the topmost layer, which is the one being used. */
function inspect() {
  const app = document.querySelector('.deadhand');
  // A new screen ignores presses for a moment, which would also hide it from elementFromPoint.
  app.classList.remove('guarding');
  const layers = app.querySelectorAll(':scope > .layer');
  const top = layers[layers.length - 1];
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const out = [];
  const name = (el) => {
    const label = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''} "${label}"`;
  };
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const items = [];
  const seen = new Set();
  const add = (el, rects, control) => {
    for (const r of rects) if (r.width > 1 && r.height > 1) items.push({ el, control, r: { l: r.left, t: r.top, r: r.right, b: r.bottom } });
  };
  for (const el of top.querySelectorAll('button, input, select, a[href], [tabindex="0"], [role="button"]')) {
    if (shown(el)) { add(el, [el.getBoundingClientRect()], true); seen.add(el); }
  }
  // A card face and a piece of lettering are one thing each; what is inside them is drawn, not laid out.
  for (const el of top.querySelectorAll('.cut, .face')) {
    if (shown(el) && !el.parentElement.closest('.face, .cut')) add(el, [el.getBoundingClientRect()], false);
  }
  const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const el = node.parentElement;
    if (!node.textContent.trim() || el.closest('.face, .cut, svg, option') || !shown(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    add(el, [...range.getClientRects()], false);
  }

  for (const item of items) {
    const { el, r } = item;
    const what = name(el);
    // What can actually be seen of it: cut down by every box that clips or scrolls.
    const seenBox = { ...r };
    let scrollsX = false;
    let scrollsY = false;
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const box = a.getBoundingClientRect();
      for (const [overflow, lo, hi, scroller] of [[s.overflowX, 'l', 'r', 'X'], [s.overflowY, 't', 'b', 'Y']]) {
        if (overflow === 'visible') continue;
        const from = scroller === 'X' ? box.left : box.top;
        const to = scroller === 'X' ? box.right : box.bottom;
        const over = r[lo] < from - 1.5 || r[hi] > to + 1.5;
        const reachable = (overflow === 'auto' || overflow === 'scroll')
          && (scroller === 'X' ? a.scrollWidth > a.clientWidth + 1 : a.scrollHeight > a.clientHeight + 1);
        if (reachable) { if (scroller === 'X') scrollsX = a; else scrollsY = true; }
        else if (over && !(scroller === 'X' ? scrollsX : scrollsY)) out.push(`clipped: ${what} by ${name(a).split(' ')[0]} (${scroller})`);
        seenBox[lo] = Math.max(seenBox[lo], from);
        seenBox[hi] = Math.min(seenBox[hi], to);
      }
    }
    if (!scrollsX && (r.l < -1.5 || r.r > vw + 1.5)) out.push(`off screen sideways: ${what}`);
    if (!scrollsY && (r.t < -1.5 || r.b > vh + 1.5)) out.push(`off screen: ${what}`);
    if (scrollsX && !scrollsX.matches('.board-scroll')) out.push(`sideways scroll: ${name(scrollsX).split(' ')[0]} for ${what}`);
    // Spilling out of the button or paper it is printed on.
    const paper = el.parentElement?.closest('button, .sheet');
    if (paper && !item.control && !el.closest('.tip, .hand-card')) {
      const p = paper.getBoundingClientRect();
      if (r.l < p.left - 2 || r.r > p.right + 2) out.push(`spills: ${what} out of ${name(paper).split(' ')[0]}`);
    }
    seenBox.l = Math.max(seenBox.l, 0); seenBox.t = Math.max(seenBox.t, 0);
    seenBox.r = Math.min(seenBox.r, vw); seenBox.b = Math.min(seenBox.b, vh);
    item.seen = seenBox.r - seenBox.l > 2 && seenBox.b - seenBox.t > 2 ? seenBox : null;
  }

  // Laid over each other on purpose: a marked door on its room, the count on the draw pile, and cards fanned out.
  const together = (a, b, box) => a.el.closest(box) && a.el.closest(box) === b.el.closest(box);
  const pinned = (a, b) => (a.el.matches('.marked-door') && b.el.closest('.node')) || (b.el.matches('.marked-door') && a.el.closest('.node'))
    || ['.pile', '.fan', '.example', '.hand'].some((box) => together(a, b, box));
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (!a.seen || !b.seen || a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el) || pinned(a, b)) continue;
      const w = Math.min(a.seen.r, b.seen.r) - Math.max(a.seen.l, b.seen.l);
      const h = Math.min(a.seen.b, b.seen.b) - Math.max(a.seen.t, b.seen.t);
      if (w > 3 && h > 4) out.push(`overlap: ${name(a.el)} and ${name(b.el)} (${Math.round(w)}x${Math.round(h)})`);
    }
  }
  for (const item of items) {
    if (!item.control || !item.seen) continue;
    const s = item.seen;
    // A sliver left at the edge of a scrolled box says nothing about what lies on top.
    if ((s.r - s.l) * (s.b - s.t) < (item.r.r - item.r.l) * (item.r.b - item.r.t) / 2) continue;
    const hit = document.elementFromPoint((s.l + s.r) / 2, (s.t + s.b) / 2);
    if (hit && !item.el.contains(hit) && !hit.contains(item.el) && !(item.el.matches('.node') && hit.closest('.marked-door'))) {
      out.push(`covered: ${name(item.el)} by ${name(hit)}`);
    }
  }
  // The ways out and on, and what the player holds, are there to be seen without scrolling for them.
  for (const el of top.querySelectorAll('.dossier button, .dossier .vice, .has-foot > :last-child button, .pick-foot button')) {
    const box = el.getBoundingClientRect();
    const hold = el.closest('.dossier') ?? app;
    const within = hold.getBoundingClientRect();
    if (shown(el) && (box.top < within.top - 1 || box.bottom > Math.min(within.bottom, vh) + 1)) out.push(`needs scrolling: ${name(el)}`);
  }
  return [...new Set(out)];
}

/** Each entry puts the game on a screen; `press` then clicks buttons by their text, for the layers over it. */
function scenes(fresh, touch) {
  const run = (patch = {}) => `d.startRun({ character: 'gunslinger', stake: 0, seed: 'layout' }); const r = d.run.value; ${fresh ? '' : `
    r.gold = 999; r.aces = [1]; r.blood = 7; r.hp = 3;
    r.vices = ${JSON.stringify(['cold_sweat', 'burn_evidence', 'gravedigger', 'nine_fingers', 'body_count', 'heart_on_back'].map((id) => ({ id, n: 12 })))};`} ${JSON.stringify(patch) === '{}' ? '' : `Object.assign(r, ${JSON.stringify(patch)});`}`;
  const enter = (kind) => `${run()} const first = r.map.nodes.filter((n) => n.row === 0); first.forEach((n) => { n.kind = '${kind}'; }); d.chooseNode(first[0].id);`;
  const to = (screen) => `d.goto('${screen}');`;
  const end = (won, extra) => `${run()} r.stats.bestHit = 123456; r.stats.handCounts = { high: 89, straightFlush: 3 }; r.stats.goldEarned = 66300; r.stats.worldTime = 1390;
    ${won ? '' : "r.killedBy = { how: 'slug', by: null };"}
    d.screen.value = Object.assign({ id: 'end', won: ${won}, markers: 190, unlocked: [], done: [] }, ${JSON.stringify(extra)});`;
  const first = [
    ['title', to('title')],
    ['setup', to('setup')],
    ['map', run()],
    ['fight', enter('fight')],
    ['defeat', end(false, { markers: 6 })],
  ];
  if (fresh) return first;
  const offers = [{ kind: 'vice', viceId: 'cutthroat_waltz' }, { kind: 'trick', hand: 'straightFlush' }, { kind: 'card', card: { id: 900, rank: 12, suit: 'H', foil: 'glass' } }];
  const reward = (vices) => `${run()} ${vices} d.screen.value = { id: 'reward', gold: 137, choices: ${JSON.stringify(offers)}, taken: false };`;
  return [
    ...first,
    ['parlour', to('parlour')],
    ['perks', to('perks')],
    ['codex-hands', to('codex')],
    ['codex-vices', to('codex'), ['Vices']],
    ['codex-enemies', to('codex'), ['Enemies']],
    ['codex-runs', to('codex'), ['Runs']],
    ['board', to('board')],
    ['bar', to('bar')],
    ['gunsmith', to('gunsmith')],
    ['menu', run(), ['Menu']],
    ['deck', run(), ['Deck:']],
    ['settings', run(), ['Menu', 'Settings']],
    ['controls', run(), ['Menu', 'Settings', 'Controls']],
    // By way of another screen, so no sheet from the scene before is still up over the title.
    ['settings-title', `${run()} d.goto('title');`, ['Settings']],
    ['transfer', `${run()} d.goto('title');`, ['Settings', 'Move progress']],
    // Only a phone or tablet is offered the home screen.
    ...(touch ? [['install', `${run()} d.goto('title');`, ['Add to home screen']]] : []),
    ['confirm', run(), ['Menu', 'Abandon']],
    ['paused', `${enter('fight')} d.setPaused(true);`],
    ['reward', reward('r.vices.length = 2;')],
    ['reward-full', reward(''), ['Cutthroat']],
    ['shop', enter('shop')],
    ['pick', `${enter('shop')} d.buyRemoval();`],
    ['rest', enter('rest')],
    ['event', enter('event')],
    ['victory', end(true, {
      stairs: true, unlocked: ['Stake 8 for The Undertaker', 'The Card Counter'], done: CONTRACT_IDS.slice(0, 5),
      mastery: { character: 'gunslinger', gained: 560, from: 3, to: 6, xp: 40, prizes: ['10 markers', 'Court Deck', 'Side-grade: Fast Hands', '20 markers'] },
    })],
    ['stairs', `${run()} r.beyond = { mode: 'stairs', floor: 0, choosing: false }; d.screen.value = { id: 'map' };`],
    ['laws', `${run()} r.beyond = { mode: 'endless', floor: 2, choosing: true }; r.laws = ['double']; d.screen.value = { id: 'map' };`],
  ];
}

async function sweep(browser, [width, height, touch], fresh, text, problems) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  await context.addInitScript(({ meta, text }) => {
    // Only text and controls are measured, and painting the arena is most of the time a run takes.
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const call of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[call]) gl.prototype[call] = () => {};
    }
    localStorage.clear();
    localStorage.setItem('deadhand.access', JSON.stringify({ text }));
    if (meta) localStorage.setItem('deadhand.meta', JSON.stringify(meta));
  }, { meta: fresh ? null : veteran, text });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const tag = `${width}x${height} text${text}${fresh ? ' new' : ''}`;
  page.on('pageerror', (e) => problems.push(`${tag}: page error ${e}`));
  await page.goto(url.href);
  await page.waitForFunction(() => window.deadhand);
  // Unlock toasts pass by themselves; animations would be measured half way.
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; } .deadhand .unlocks { display: none !important; }' });
  for (const [screen, code, press = []] of scenes(fresh, touch)) {
    try {
      await page.evaluate((code) => {
        const d = window.deadhand;
        d.goto('title');
        new Function('d', code)(d);
        d.rev.value++;
      }, code);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      for (const label of press) {
        await page.evaluate((label) => {
          const all = document.querySelectorAll('.deadhand > .layer:last-of-type button, .deadhand .layer:not([inert]) button');
          const hit = [...all].find((b) => (b.textContent.trim() || b.getAttribute('aria-label') || '').includes(label) || (b.getAttribute('aria-label') ?? '').includes(label));
          if (!hit) throw new Error(`no button "${label}"`);
          window.__press = hit;
        }, label);
        await page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
        await page.evaluate(() => window.__press.click());
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
      for (const found of await page.evaluate(inspect)) problems.push(`${tag} ${screen}: ${found}`);
      if (shots) await page.screenshot({ path: path.join(shots, `${screen}-${width}x${height}-t${text}${fresh ? '-new' : ''}.png`) });
    } catch (e) {
      problems.push(`${tag} ${screen}: check failed, ${String(e.message).split('\n')[0]}`);
    }
  }
  await context.close();
}

(async () => {
  const started = Date.now();
  const browser = await chromium.launch();
  const problems = [];
  // One window size to a tab, side by side; its text sizes and saves one after another.
  await Promise.all(SIZES.map(async (size) => {
    for (const text of TEXT) {
      await sweep(browser, size, false, text, problems);
      await sweep(browser, size, true, text, problems);
    }
  }));
  await browser.close();
  console.log(problems.sort().join('\n'));
  console.log(`${problems.length} problems in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(problems.length ? 1 : 0);
})();
