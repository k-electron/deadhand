// Sound on a phone: it starts on a tap, claims the media channel so iOS's silent switch does not mute it, is loud enough,
// and comes back after the app was away. A desktop gets none of that. Run: node scripts/sound-check.cjs <build dir or url>
const { chromium, devices } = require('playwright');
const { spawn } = require('node:child_process');
const { noPuter } = require('./device-only.cjs');

(async () => {
  const target = process.argv[2] ?? 'dist';
  let url = target, server;
  if (!/^https?:/.test(target)) {
    server = spawn('python3', ['-m', 'http.server', '4198', '--bind', '127.0.0.1', '--directory', target], { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 900));
    url = 'http://127.0.0.1:4198/';
  }
  const browser = await chromium.launch();
  let failed = 0;
  const check = (name, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
  const open = async (options) => {
    const page = await (await browser.newContext(options)).newPage();
    await noPuter(page.context());
    page.on('pageerror', (e) => check('no page error', false, e.message));
    await page.addInitScript(() => {
      // Listens in front of the speaker, and stands in for iOS's audio session.
      const Real = AudioContext, connect = AudioNode.prototype.connect;
      const made = window.made = [];
      Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
      window.AudioContext = class extends Real {
        constructor(o) { super(o); this.ear = this.createAnalyser(); this.ear.fftSize = 32768; connect.call(this.ear, super.destination); made.push(this); }
      };
      AudioNode.prototype.connect = function (to, ...rest) { return connect.call(this, this.context.ear && to === this.context.destination ? this.context.ear : to, ...rest); };
      window.sound = () => {
        const last = made.at(-1), wave = new Float32Array(32768);
        last?.ear.getFloatTimeDomainData(wave);
        return { made: made.length, states: made.map((x) => x.state), session: navigator.audioSession.type, peak: Math.max(...wave.map(Math.abs)) };
      };
      window.away = (hidden) => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
    });
    await page.goto(`${url}?debug=1`);
    await page.waitForFunction(() => window.deadhand);
    await page.waitForTimeout(600);
    return page;
  };
  /** The loudest moment of the next few seconds. */
  const listen = async (page, ms = 3500) => {
    let peak = 0;
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(300)) peak = Math.max(peak, (await page.evaluate(() => window.sound())).peak);
    return { ...(await page.evaluate(() => window.sound())), peak };
  };

  const phone = await open({ ...devices['Pixel 7 landscape'], deviceScaleFactor: 1 });
  const tap = () => phone.touchscreen.tap(8, 8);
  await tap();
  let s = await listen(phone);
  check('a tap starts the sound', s.states.at(-1) === 'running' && s.peak > 0, s);
  check('it claims the media channel', s.session === 'playback', s);
  check('the menu is loud enough for a phone', s.peak > 0.1, s);
  await phone.evaluate(() => window.away(true));
  await phone.waitForTimeout(400);
  s = await phone.evaluate(() => window.sound());
  check('it is silent while the app is away', s.states.every((x) => x === 'closed'), s);
  await phone.evaluate(() => window.away(false));
  await tap();
  s = await listen(phone);
  check('one tap brings it back', s.made === 2 && s.states.at(-1) === 'running' && s.peak > 0.1, s);
  await phone.evaluate(() => { const x = window.made.at(-1); void x.suspend(); x.resume = () => new Promise(() => {}); });
  await phone.waitForTimeout(200);
  await tap();
  await phone.waitForTimeout(1700);
  await tap();
  s = await listen(phone);
  check('a context that will not wake is replaced', s.made === 3 && s.states.at(-1) === 'running' && s.peak > 0.1, s);
  await phone.evaluate(() => window.deadhand.setSettings({ master: 0 }));
  check('turned down, it leaves the player their own music', (await phone.evaluate(() => window.sound())).session === 'ambient');

  const desk = await open({ viewport: { width: 1280, height: 720 } });
  await desk.mouse.click(8, 8);
  s = await listen(desk);
  check('a click starts it on a desktop', s.states[0] === 'running' && s.peak > 0, s);
  await desk.evaluate(() => window.away(true));
  await desk.waitForTimeout(400);
  const away = await desk.evaluate(() => window.sound());
  await desk.evaluate(() => window.away(false));
  await desk.waitForTimeout(400);
  s = await desk.evaluate(() => window.sound());
  check('a desktop pauses and resumes the same sound', away.states[0] === 'suspended' && s.made === 1 && s.states[0] === 'running', { away, s });

  await browser.close();
  server?.kill();
  console.log(failed ? `${failed} failed` : 'sound check passed');
  process.exit(failed ? 1 : 0);
})();
