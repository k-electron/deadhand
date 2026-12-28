// Renders every sound and music scene offline and reports levels. Run: node scripts/audio-check.cjs
const path = require('node:path');
const { chromium } = require('playwright');

const PORT = 5183;
const root = path.resolve(__dirname, '..');
const db = (x) => (x > 0 ? (20 * Math.log10(x)).toFixed(1) : '-inf');
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const problems = [];
function report(name, l, { minPeak = 0.02 } = {}) {
  const flags = [];
  if (l.nans > 0) flags.push(`NaN x${l.nans}`);
  if (l.peak > 0.98) flags.push('CLIPPING');
  if (l.peak < minPeak) flags.push('SILENT');
  if (flags.length) problems.push(`${name}: ${flags.join(', ')}`);
  console.log(
    `${name.padEnd(24)} peak ${l.peak.toFixed(3)}  rms ${db(l.rms).padStart(6)} dB  loud50 ${db(l.loud).padStart(6)} dB` +
    `  >4k ${(l.bright * 100).toFixed(0).padStart(3)}%  ${l.seconds.toFixed(2)}s ${flags.join(' ')}`,
  );
}

async function main() {
  const { createServer } = await import('vite');
  const server = await createServer({ root, server: { port: PORT, strictPort: true, hmr: false }, logLevel: 'warn' });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
    await page.goto(`http://localhost:${PORT}/dev/audio.html`);
    await page.waitForFunction(() => window.audioBench);

    console.log('--- SFX (all sliders at 1) ---');
    const names = await page.evaluate(() => window.audioBench.SFX_NAMES);
    const sfx = {};
    for (const n of names) {
      sfx[n] = await page.evaluate((name) => window.audioBench.renderSfx(name), n);
      report(n, sfx[n]);
    }

    console.log('--- Music, 20s each ---');
    const scenes = await page.evaluate(() => window.audioBench.SCENES);
    const music = [];
    for (const s of scenes) {
      const l = await page.evaluate((scene) => window.audioBench.renderScene(scene), s);
      music.push(l);
      report(s, l);
    }
    for (const [label, scene, opts] of [
      ['fight, crowded', 'fight', { intensity: 3 }],
      ['elite, crowded+low hp', 'elite', { intensity: 3, lowHp: true }],
      ['boss, crowded+low hp', 'boss', { intensity: 3, lowHp: true }],
      ['fight, time stopped', 'fight', { intensity: 2, timeScale: 0.04 }],
    ]) {
      const l = await page.evaluate(([sc, o]) => window.audioBench.renderScene(sc, o), [scene, opts]);
      report(label, l);
    }
    report('scene transitions', await page.evaluate(() => window.audioBench.renderTransitions()));
    const stress = await page.evaluate(() => window.audioBench.renderStress());
    report('stress mix', stress);
    console.log(`50 kills in one frame -> ${stress.kills} voice(s)`);
    if (stress.kills !== 1) problems.push('throttle failed');

    console.log('--- Warnings over a crowded mix: best third-octave band above music plus other effects ---');
    for (const warning of ['telegraph', 'foghorn', 'offBell', 'stamp', 'phase', 'playerHit']) {
      for (const scene of ['fight', 'boss']) {
        const m = await page.evaluate(([w, s]) => window.audioBench.renderMasking(w, s), [warning, scene]);
        console.log(`${warning.padEnd(12)} over ${scene.padEnd(6)} median ${m.median.toFixed(1).padStart(5)} dB  worst ${m.worst.toFixed(1).padStart(5)} dB`);
        if (m.median < 10) problems.push(`${warning} over ${scene}: only ${m.median.toFixed(1)} dB above the mix`);
      }
    }

    console.log('--- The band by act and danger, 20s of fight ---');
    for (const [label, opts] of [
      ['act 1, quiet room', { act: 1 }], ['act 1, crowded', { act: 1, intensity: 3 }], ['act 1, last pips', { act: 1, intensity: 3, lowHp: true }],
      ['act 2, crowded', { act: 2, intensity: 3 }], ['act 3, crowded', { act: 3, intensity: 3 }],
    ]) {
      report(label, await page.evaluate((o) => window.audioBench.renderScene('fight', o), opts));
    }

    console.log('--- Balance ---');
    const sfxMed = median(Object.values(sfx).map((l) => l.loud));
    console.log(`median SFX loud50 ${db(sfxMed)} dB, median scene rms ${db(median(music.map((l) => l.rms)))} dB`);
    for (const [n, l] of Object.entries(sfx)) {
      const rel = 20 * Math.log10(l.loud / sfxMed);
      if (rel > 12) problems.push(`${n}: ${rel.toFixed(1)} dB above the median effect`);
      if (rel < -22) problems.push(`${n}: ${(-rel).toFixed(1)} dB below the median effect`);
    }

    // The real GameAudio object: locked, unlocked, fed every event, hidden, and with no AudioContext at all.
    const live = await page.evaluate(async () => {
      const b = window.audioBench;
      b.audio.frame(null, b.EVENTS, 0.016);
      b.audio.ui('click');
      document.getElementById('unlock').click();
      await new Promise((r) => setTimeout(r, 200));
      for (let i = 0; i < 60; i++) {
        document.getElementById('ts').value = String(0.04 + (i % 20) / 20);
        document.getElementById('enemies').value = String(i % 16);
        b.audio.setScene(b.SCENES[Math.floor(i / 9) % b.SCENES.length]);
        b.audio.frame(b.fakeWorld(), i % 10 === 0 ? b.EVENTS : [], 0.016);
        await new Promise((r) => setTimeout(r, 16));
      }
      for (const u of b.UI) b.audio.ui(u);
      b.audio.applySettings({ ...b.FULL, master: 0 });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      b.audio.frame(null, b.EVENTS, 0.016);
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));

      const Real = window.AudioContext;
      window.AudioContext = undefined;
      const mute = b.createAudio(b.FULL);
      mute.unlock();
      mute.setScene('fight');
      mute.frame(b.fakeWorld(), b.EVENTS, 0.016);
      mute.ui('buy');
      mute.applySettings(b.FULL);
      window.AudioContext = Real;
      return true;
    });
    if (live !== true) problems.push('live smoke test did not finish');
    for (const e of errors) problems.push(`browser: ${e}`);
  } finally {
    await browser?.close();
    await server.close();
  }
  console.log(problems.length ? `\nPROBLEMS\n  ${problems.join('\n  ')}` : '\nNo clipping, silence, NaN or runtime errors.');
  console.log('Levels only: nobody has listened to this.');
  process.exitCode = problems.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
