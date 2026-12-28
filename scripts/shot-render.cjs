// Screenshots every harness scene into .playtest/render/. Usage: node scripts/shot-render.cjs [scene ...]
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const PORT = 5181;
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.playtest', 'render');
const ALL = [
  'grid', 'elites', 'crowd', 'slow', 'telegraphs', 'dealer', 'snake', 'house', 'shots', 'beam', 'nova',
  'blackhole', 'royal', 'kills', 'dash', 'idle', 'portrait', 'perf',
];

async function reachable(url) {
  try { return (await fetch(url)).ok; } catch { return false; }
}

async function main() {
  const base = `http://localhost:${PORT}/dev/render.html`;
  let server = null;
  if (!(await reachable(base))) {
    server = spawn(path.join(ROOT, 'node_modules', '.bin', 'vite'), ['--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
    for (let i = 0; i < 100 && !(await reachable(base)); i++) await new Promise((r) => setTimeout(r, 100));
  }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const name of process.argv.length > 2 ? process.argv.slice(2) : ALL) {
      const portrait = name === 'portrait';
      const page = await browser.newPage({
        viewport: portrait ? { width: 390, height: 844 } : { width: 1280, height: 720 },
        deviceScaleFactor: portrait ? 2 : 1,
      });
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(`${name}: ${m.type()}: ${m.text()}`);
      });
      await page.goto(`${base}?scene=${portrait ? 'crowd' : name}`);
      if (name === 'perf') {
        await page.waitForTimeout(8000);
        const stats = await page.evaluate(() => {
          const t = window.harness.times.slice(10).sort((a, b) => a - b);
          return { frames: t.length, median: t[t.length >> 1], p95: t[Math.floor(t.length * 0.95)] };
        });
        console.log('perf (CPU ms inside frame(), headless software GL):', JSON.stringify(stats));
      } else {
        await page.waitForFunction(() => window.ready, null, { timeout: 90000 });
      }
      await page.screenshot({ path: path.join(OUT, `${name}.png`), timeout: 90000 });
      await page.close();
      console.log('shot', name);
    }
  } finally {
    await browser.close();
    server?.kill();
  }
  if (errors.length) {
    console.log([...new Set(errors)].slice(0, 30).join('\n'));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
