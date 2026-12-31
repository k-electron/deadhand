// Every screen at five window sizes and three text sizes, checked for text and controls that are clipped,
// overlap, run off the screen or lie under something else; for descriptions that do not sit beside what they
// describe; for rows of tickets that do not line up; and for a boss fight's HUD with its boxes on one another.
// Usage: node scripts/layout.cjs [url] [screenshotDir] [sizeFilter] [codex: only the Codex's pages]
// `phones` as the last argument goes round real phones and tablets instead, each with its notch, its browser's bars and
// a font like its own, and also looks for things a few pixels out of place. The filter is then part of a phone's name.
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const { knowledge, saves } = require('./codex-saves.cjs');
const { noPuter } = require('./device-only.cjs');

const url = new URL(process.argv[2] || 'http://localhost:5180/');
url.searchParams.set('debug', '1');
const shots = process.argv[3];
const only = process.argv[4];
const part = process.argv[5];
if (shots) fs.mkdirSync(shots, { recursive: true });

const SIZES = [[1280, 720, false], [1024, 640, false], [1133, 744, true], [667, 375, true], [844, 390, true]]
  .filter(([w, h]) => !only || only === `${w}x${h}`);
const TEXT = [0, 1, 2];

/** Name, width, height, notch (top, right, bottom, left). What is left of the screen when a browser's bars are up has no notch. */
const PHONES = [
  ['ios-se1', 320, 568], ['ios-se-bars', 375, 553], ['ios-se', 375, 667], ['ios-mini', 375, 812, [50, 0, 34, 0]], ['ios-bars', 390, 664],
  ['ios-14', 390, 844, [47, 0, 34, 0]], ['ios-15', 393, 852, [59, 0, 34, 0]], ['ios-16pro', 402, 874, [62, 0, 34, 0]], ['ios-xr', 414, 896, [48, 0, 34, 0]],
  ['ios-max', 430, 932, [59, 0, 34, 0]], ['ios-17max', 440, 956, [62, 0, 34, 0]],
  // How iOS opens a home screen app until the page makes it grow: a status bar short, with the notch still counted.
  ['ios-17max-short', 440, 894, [62, 0, 34, 0]], ['ios-pad', 820, 1180, [24, 0, 20, 0]],
  ['droid-small', 360, 640], ['droid-bars', 360, 668], ['droid-s', 360, 780, [32, 0, 0, 0]], ['droid-pixel-bars', 412, 732],
  ['droid-pixel', 412, 915, [40, 0, 24, 0]], ['droid-fold', 344, 882, [36, 0, 0, 0]], ['droid-unfold', 673, 841, [36, 0, 0, 0]], ['desk-tall', 700, 900],
  ['wide-droid-unfold', 841, 673, [36, 0, 0, 0]], ['wide-ios-padmini', 1133, 744, [24, 0, 20, 0]],
  ['wide-se1', 568, 320], ['wide-droid-small', 640, 360], ['wide-ios-se', 667, 375], ['wide-droid-s', 780, 360, [0, 0, 0, 32]],
  ['wide-ios-mini', 812, 375, [0, 50, 21, 50]], ['wide-ios-bars', 750, 342], ['wide-ios-15', 852, 393, [0, 59, 21, 59]], ['wide-droid-pixel', 915, 412, [0, 24, 0, 40]],
  ['wide-ios-17max', 956, 440, [0, 62, 21, 62]], ['wide-ios-pad', 1180, 820, [24, 0, 20, 0]],
].filter(([name]) => !only || only.split(',').some((x) => name === x));

/** iPhones draw the game in Avenir Next, which only Apple has; Nunito Sans in its line height is the nearest free one. */
const fontFace = (ios) => {
  const [dir, file, family, extra] = ios
    ? ['nunito-sans', 'nunito-sans-latin-wght-normal.woff2', 'Avenir Next', 'ascent-override: 100%; descent-override: 36.6%; line-gap-override: 0%; size-adjust: 103%;']
    : ['roboto', 'roboto-latin-wght-normal.woff2', 'Avenir Next', ''];
  const data = fs.readFileSync(path.join(__dirname, '..', 'node_modules', '@fontsource-variable', dir, 'files', file)).toString('base64');
  return `@font-face { font-family: '${family}'; font-weight: 100 1000; src: url(data:font/woff2;base64,${data}) format('woff2'); ${extra} }`;
};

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
  const safe = window.__safe ?? { t: 0, r: 0, b: 0, l: 0 };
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
    // Words for a screen reader alone are clipped to nothing on purpose.
    if (!node.textContent.trim() || el.closest('.face, .cut, svg, option, .coach-live') || !shown(el)) continue;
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
    // What is read or pressed also keeps out of a notch's way; the table behind may run under it.
    if (!scrollsX && (r.l < safe.l - 1.5 || r.r > vw - safe.r + 1.5)) out.push(`off screen sideways: ${what}`);
    if (!scrollsY && (r.t < safe.t - 1.5 || r.b > vh - safe.b + 1.5)) out.push(`off screen: ${what}`);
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

/** Runs in the page: how rows of like things sit together, and the few places where one thing was drawn over another. */
function tidy() {
  const layers = document.querySelectorAll('.deadhand > .layer');
  const top = layers[layers.length - 1];
  const out = [];
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const name = (el) => `${el.classList[0] ?? el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
  // Each container of like things, with the narrowest an item of it can sensibly be.
  const grids = [['.stock', 126], ['.offers', 230], ['.vicebar', 44], ['.pips', 0], ['.vice-strip', 0], ['.deck-grid ul', 40], ['.deck-grid', 40],
    ['.perk-grid', 200], ['.contract-grid', 220], ['.vice-grid', 180], ['.enemy-grid', 180], ['.done-grid', 150], ['.pour-grid', 200],
    ['.run-log', 240], ['.characters', 150], ['.pick-row', 96], ['.stake-row', 46], ['.parlour-room', 130], ['.stairs-ways', 260], ['.tabs', 70]];
  for (const [selector, least] of grids) {
    for (const box of top.querySelectorAll(selector)) {
      const items = [...box.children].filter((el) => shown(el) && el.getBoundingClientRect().width > 1);
      // A list of suit rows is judged row by row, not as a list of rows.
      if (items.length < 2 || box.querySelector(':scope > li > ul')) continue;
      const rows = [];
      for (const el of items) {
        const r = el.getBoundingClientRect();
        const row = rows.find((x) => Math.abs(x.mid - (r.top + r.bottom) / 2) < Math.min(x.height, r.height) / 2);
        if (row) row.items.push(el);
        else rows.push({ mid: (r.top + r.bottom) / 2, height: r.height, items: [el] });
      }
      const last = rows[rows.length - 1];
      if (rows.length > 1 && last.items.length === 1 && rows[0].items.length > 1) {
        const k = rows[0].items.length;
        const gap = parseFloat(getComputedStyle(box).columnGap) || 0;
        const zoom = box.offsetWidth ? box.getBoundingClientRect().width / box.offsetWidth : 1;
        const room = box.parentElement.getBoundingClientRect().width;
        // A lone item spread across the whole row is a choice; one left in a corner is not.
        const spread = last.items[0].getBoundingClientRect().width > items[0].getBoundingClientRect().width * 1.5;
        const centred = Math.abs((last.items[0].getBoundingClientRect().left + last.items[0].getBoundingClientRect().right) / 2 - (box.getBoundingClientRect().left + box.getBoundingClientRect().right) / 2) < 4;
        if (!spread && !centred && (k + 1) * least * zoom + k * gap * zoom <= room + 1) out.push(`lone item: ${selector} ${rows.map((x) => x.items.length).join('+')}`);
      }
      if (selector === '.vicebar' && rows.length > 1 && rows[0].items.length - last.items.length > 1) out.push(`uneven rows: ${selector} ${rows.map((x) => x.items.length).join('+')}`);
      if (!['.stock', '.offers', '.contract-grid', '.perk-grid', '.pour-grid', '.vice-grid', '.enemy-grid', '.characters', '.stairs-ways', '.parlour-room'].includes(selector)) continue;
      // Tickets in one row: one top, one height, one price line. Layout boxes, so a lift or a tilt is not counted.
      for (const row of rows) {
        const tickets = row.items.map((li) => (li.matches('li') && li.firstElementChild && selector !== '.perk-grid' && selector !== '.contract-grid' ? li.firstElementChild : li));
        if (tickets.length < 2 || (selector === '.offers' && tickets[0].offsetWidth > box.offsetWidth * 0.8)) continue;
        const spread = (values) => Math.max(...values) - Math.min(...values);
        if (selector !== '.parlour-room') {
          if (spread(tickets.map((t) => t.offsetTop)) > 1.5) out.push(`ragged tops: ${selector} ${spread(tickets.map((t) => t.offsetTop))}px`);
          if (spread(tickets.map((t) => t.offsetHeight)) > 1.5) out.push(`ragged heights: ${selector} ${tickets.map((t) => t.offsetHeight).join(' ')}`);
        }
        // Where the same part of each ticket starts, measured within its own ticket, so a lifted one is not counted.
        const line = (part, edge) => tickets.map((t) => [t, t.querySelector(part)]).filter((pair) => pair[1]).map(([t, el]) => {
          const r = el.getBoundingClientRect();
          const zoom = t.offsetWidth ? t.getBoundingClientRect().width / t.offsetWidth : 1;
          // The middle of a tilted or bordered box stays where it is.
          return (edge === 'mid' ? (r.top + r.bottom) / 2 : r[edge]) - t.getBoundingClientRect().top + t.offsetTop * zoom;
        });
        for (const [part, edge, slack] of [['.price', 'mid', 3], ['.offer-kind', 'bottom', 1.5], ['.plaque', 'top', 1.5]]) {
          const at = line(part, edge);
          if (at.length > 1 && spread(at) > slack) out.push(`ragged line: ${part} in ${selector} by ${Math.round(spread(at))}px`);
        }
      }
    }
  }
  // A price and what it is paid in are read as one.
  for (const el of top.querySelectorAll('.btn, .price')) {
    if (!shown(el)) continue;
    // The number and the word can be separate pieces of text.
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const parts = [];
    for (let node = walk.nextNode(), at = 0; node; node = walk.nextNode()) {
      parts.push({ node, at });
      at += node.textContent.length;
    }
    const m = /\d+ (gold|markers)\b/.exec(el.textContent);
    if (!m) continue;
    const spot = (index) => { const part = parts.filter((p) => p.at <= index).pop(); return [part.node, index - part.at]; };
    const range = document.createRange();
    range.setStart(...spot(m.index));
    range.setEnd(...spot(m.index + m[0].length));
    const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top));
    if (tops.length && Math.max(...tops) - Math.min(...tops) > 6) out.push(`price on two lines: ${name(el)}`);
  }
  // An icon and its word on one line.
  for (const button of top.querySelectorAll('.dossier-actions .btn')) {
    const icon = button.querySelector('.icon');
    const text = [...button.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (!icon || !shown(icon) || !text) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    const a = icon.getBoundingClientRect();
    const b = range.getBoundingClientRect();
    if (a.bottom <= b.top + 2 || a.top >= b.bottom - 2) out.push(`icon off its word: ${name(button)}`);
  }
  // The art on a card keeps off its rank, its suit and its foil's name.
  for (const face of top.querySelectorAll('.face:not(.back-face)')) {
    const art = face.querySelector('.art .icon');
    if (!art || !shown(art)) continue;
    // Measured upright: a card fanned out at a slant has a box far bigger than itself.
    const slanted = face.closest('.fan-card');
    if (slanted) slanted.style.rotate = 'none';
    const r = art.getBoundingClientRect();
    // The drawing is square and sits in the middle of its box.
    const side = Math.min(r.width, r.height);
    const l = r.left + (r.width - side) / 2;
    const t = r.top + (r.height - side) / 2;
    for (const mark of face.querySelectorAll('.corner .icon, .corner .cut svg, .foil-tag')) {
      const b = mark.getBoundingClientRect();
      const w = Math.min(l + side, b.right) - Math.max(l, b.left);
      const h = Math.min(t + side, b.bottom) - Math.max(t, b.top);
      if (w > 0.5 && h > 0.5) out.push(`card art over its ${mark.closest('.foil-tag') ? 'foil name' : 'corner'}: ${face.className} by ${h.toFixed(1)}px`);
    }
  }
  return [...new Set(out)];
}

/** Runs in the page: buttons a few pixels from where they belong. Rows level, gaps even, labels in the middle, sides equal. */
function placed() {
  const layers = document.querySelectorAll('.deadhand > .layer');
  const top = layers[layers.length - 1];
  const out = [];
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
  const name = (el) => `${el.classList[0] ?? el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 26)}"`;
  const spread = (v) => Math.max(...v) - Math.min(...v);
  const px = (v) => Math.round(v * 10) / 10;
  // Where it is laid: a chosen paper is lifted out of its row on purpose.
  const laid = (el) => {
    const r = el.getBoundingClientRect();
    const lift = parseFloat(getComputedStyle(el).translate.split(' ')[1]) || 0;
    return { left: r.left, right: r.right, top: r.top - lift, bottom: r.bottom - lift, height: r.height, width: r.width };
  };
  const buttons = [...top.querySelectorAll('button, .btn, input:not([type=range])')].filter((el) => shown(el) && !el.closest('.hand, .map-scroll, .board-scroll, .face, .fan') && !el.matches('.node, .marked-door, .hand-card'));
  const groups = new Map();
  for (const el of buttons) {
    // One pinned to a corner is in no row.
    if (getComputedStyle(el).position === 'absolute') continue;
    // A button alone in a list's item stands for the item.
    const unit = el.parentElement.matches('li') ? el.parentElement : el;
    if (!groups.has(unit.parentElement)) groups.set(unit.parentElement, []);
    if (!groups.get(unit.parentElement).includes(el)) groups.get(unit.parentElement).push(el);
  }
  for (const [box, all] of groups) {
    const rows = [];
    // Things in the same box that are not buttons can stand in a gap or beside what looks like a column of one.
    const others = [...box.children].filter((c) => shown(c) && !all.some((el) => c === el || c.contains(el))).map((c) => c.getBoundingClientRect());
    const beside = (row) => others.some((o) => Math.min(row.b, o.bottom) - Math.max(row.t, o.top) > 2);
    for (const el of all) {
      const r = laid(el);
      const row = rows.find((x) => Math.min(x.b, r.bottom) - Math.max(x.t, r.top) > Math.min(x.b - x.t, r.height) / 2);
      if (row) row.items.push([el, r]);
      else rows.push({ t: r.top, b: r.bottom, items: [[el, r]] });
    }
    const where = name(box).split(' ')[0];
    for (const row of rows) {
      const { items } = row;
      if (items.length < 2) continue;
      items.sort((a, b) => a[1].left - b[1].left);
      const like = items.every(([el]) => el.className.split(' ')[0] === items[0][0].className.split(' ')[0]);
      const mids = items.map(([, r]) => (r.top + r.bottom) / 2);
      if (spread(mids) > 1.5) out.push(`not level: ${where} ${items.map(([el]) => name(el)).join(', ')} by ${px(spread(mids))}px`);
      else if (like && spread(items.map(([, r]) => r.height)) > 1.5) out.push(`heights differ in a row: ${where} ${items.map(([el, r]) => `${name(el)} ${px(r.height)}`).join(', ')}`);
      const gaps = items.slice(1).map(([, r], i) => r.left - items[i][1].right);
      if (gaps.length > 1 && spread(gaps) > 1.5 && !beside(row)) out.push(`uneven gaps: ${where} ${gaps.map(px).join(' ')}`);
    }
    // One under another: one edge, or one middle.
    const firsts = rows.map((r) => r.items);
    if (rows.length > 1 && firsts.every((x) => x.length === 1) && !rows.some(beside)) {
      const r = firsts.map((x) => x[0][1]);
      if (spread(r.map((x) => x.left)) > 1.5 && spread(r.map((x) => x.right)) > 1.5 && spread(r.map((x) => (x.left + x.right) / 2)) > 1.5) out.push(`crooked column: ${where} ${firsts.map((x) => name(x[0][0])).join(', ')}`);
    }
    const counts = rows.map((x) => x.items.length);
    // The practice table keeps the place of a button it has not brought in yet: a gap there is meant.
    const kept = [...box.children].some((el) => getComputedStyle(el).visibility === 'hidden');
    if (!kept && rows.length > 1 && counts.at(-1) === 1 && counts[0] > 1) {
      const last = rows.at(-1).items[0][1], first = rows[0].items;
      const l = first[0][1].left, r = first.at(-1)[1].right;
      if (Math.abs((last.left + last.right) / 2 - (l + r) / 2) > 2) out.push(`left over: ${where} ${counts.join('+')} ${name(rows.at(-1).items[0][0])}`);
    }
  }
  for (const el of buttons) {
    if (el.matches('input')) continue;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const marks = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      // A topic's count of new entries hangs off its corner on purpose; inspect() still looks for what it lies on.
      if (!node.textContent.trim() || node.parentElement.closest('svg, .count, .flag, .stamp, .codex-count, .codex-topic > .codex-new') || !shown(node.parentElement) || !node.parentElement.offsetWidth) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      marks.push(...range.getClientRects());
    }
    const lines = new Set(marks.map((m) => Math.round(m.top / 6))).size;
    // The count beside a name is part of the label at the width it is drawn, rim and all.
    for (const part of el.querySelectorAll('svg, .codex-count')) if (shown(part)) marks.push(part.getBoundingClientRect());
    if (!marks.length) continue;
    const m = { l: Math.min(...marks.map((x) => x.left)), r: Math.max(...marks.map((x) => x.right)), t: Math.min(...marks.map((x) => x.top)), b: Math.max(...marks.map((x) => x.bottom)) };
    if (m.b > r.bottom + 1 || m.t < r.top - 1 || m.r > r.right + 1 || m.l < r.left - 1) out.push(`label out of its button: ${name(el)} ${[r.left - m.l, r.top - m.t, m.r - r.right, m.b - r.bottom].map(px).join(' ')}`);
    if (!el.matches('.btn, .act, .tab, .back')) continue;
    const across = (m.l + m.r) / 2 - (r.left + r.right) / 2;
    const down = (m.t + m.b) / 2 - (r.top + r.bottom) / 2;
    if ((s.textAlign === 'center' || s.justifyContent === 'center') && Math.abs(across) > 2.5) out.push(`label off centre: ${name(el)} by ${px(across)}px across`);
    if (Math.abs(down) > 3) out.push(`label off centre: ${name(el)} by ${px(down)}px down`);
    if (lines > 1 && el.matches('.btn') && !el.closest('.vice-strip, .vicebar, .parlour-room, li') && !el.querySelector('small, .cut')) out.push(`label on ${lines} lines: ${name(el)}`);
  }
  // A bar of buttons or a sheet keeps the same distance from both sides of the glass it has.
  const safe = window.__safe ?? { t: 0, r: 0, b: 0, l: 0 };
  for (const el of top.querySelectorAll('.modal, .has-foot > :last-child, .menu-row, .pick-foot, .lesson-sheet')) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    const l = r.left - safe.l, right = document.documentElement.clientWidth - safe.r - r.right;
    if (r.width > document.documentElement.clientWidth * .6 && Math.abs(l - right) > 3) out.push(`sides differ: ${name(el).split(' ')[0]} ${px(l)} and ${px(right)}`);
  }
  return [...new Set(out)];
}

/** Runs in the page: opens every description there is, and measures where it landed. */
async function descriptions() {
  const app = document.querySelector('.deadhand');
  app.classList.remove('guarding');
  const layers = app.querySelectorAll(':scope > .layer');
  const top = layers[layers.length - 1];
  const safe = window.__safe ?? { t: 0, r: 0, b: 0, l: 0 };
  const out = [];
  // One frame is enough for the words to be drawn and placed, and waiting for a second doubles the sweep.
  const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const name = (el) => `${el.classList[0] ?? el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
  const open = () => [...document.querySelectorAll('.deadhand .tip, .deadhand [role="tooltip"]')].filter(shown);
  const overlap = (a, b) => Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const apart = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));
  // Everything with something more to say about it: vices, sidearms and decks, and cards with a foil.
  const all = [...new Set([...top.querySelectorAll('.vice, .pick-chip, .card-button, .deck-grid li, [data-describes]')]
    .filter((el) => shown(el) && (!el.matches('.card-button, .deck-grid li') || el.querySelector('.face.foil')))
    .map((el) => el.closest('[data-describes]') ?? el.querySelector('[data-describes]') ?? el))];
  // Where there are many, the first, the last and an even spread between them: the edges are where it goes wrong.
  const targets = all.length <= 6 ? all : Array.from({ length: 6 }, (_, i) => all[Math.round((i * (all.length - 1)) / 5)]);
  const measure = (target, when) => {
    const tips = open();
    const what = `${name(target)}${when}`;
    if (!tips.length) { out.push(`no description opens: ${what}`); return; }
    if (tips.length > 1) out.push(`${tips.length} descriptions at once: ${what}`);
    const tip = tips[0].getBoundingClientRect();
    // A vice with a sell button under it is described as one thing with its button.
    const at = (target.closest('[data-tip-box]') ?? target).getBoundingClientRect();
    if (apart(tip, at) > 20) out.push(`description ${Math.round(apart(tip, at))}px from its target: ${what}`);
    if (overlap(tip, at) > 1) out.push(`description covers its target: ${what}`);
    if (tip.left < safe.l - 1 || tip.right > innerWidth - safe.r + 1 || tip.top < safe.t - 1 || tip.bottom > innerHeight - safe.b + 1) out.push(`description off screen: ${what}`);
    const next = [...top.querySelectorAll('button, input, select, [role="button"]')]
      .filter((other) => other !== target && !target.contains(other) && !other.contains(target) && shown(other))
      .map((other) => [other, other.getBoundingClientRect()]).filter(([, b]) => apart(b, at) <= 16);
    // In a grid with something on every side a note has to lie on a neighbour. It may only where no side is free.
    const hit = next.find(([, b]) => overlap(tip, b) > 2);
    if (!hit) return;
    const within = (v, size, lo, hi) => Math.max(lo, Math.min(hi - size, v));
    const x = within((at.left + at.right - tip.width) / 2, tip.width, safe.l + 8, innerWidth - safe.r - 8);
    const y = within((at.top + at.bottom - tip.height) / 2, tip.height, safe.t + 8, innerHeight - safe.b - 8);
    const free = [[x, at.top - 10 - tip.height], [x, at.bottom + 10], [at.right + 10, y], [at.left - 10 - tip.width, y]].some(([left, top_]) => {
      const spot = { left, top: top_, right: left + tip.width, bottom: top_ + tip.height };
      return spot.left >= safe.l + 8 && spot.right <= innerWidth - safe.r - 8 && spot.top >= safe.t + 8 && spot.bottom <= innerHeight - safe.b - 8
        && next.every(([, b]) => overlap(spot, b) <= 2);
    });
    if (free) out.push(`description covers ${name(hit[0])}: ${what}`);
  };
  let scrolled = false;
  for (const target of targets) {
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    await frame();
    document.activeElement?.blur();
    target.focus({ preventScroll: true, focusVisible: true });
    await frame();
    measure(target, '');
    // It has to go along when the page moves under it.
    let box = target.parentElement;
    while (box && box !== app && !(box.scrollHeight > box.clientHeight + 30 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!scrolled && box && box !== app) {
      const was = box.scrollTop;
      box.scrollTop = was > 12 ? was - 12 : was + 12;
      if (box.scrollTop !== was) {
        scrolled = true;
        await frame();
        measure(target, ' after a scroll');
      }
      box.scrollTop = was;
    }
    target.blur();
    await frame();
    if (open().length) out.push(`description left behind: ${name(target)}`);
  }
  // And it has to go with what it describes.
  const last = targets[0];
  if (last?.isConnected) {
    last.focus({ preventScroll: true, focusVisible: true });
    await frame();
    const was = last.style.display;
    last.style.display = 'none';
    await frame();
    if (open().length) out.push(`description outlives its target: ${name(last)}`);
    last.style.display = was;
    last.blur();
  }
  return [...new Set(out)];
}

/** Runs in the page: the tag on the room you stand in, tried on every room of the map. */
async function youTag() {
  const d = window.deadhand;
  const run = d.run.value;
  const out = [];
  const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  for (const node of run.map.nodes.filter((n) => n.row < run.map.rows)) {
    run.nodeId = node.id;
    run.visited = [node.id];
    d.rev.value++;
    await frame();
    const tag = document.querySelector('.node.here b');
    if (!tag) continue;
    const t = tag.getBoundingClientRect();
    for (const other of document.querySelectorAll('.node:not(.here), .marked-door, .node em')) {
      const r = other.getBoundingClientRect();
      if (Math.min(Math.min(t.right, r.right) - Math.max(t.left, r.left), Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top)) > 1) {
        out.push(`"You" tag on row ${node.row + 1}, place ${node.col + 1}, meets ${other.getAttribute('class')}`);
      }
    }
  }
  return out;
}

/** Runs in the page: contracts called out mid-screen lie on nothing that is pressed. */
async function toasts() {
  const d = window.deadhand;
  const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  d.unlocks.value = [{ name: 'Clean Hands', prize: 'The Widow', markers: 25 }, { name: 'Long Game', prize: 'Court Deck', markers: 40 }];
  await frame();
  await frame();
  const out = [];
  const list = [...document.querySelectorAll('.unlocks li')].filter((el) => el.checkVisibility());
  if (d.screen.value.id === 'combat') return list.length ? ['unlock called out in the middle of a fight'] : [];
  const layers = document.querySelectorAll('.deadhand > .layer');
  const pressed = [...layers[layers.length - 1].querySelectorAll('button, input, .node, [role="button"]')].filter((el) => el.checkVisibility());
  // A screen can be all buttons (a phone's shop, scrolled): only where the call-out had somewhere else to go is it wrong.
  const box = document.querySelector('.unlocks').getBoundingClientRect();
  const taken = pressed.map((el) => el.getBoundingClientRect());
  const safe = window.__safe ?? { t: 0, r: 0, b: 0, l: 0 };
  let free = false;
  for (let y = safe.t + 8; !free && y + box.height <= innerHeight - safe.b - 8; y += 12) {
    for (let x = safe.l + 8; !free && x + box.width <= innerWidth - safe.r - 8; x += 24) {
      free = taken.every((r) => r.right <= x || r.left >= x + box.width || r.bottom <= y || r.top >= y + box.height);
    }
  }
  for (const li of list) {
    const t = li.getBoundingClientRect();
    if (t.left < 0 || t.right > innerWidth + 1 || t.top < 0 || t.bottom > innerHeight + 1) out.push('unlock off screen');
    for (const other of free ? pressed : []) {
      const r = other.getBoundingClientRect();
      if (Math.min(Math.min(t.right, r.right) - Math.max(t.left, r.left), Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top)) > 2) {
        out.push(`unlock over ${other.getAttribute('class')} "${(other.getAttribute('aria-label') || other.textContent).trim().slice(0, 30)}"`);
      }
    }
  }
  return [...new Set(out)];
}

/** Seven, as after the act 2 boss, with an addition and a multiplication among them so their order can be changed. */
const FULL_HOUSE_OF_VICES = ['cold_sweat', 'burn_evidence', 'gravedigger', 'nine_fingers', 'body_count', 'heart_on_back', 'borrowed_time'].map((id) => ({ id, n: 12 }));

/** Each entry puts the game on a screen; `press` then clicks buttons by their text, for the layers over it. */
function scenes(fresh, touch) {
  const run = (patch = {}) => `d.startRun({ character: 'gunslinger', stake: 0, seed: 'layout' }); const r = d.run.value; ${fresh ? '' : `
    r.gold = 999; r.aces = [1]; r.blood = 7; r.hp = 3; r.maxHp = 7;
    for (const [i, foil] of ['gilded', 'loaded', 'lead', 'wild', 'glass', 'ghost'].entries()) {
      for (const rank of [14, 10, 12]) { const c = r.deck.find((x) => x.rank === rank && !x.foil); if (c) c.foil = foil; }
    }
    r.viceSlots = 7; r.vices = ${JSON.stringify(FULL_HOUSE_OF_VICES)};`} ${JSON.stringify(patch) === '{}' ? '' : `Object.assign(r, ${JSON.stringify(patch)});`}`;
  const enter = (kind) => `${run()} const first = r.map.nodes.filter((n) => n.row === 0); first.forEach((n) => { n.kind = '${kind}'; }); d.chooseNode(first[0].id);`;
  const to = (screen) => `d.goto('${screen}');`;
  const end = (won, extra) => `${run()} r.stats.bestHit = 123456; r.stats.handCounts = { high: 89, straightFlush: 3 }; r.stats.goldEarned = 66300; r.stats.worldTime = 1390;
    ${won ? '' : "r.killedBy = { how: 'blast', by: 'croupier' }; r.stats.hurtBy = { collector: 12, snakeEyes: 9 };"}
    d.screen.value = Object.assign({ id: 'end', won: ${won}, markers: 190, unlocked: [], done: [] }, ${JSON.stringify(extra)});`;
  const first = [
    ['title', to('title')],
    ['setup', to('setup')],
    ['map', run()],
    ['fight', enter('fight')],
    ['paused', `${enter('fight')} d.setPaused(true);`],
    ['defeat', end(false, { markers: 6 })],
    // The practice table: offered on the title with a run waiting, then its first words, its fullest, and its sheets.
    ['title-saved', `${run()} d.goto('title');`],
    ['lesson', 'd.startPractice();'],
    ['lesson-pair', 'd.startPractice(); d.skipStep(); d.skipStep();'],
    ['lesson-reward', 'd.startPractice(); for (let i = 0; i < 4; i++) d.skipStep();'],
    ['lesson-dash', 'd.startPractice(); for (let i = 0; i < 5; i++) d.skipStep();'],
    ['lesson-swap', 'd.startPractice(); for (let i = 0; i < 6; i++) d.skipStep();'],
    ['lesson-flush', 'd.startPractice(); for (let i = 0; i < 7; i++) d.skipStep();'],
    ['lesson-end', 'd.startPractice(); for (let i = 0; i < 8; i++) d.skipStep();'],
    ['lesson-paused', 'd.startPractice(); d.skipStep(); d.skipStep(); d.setPaused(true);'],
  ];
  if (fresh) return first;
  const offers = [{ kind: 'vice', viceId: 'cutthroat_waltz' }, { kind: 'trick', hand: 'straightFlush' }, { kind: 'card', card: { id: 900, rank: 12, suit: 'H', foil: 'glass' } }];
  const reward = (vices) => `${run()} ${vices} d.screen.value = { id: 'reward', gold: 137, choices: ${JSON.stringify(offers)}, taken: false };`;
  return [
    ...first,
    ['parlour', to('parlour')],
    ['perks', to('perks')],
    // The Codex by its own route; codexSweep goes through its pages.
    ['codex', to('codex')],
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
    ['reward', reward('r.vices.length = 2;')],
    ['reward-full', reward(''), ['Cutthroat']],
    // The act 2 boss's reward, with the line about the seventh slot.
    ['reward-slot', reward("r.act = 2; r.map.act = 2; r.nodeId = r.map.nodes.find((n) => n.kind === 'boss').id; r.vices.length = 6;")],
    // A vice opened to be moved, from the map and from the stall.
    ['vice', run(), ['Borrowed Time']],
    ['vice-shop', enter('shop'), ['Body Count']],
    // The fullest a stall gets: eight tickets, and then one sold and the rest too dear.
    ['shop', `${enter('shop')} const s = d.screen.value.shop; while (s.items.length < 8) s.items.splice(3, 0, { offer: { kind: 'trick', hand: 'pair' }, price: 35, sold: false });`],
    ['shop-short', `${enter('shop')} const s = d.screen.value.shop; r.gold = 12; s.items[1].sold = true;`],
    ['pick', `${enter('shop')} d.buyRemoval();`],
    ['rest', enter('rest')],
    // From act 2 there is a fourth choice.
    ['rest-late', `${enter('rest').replace('const first', 'r.act = 2; r.map.act = 2; r.hp = 3; const first')}`],
    ['event', enter('event')],
    ['victory', end(true, {
      stairs: true, unlocked: ['Stake 8 for The Undertaker', 'The Card Counter'], done: CONTRACT_IDS.slice(0, 5),
      mastery: { character: 'gunslinger', gained: 560, from: 3, to: 6, xp: 40, prizes: ['10 markers', 'Court Deck', 'Side-grade: Fast Hands', '20 markers'] },
    })],
    ['stairs', `${run()} r.beyond = { mode: 'stairs', floor: 0, choosing: false }; d.screen.value = { id: 'map' };`],
    ['laws', `${run()} r.beyond = { mode: 'endless', floor: 2, choosing: true }; r.laws = ['double']; d.screen.value = { id: 'map' };`],
  ];
}

/** Runs in the page, in a boss fight: the HUD's boxes keep off each other, and what is written on one stays on it. */
function hudBoxes() {
  const out = [];
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const name = (el) => `.${[...el.classList].join('.') || el.tagName.toLowerCase()}`;
  if (!document.querySelector('.hud .boss')) return ['no boss bar in a boss fight'];
  const parts = ['.vitals-hud .pips', '.gold-skin', '.blood', '.dashes', '.sidearm-hud', '.next-cards', '.vice-strip', '.wave', '.boss', '.rule',
    '.toasts li', '.hud .hint', '.hud .coach', '.gold-counter', '.discard-counter', '.pause-button', '.draw-pile', '.preview', '.sort', '.actions .act'];
  const boxes = parts.flatMap((s) => [...document.querySelectorAll(s)].filter(shown).map((el) => [name(el), el, el.getBoundingClientRect()]))
    .filter(([, , r]) => r.width > 1 && r.height > 1);
  // Cards lie on one another on purpose, and the hand's own box has headroom in it: the cards together are one thing.
  const cards = [...document.querySelectorAll('.hand-card')].map((el) => el.getBoundingClientRect());
  if (cards.length) {
    const left = Math.min(...cards.map((r) => r.left));
    const top = Math.min(...cards.map((r) => r.top));
    const right = Math.max(...cards.map((r) => r.right));
    const bottom = Math.max(...cards.map((r) => r.bottom));
    boxes.push(['the hand', null, { left, top, right, bottom, width: right - left, height: bottom - top }]);
  }
  for (const [i, [a, x, p]] of boxes.entries()) {
    if (p.left < -1 || p.right > innerWidth + 1 || p.top < -1 || p.bottom > innerHeight + 1) out.push(`HUD box off screen: ${a}`);
    for (const [b, y, q] of boxes.slice(i + 1)) {
      if (x && y && (x.contains(y) || y.contains(x))) continue;
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 1.5 && h > 1.5) out.push(`HUD boxes overlap: ${a} and ${b} by ${Math.round(w)}x${Math.round(h)}px`);
    }
  }
  // Names written on things, drawn by the style sheet or by the page: none sticks out of what it names.
  const measure = document.createElement('canvas').getContext('2d');
  for (const [, box, r] of boxes) {
    if (!box) continue;
    for (const el of [box, ...box.querySelectorAll('*')]) {
      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(el, pseudo);
        const words = /^"(.*[a-z].*)"$/i.exec(style.content)?.[1];
        if (!words || style.display === 'none') continue;
        const set = style.textTransform === 'uppercase' ? words.toUpperCase() : words;
        measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        // Set in place over its box, it has a width of its own and may wrap; in the flow it widens the box or spills.
        const placed = style.position === 'absolute' && parseFloat(style.width) > 0;
        const long = Math.max(...set.split(' ').map((word) => measure.measureText(word).width));
        const wide = placed ? Math.max(long, parseFloat(style.width)) > el.offsetWidth + 1 || long > parseFloat(style.width) + 1 : el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0;
        if (wide) out.push(`label wider than its box: "${words}" on ${name(el)}`);
      }
    }
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const el = node.parentElement;
      if (!node.textContent.trim() || !shown(el) || el.closest('svg, .face, .cut, .coach')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const t of range.getClientRects()) {
        if (t.width > 1 && (t.left < r.left - 1 || t.right > r.right + 1)) out.push(`label wider than its box: "${node.textContent.trim().slice(0, 30)}" in ${name(box)}`);
      }
    }
  }
  return [...new Set(out)];
}

/** A boss up, with the fullest HUD there is: four figures of gold, eight hearts, seven vices. */
async function bossSweep(browser, [width, height], touch, fresh, problems) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  await context.addInitScript((meta) => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const call of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[call]) gl.prototype[call] = () => {};
    }
    localStorage.clear();
    if (meta) localStorage.setItem('deadhand.meta', JSON.stringify(meta));
  }, fresh ? null : veteran);
  await noPuter(context);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const tag = `${width}x${height} boss ${touch ? 'touch' : 'mouse'}${fresh ? ' new' : ''}`;
  page.on('pageerror', (e) => problems.push(`${tag}: page error ${e}`));
  try {
    await page.goto(url.href);
    await page.waitForFunction(() => window.deadhand);
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; } .deadhand .unlocks { display: none !important; }' });
    if (!touch) await page.mouse.move(width / 2, height / 2);
    // The Heiress shows one more box than the others, what gold will stop, so she stands for the coached veteran's opposite.
    await page.evaluate(({ character, vices }) => {
      const d = window.deadhand;
      d.startRun({ character, stake: 0, seed: 'layout' });
      const r = d.run.value;
      Object.assign(r, { gold: 9999, hp: 8, maxHp: 8, viceSlots: 7, vices });
      const first = r.map.nodes.filter((n) => n.row === 0);
      for (const n of first) n.kind = 'boss';
      d.chooseNode(first[0].id);
    }, { character: fresh ? 'gunslinger' : 'heiress', vices: FULL_HOUSE_OF_VICES });
    await page.waitForSelector('.hud .boss');
    // A card picked, so the line that adds the hand up is there too.
    await page.keyboard.press('1');
    for (const text of [0, 2]) {
      await page.evaluate((text) => {
        const app = document.querySelector('.deadhand');
        app.classList.remove('text-1', 'text-2');
        if (text) app.classList.add(`text-${text}`);
      }, text);
      await page.waitForTimeout(150);
      for (const found of await page.evaluate(hudBoxes)) problems.push(`${tag} text${text}: ${found}`);
      if (shots) await page.screenshot({ path: path.join(shots, `boss-${width}x${height}-t${text}-${touch ? 'touch' : 'mouse'}${fresh ? '-new' : ''}.png`) });
    }
  } catch (e) {
    problems.push(`${tag}: check failed, ${String(e.message).split('\n')[0]}`);
  }
  await context.close();
}

/** Anything taller than it is wide, on the title and in a fight: one screen that asks to be turned, whole, with nothing to reach under it. */
async function turnSweep(browser, [name, width, height, notch], problems) {
  // What it asks for goes by the browser's name for itself.
  const [agent, words] = name === 'desk-tall' ? [{ hasTouch: false, isMobile: false }, 'Widen the window']
    : [{ userAgent: (name.includes('ios') ? devices['iPhone 15'] : devices['Pixel 7']).userAgent }, 'Turn it sideways'];
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, ...agent });
  await noPuter(context);
  const page = await context.newPage();
  await page.goto(url.href);
  await page.waitForFunction(() => window.deadhand);
  const [t, r, b, l] = notch ?? [0, 0, 0, 0];
  await page.addStyleTag({ content: `.deadhand { --safe-t: ${t}px !important; --safe-r: ${r}px !important; --safe-b: ${b}px !important; --safe-l: ${l}px !important; } ${fontFace(name.includes('ios'))}` });
  for (const where of ['title', 'fight']) {
    if (where === 'fight') {
      await page.evaluate(() => { const d = window.deadhand; d.startRun({ character: 'gunslinger', stake: 0, seed: 'layout' }); d.chooseNode(d.run.value.map.nodes.find((n) => n.row === 0).id); });
    }
    await page.waitForTimeout(300);
    const found = await page.evaluate(({ t, b, words }) => {
      const out = [];
      const turn = document.querySelector('.turn');
      if (!turn) return ['no turn screen'];
      if (!turn.innerHTML.includes(words)) out.push(`turn screen does not say "${words}"`);
      for (const el of turn.querySelectorAll('h1, p, small, i')) {
        const r = el.getBoundingClientRect();
        if (r.left < 8 || r.right > innerWidth - 8 || r.top < t || r.bottom > innerHeight - b) out.push(`turn screen: ${el.tagName} runs off`);
      }
      for (let y = 5; y < innerHeight; y += 40) for (let x = 5; x < innerWidth; x += 40) if (!turn.contains(document.elementFromPoint(x, y))) out.push('something can be reached beside the turn screen');
      return [...new Set(out)];
    }, { t, b, words });
    for (const f of found) problems.push(`${name} ${width}x${height} ${where}: ${f}`);
    // Nothing starts a fight while the phone is upright, so it is checked where it matters: paused.
    if (where === 'fight' && !(await page.evaluate(() => window.deadhand.paused.value))) problems.push(`${name} ${width}x${height}: a fight runs under the turn screen`);
  }
  if (shots) await page.screenshot({ path: path.join(shots, `${name}-turn.png`) });
  await context.close();
}

async function sweep(browser, [width, height, touch], fresh, text, problems, safe = null, phone = '') {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  await context.addInitScript((safe) => { if (safe) window.__safe = safe; }, safe);
  // With no browser's bars on it, it was opened from the home screen.
  const installed = !!phone && !!safe;
  if (installed) await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await context.addInitScript(({ meta, text }) => {
    // Only text and controls are measured, and painting the arena is most of the time a run takes.
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const call of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[call]) gl.prototype[call] = () => {};
    }
    localStorage.clear();
    localStorage.setItem('deadhand.access', JSON.stringify({ text }));
    if (meta) localStorage.setItem('deadhand.meta', JSON.stringify(meta));
  }, { meta: fresh ? null : veteran, text });
  await noPuter(context);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const tag = `${phone && `${phone} `}${width}x${height} text${text}${fresh ? ' new' : ''}${safe ? ' notched' : ''}`;
  page.on('pageerror', (e) => problems.push(`${tag}: page error ${e}`));
  await page.goto(url.href);
  await page.waitForFunction(() => window.deadhand);
  // Unlock toasts pass by themselves; animations would be measured half way.
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; } body:not(.toasting) .deadhand .unlocks { display: none !important; }' });
  // A headless browser has no notch: the game reads its insets through these four, so they can be given to it.
  if (safe) await page.addStyleTag({ content: `.deadhand { --safe-t: ${safe.t}px !important; --safe-r: ${safe.r}px !important; --safe-b: ${safe.b}px !important; --safe-l: ${safe.l}px !important; }` });
  if (phone) {
    await page.addStyleTag({ content: fontFace(phone.includes('ios') || phone.includes('se1')) });
    await page.evaluate(() => Promise.all([500, 750].map((w) => document.fonts.load(`${w} 16px 'Avenir Next'`))));
  }
  for (const [screen, code, press = []] of scenes(fresh, touch)) {
    if (installed && screen === 'install') continue;
    try {
      await page.evaluate((code) => {
        const d = window.deadhand;
        d.goto('title');
        new Function('d', code)(d);
        d.rev.value++;
      }, code);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      // While cloud save has the title's one offer, the home screen is reached the other way, through Settings.
      const away = screen === 'install' && !(await page.locator('.screen-title button:has-text("Add to home screen")').count());
      for (const label of away ? ['Settings', ...press] : press) {
        await page.evaluate((label) => {
          const all = document.querySelectorAll('.deadhand > .layer:last-of-type button, .deadhand .layer:not([inert]) button');
          const hit = [...all].find((b) => (b.textContent.trim() || b.getAttribute('aria-label') || '').includes(label) || (b.getAttribute('aria-label') ?? '').includes(label));
          if (!hit) throw new Error(`no button "${label}"`);
          window.__press = hit;
        }, label);
        // A screen just arrived at ignores presses for a moment, and may not yet be marked as doing so.
        await page.waitForTimeout(500);
        await page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
        await page.evaluate(() => window.__press.click());
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
      // With a mouse in use the keys get second names ("Click / F"), and everything after must hold those too.
      if (!touch && screen === 'fight') {
        await page.mouse.click(width / 2, height / 2);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
      for (const found of await page.evaluate(inspect)) problems.push(`${tag} ${screen}: ${found}`);
      for (const found of await page.evaluate(tidy)) problems.push(`${tag} ${screen}: ${found}`);
      if (phone) for (const found of await page.evaluate(placed)) problems.push(`${tag} ${screen}: ${found}`);
      // The slowest part of the sweep by far, so the smallest and the largest text stand for the one between.
      if (text !== 1) for (const found of await page.evaluate(descriptions)) problems.push(`${tag} ${screen}: ${found}`);
      // The first screen is taken in whole, at the sizes a phone and a desktop have.
      if (screen.startsWith('title') && !text && height > 380 && width !== 1024 && width !== 667) {
        const over = await page.evaluate(() => { const el = document.querySelector('.screen-title'); return el.scrollHeight - el.clientHeight; });
        if (over > 1) problems.push(`${tag} ${screen}: needs scrolling by ${over}px`);
      }
      if (!fresh && screen === 'map') for (const found of await page.evaluate(youTag)) problems.push(`${tag} ${screen}: ${found}`);
      if (!fresh && ['map', 'fight', 'reward', 'shop', 'parlour'].includes(screen)) {
        await page.evaluate(() => document.body.classList.add('toasting'));
        for (const found of await page.evaluate(toasts)) problems.push(`${tag} ${screen}: ${found}`);
        await page.evaluate(() => { document.body.classList.remove('toasting'); window.deadhand.unlocks.value = []; });
      }
      if (shots) await page.screenshot({ path: path.join(shots, `${phone ? `${phone}-` : ''}${screen}-${width}x${height}-t${text}${fresh ? '-new' : ''}.png`) });
    } catch (e) {
      problems.push(`${tag} ${screen}: check failed, ${String(e.message).split('\n')[0]}`);
    }
  }
  await context.close();
}

/** The Codex's pages, laid over the title and over a paused fight: brand new, part way through and complete. */
async function codexSweep(browser, [width, height, touch], text, kind, save, problems) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  await context.addInitScript(({ save, text }) => {
    for (const gl of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      for (const call of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) if (gl?.prototype[call]) gl.prototype[call] = () => {};
    }
    localStorage.clear();
    localStorage.setItem('deadhand.access', JSON.stringify({ text }));
    if (save) {
      localStorage.setItem('deadhand.meta', JSON.stringify(save.meta));
      localStorage.setItem('deadhand.codex', JSON.stringify(save.codex));
    }
  }, { save, text });
  await noPuter(context);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const tag = `${width}x${height} text${text} codex ${kind}`;
  page.on('pageerror', (e) => problems.push(`${tag}: page error ${e}`));
  await page.goto(url.href);
  await page.waitForFunction(() => window.deadhand);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; } .deadhand .unlocks { display: none !important; }' });
  const settle = () => page.waitForFunction(() => !document.querySelector('.deadhand.guarding'));
  const press = async (q) => {
    await settle();
    await page.evaluate((q) => document.querySelector(`.layer:not([inert]) ${q}`).click(), q);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await settle();
  };
  const measure = async (name) => {
    try {
      for (const found of await page.evaluate(inspect)) problems.push(`${tag} ${name}: ${found}`);
      for (const found of await page.evaluate(tidy)) problems.push(`${tag} ${name}: ${found}`);
      if (text !== 1) for (const found of await page.evaluate(descriptions)) problems.push(`${tag} ${name}: ${found}`);
      if (shots) await page.screenshot({ path: path.join(shots, `codex-${kind}-${name}-${width}x${height}-t${text}.png`) });
    } catch (e) {
      problems.push(`${tag} ${name}: check failed, ${String(e.message).split('\n')[0]}`);
    }
  };
  try {
    await press('.codex-door');
    await measure('front');
    await page.locator('.codex-find input').fill('mult');
    await settle();
    await measure('search');
    await page.locator('.codex-find input').fill('');
    for (const topic of ['hands', 'vices', 'enemies', 'floor', 'runs']) {
      await press(`[data-topic="${topic}"]`);
      await measure(topic);
      if (topic === 'hands') {
        await press('.codex-row[data-entry="straight-flush"]');
        await press('.codex-numbers button');
        await measure('entry-hand');
        await press('.back');
      }
      if (topic === 'enemies' && kind === 'complete') {
        await press('.codex-row[data-entry="foe:dealer"]');
        await measure('entry-enemy');
        await press('.back');
      }
      await press('.back');
    }
    await press('.back');
    await page.evaluate(() => {
      const d = window.deadhand;
      d.startRun({ character: 'gunslinger', stake: 0, seed: 'layout' });
      const first = d.run.value.map.nodes.filter((n) => n.row === 0);
      first.forEach((n) => { n.kind = 'fight'; });
      d.chooseNode(first[0].id);
    });
    await page.waitForFunction(() => window.deadhand.screen.value.id === 'combat');
    await page.evaluate(() => window.deadhand.setPaused(true));
    await settle();
    await measure('paused');
    await press('.codex-door');
    await press('[data-topic="damage"]');
    await press('.codex-row[data-entry="mult"]');
    await measure('entry-from-pause');
  } catch (e) {
    problems.push(`${tag}: check failed, ${String(e.message).split('\n')[0]}`);
  }
  await context.close();
}

(async () => {
  const started = Date.now();
  const { codex, close } = await knowledge();
  const codexSaves = saves(codex);
  await close();
  const browser = await chromium.launch();
  const problems = [];
  // Three phones at a time: a full sweep each, and only what a brand new save shows differently on top.
  if (part === 'phones') {
    const queue = [...PHONES];
    await Promise.all([0, 1, 2].map(async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [name, w, h, notch] = next;
        if (w < h) { await turnSweep(browser, next, problems); continue; }
        const safe = notch ? { t: notch[0], r: notch[1], b: notch[2], l: notch[3] } : null;
        for (const fresh of [false, true]) await sweep(browser, [w, h, true], fresh, 0, problems, safe, name);
      }
    }));
  }
  // One window size to a tab, side by side; its text sizes and saves one after another.
  else await Promise.all(SIZES.map(async (size) => {
    for (const text of TEXT) {
      for (const [kind, save] of [['new', codexSaves.new], ['mid', codexSaves.act2], ['complete', codexSaves.complete]]) {
        await codexSweep(browser, size, text, kind, save, problems);
      }
    }
    if (part === 'codex') return;
    for (const text of TEXT) {
      await sweep(browser, size, false, text, problems);
      await sweep(browser, size, true, text, problems);
    }
    // And once more with a phone's notch and home bar taken out of the glass.
    const notch = { '1133x744': { t: 24, r: 0, b: 20, l: 0 }, '844x390': { t: 0, r: 47, b: 21, l: 47 } }[`${size[0]}x${size[1]}`];
    if (notch) await sweep(browser, size, false, 0, problems, notch);
    // Both ways of playing at every size: a small window can have a mouse, and a wide one a finger.
    for (const touch of [false, true]) for (const fresh of [true, false]) await bossSweep(browser, size, touch, fresh, problems);
  }));
  await browser.close();
  console.log(problems.sort().join('\n'));
  console.log(`${problems.length} problems in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(problems.length ? 1 : 0);
})();
