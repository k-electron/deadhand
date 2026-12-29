// Screenshots every UI screen from dev/ui.html into .playtest/ui/.
// Start the server first: pnpm exec vite --port 5182 --strictPort (add --bypass-lock if another is running)
// Usage: node scripts/shot-ui.cjs [name-filter]
const { chromium } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');

const BASE = process.env.UI_URL || 'http://localhost:5182/dev/ui.html';
const OUT = path.join(__dirname, '..', '.playtest', 'ui');
const filter = process.argv[2] || '';

const DESKTOP = { name: '1280x720', viewport: { width: 1280, height: 720 } };
const PHONE = { name: '1133x744', viewport: { width: 1133, height: 744 }, hasTouch: true, isMobile: true, touch: true };
const LANDSCAPE = { name: '844x390', viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, touch: true };

const SCREENS = ['title', 'setup', 'perks', 'codex', 'map', 'reward', 'shop', 'rest', 'event', 'end', 'won', 'settings', 'pause', 'pick', 'deck', 'menu'];

/** Combat states worth looking at: query string plus the cards to pick before the shot. */
const COMBAT = [
  { name: 'combat', query: '', picks: ['2', '3'] },
  { name: 'combat-boss', query: '&boss=1&rule=1&cards=9&frozen=1', picks: ['1', '2', '3', '4', '5'] },
  { name: 'combat-tutorial', query: '&tutorial=1&still=1', picks: [] },
];

async function shoot(browser, size, name, url, picks) {
  const { name: sizeName, touch, ...options } = size;
  const file = `${name}-${sizeName}.png`;
  if (filter && !file.includes(filter)) return [];
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${file}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${file}: ${e.message}`));
  await page.goto(`${url}${touch ? '&touch=1' : ''}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(250);
  for (const key of picks) {
    await page.keyboard.press(key);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(OUT, file) });

  // Anything sticking out sideways, or buttons smaller than a thumb on touch.
  const problems = await page.evaluate((isTouch) => {
    const out = [];
    for (const el of document.querySelectorAll('.deadhand .layer:not([inert]) *')) {
      if (el.closest('svg, .rays')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || getComputedStyle(el).visibility === 'hidden') continue;
      const label = `${el.tagName.toLowerCase()}.${el.getAttribute('class') || ''}`;
      if (r.right > innerWidth + 1 || r.left < -1) out.push(`off-screen ${label} ${Math.round(r.left)}..${Math.round(r.right)}`);
      if (isTouch && el.tagName === 'BUTTON' && (r.width < 40 || r.height < 40)) out.push(`small ${label} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return [...new Set(out)].slice(0, 6);
  }, !!touch);
  await context.close();
  return [...errors, ...problems.map((p) => `${file}: ${p}`)];
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  for (const size of [DESKTOP, PHONE]) {
    for (const screen of SCREENS) report.push(...await shoot(browser, size, screen, `${BASE}?screen=${screen}`, []));
  }
  for (const size of [DESKTOP, PHONE, LANDSCAPE]) {
    for (const c of COMBAT) report.push(...await shoot(browser, size, c.name, `${BASE}?screen=combat${c.query}`, c.picks));
  }
  report.push(...await shoot(browser, DESKTOP, 'title-fresh', `${BASE}?screen=title&fresh=1`, []));
  report.push(...await shoot(browser, LANDSCAPE, 'title', `${BASE}?screen=title`, []));
  report.push(...await shoot(browser, LANDSCAPE, 'map', `${BASE}?screen=map`, []));
  await browser.close();
  console.log(report.length ? report.join('\n') : 'No console errors or layout problems.');
})();
