// Perf probe: the real sim and renderer, held at 40+ enemies and 64+ bullets. ?print=1 ?table=1 ?still=1
import type { Filter, Container } from 'pixi.js';
import { createRenderer } from '../src/render';
import { newRun, enterNode, reachable } from '../src/run/run';
import { api, createWorld, step } from '../src/sim/combat';
import type { EnemyKind, FrameInput, MetaState, Settings } from '../src/shared/types';
import { createPrintFilter } from './visual-print';
import { paintTable } from './visual-tables';

const params = new URLSearchParams(location.search);
const meta: MetaState = { version: 1, markers: 0, perks: {}, characters: ['gunslinger'], stakes: {}, seenVices: [], runs: 0, wins: 0, bestAct: 1, bestHit: 0, daily: {}, tutorialDone: true };
const settings: Settings = { master: 0, music: 0, sfx: 0, shake: 0.7, reducedMotion: false, bigSuits: false, damageNumbers: true };
const KINDS: EnemyKind[] = ['chip', 'die', 'croupier', 'cherry', 'bouncer', 'cutpurse', 'shark', 'roulette', 'ante', 'shill', 'collector', 'cooler'];
let seed = 11;
const rand = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;

async function main(): Promise<void> {
  const renderer = await createRenderer(document.getElementById('stage')!, settings);
  const inner = renderer as unknown as {
    timeFilter: unknown; vignette: { visible: boolean }; scene: Container; slow: number; app: { renderer: unknown; stage: Container };
    table: { root: Container; build(w: number, h: number, a: 1 | 2 | 3): void };
  };
  if (params.has('table')) inner.table.build = (w, h, a) => paintTable(inner.table.root, w, h, a);
  const print = params.has('print') ? createPrintFilter() : null;
  if (print) {
    inner.timeFilter = null;
    inner.vignette.visible = false;
    inner.scene.filters = [print.filter as Filter];
    print.uniforms.uTint.set([1, 0.72, 0.42, 0]);
  }
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'PERF', daily: false, meta });
  const w = createWorld(run, enterNode(run, reachable(run)[0]!));
  renderer.setWorld(w);
  const still = params.has('still');
  let f = 0;
  const input: FrameInput = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null };
  const topUp = (): void => {
    const p = w.player;
    p.hp = p.maxHp;
    p.invuln = 1;
    let guard = 0;
    while (w.enemies.filter((e) => !e.dead).length < 40 && guard++ < 50) {
      const a = rand() * Math.PI * 2, d = 160 + rand() * 420;
      api.spawnEnemy(w, KINDS[rand() < 0.4 ? 0 : 1 + Math.floor(rand() * 11)]!, Math.max(40, Math.min(1240, p.x + Math.cos(a) * d)), Math.max(40, Math.min(760, p.y + Math.sin(a) * d * 0.7)), { spawnT: 0 });
    }
    while (w.bullets.length < 70) {
      const a = rand() * Math.PI * 2, d = 120 + rand() * 450;
      api.spawnBullet(w, { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.7, angle: a + Math.PI + (rand() - 0.5), speed: 140 });
    }
  };
  const times = { sim: [] as number[], render: [] as number[], synced: [] as number[] };
  const gl = (inner.app.renderer as { gl: WebGL2RenderingContext }).gl;
  const px = new Uint8Array(4);
  /** One frame. sync=true forces the (software) GPU to finish, as a relative fill-cost proxy. */
  const one = (sync: boolean): void => {
    f++;
    topUp();
    const t = f / 60;
    input.moveX = still ? 0 : Math.cos(t * 1.7);
    input.moveY = still ? 0 : Math.sin(t * 1.7);
    input.aimX = w.player.x + Math.cos(t) * 200;
    input.aimY = w.player.y + Math.sin(t) * 200;
    input.best = f % 45 === 0;
    input.play = f % 45 === 1;
    const a = performance.now();
    step(w, input, 1 / 60);
    const events = w.events;
    w.events = [];
    const b = performance.now();
    if (print) {
      const p = renderer.worldToScreen(w.player.x, w.player.y);
      print.uniforms.uState.set([inner.slow, 0, params.get('q') === '0' ? 0 : 1, w.time]);
      print.uniforms.uFocus.set([p.x, p.y, 1600, 1]);
      print.uniforms.uLamp.set([innerWidth / 2, innerHeight / 2, innerWidth * 0.46, innerHeight * 0.52]);
    }
    renderer.frame(w, events, 1 / 60);
    const c = performance.now();
    times.sim.push(b - a);
    times.render.push(c - b);
    if (sync) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); times.synced.push(performance.now() - b); }
  };
  const run_ = (n: number, sync = false): Promise<void> => new Promise((done) => {
    let left = n;
    const tick = (): void => { one(sync); if (--left > 0) requestAnimationFrame(tick); else done(); };
    requestAnimationFrame(tick);
  });
  await run_(60);
  const stats = (a: number[]): { median: number; p95: number } => {
    const s = a.slice().sort((x, y) => x - y);
    return { median: +(s[s.length >> 1] ?? 0).toFixed(2), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(2) };
  };
  Object.assign(window, {
    probe: {
      run: run_,
      reset: () => { times.sim.length = times.render.length = times.synced.length = 0; },
      stats: () => ({ sim: stats(times.sim), render: stats(times.render), synced: stats(times.synced), enemies: w.enemies.length, bullets: w.bullets.length, shots: w.shots.length, timeScale: +w.timeScale.toFixed(2) }),
      idle: async (n: number) => { const c: number[] = []; for (let i = 0; i < n; i++) { const a = performance.now(); renderer.frame(null, [], 1 / 60); c.push(performance.now() - a); await new Promise(requestAnimationFrame); } return stats(c); },
    },
    ready: true,
  });
}

void main();
