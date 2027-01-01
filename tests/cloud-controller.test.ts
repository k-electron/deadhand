// Cloud saves joined to the real controller: dormant until turned on, and progress taken without a reload.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connect } from '../src/cloud';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { openProfiles, profileView, writeBoth } from '../src/run/profiles';
import { loadMeta } from '../src/run/save';
import { cut, Device, memory, World } from './cloud-kit';

const shown: (() => void)[] = [];
const ticks: (() => void)[] = [];
vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });
vi.stubGlobal('document', { hidden: false, addEventListener: (_: string, f: () => void) => shown.push(f) });

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };

function game(d: Device) {
  const g = createController({
    stage: { addEventListener: nothing } as unknown as HTMLElement, renderer, audio, storage: d.storage,
    randomSeed: () => `seed-${d.name}`, today: () => '2030-01-02',
  });
  vi.stubGlobal('setInterval', (f: () => void) => ticks.push(f));
  let id = 0;
  const { open: sync } = connect(g, {
    base: d.storage, profile: 1, store: (p) => d.storeFor(p), random: () => `${d.name}-${++id}`, otherApplied: nothing,
  });
  return { g, sync };
}
/** Everything the last move started has run its course. */
const settled = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 5 });

async function cloud(): Promise<{ w: World; a: Device }> {
  const w = new World();
  const a = w.device('a');
  a.startRun();
  a.playRoom();
  a.playRoom();
  a.abandon();
  a.playRoom();
  await a.go();
  return { w, a };
}

beforeEach(() => { shown.length = 0; ticks.length = 0; });

describe('the game with cloud saves joined', () => {
  it('touches neither the store nor the save until turned on', async () => {
    const { w } = await cloud();
    const b = w.device('b');
    const { g, sync } = game(b);
    g.startRun({ character: 'gunslinger', stake: 0, seed: 'x' });
    g.goto('title');
    for (const f of [...shown, ...ticks]) f();
    await new Promise((r) => setTimeout(r, 20));
    expect(b.store.calls).toEqual([]);
    expect(sync.status.value).toEqual({ state: 'off' });
    expect(Object.keys(b.storage.all()).filter((k) => k.startsWith('deadhand.sync'))).toEqual([]);
  });

  it('takes the cloud on the title, without a reload, and offers to go on with its run', async () => {
    const { w, a } = await cloud();
    const b = w.device('b');
    const { g, sync } = game(b);
    expect([g.meta.value.runs, g.hasSavedRun.value]).toEqual([0, false]);
    const rev = g.rev.value;
    await sync.start();
    expect(sync.status.value.state).toBe('saved');
    expect([g.meta.value.runs, g.hasSavedRun.value]).toEqual([1, true]);
    expect(g.rev.value).toBeGreaterThan(rev);
    g.continueRun();
    expect(g.run.value!.id).toBe(a.run!.id);
  });

  it('leaves a run being played alone, and brings the news in at the title', async () => {
    const { w, a } = await cloud();
    const b = w.device('b');
    const { g, sync } = game(b);
    await sync.start();
    g.continueRun();
    // Continuing is a change of screen: let what that sends arrive before the other device moves.
    await new Promise((r) => setTimeout(r, 0));
    await sync.sync('auto');
    await a.go('launch');
    w.pass(3);
    a.abandon();
    await a.go();
    await sync.sync('launch');
    expect(sync.status.value).toEqual({ state: 'waiting', reason: 'play' });
    expect(g.run.value).not.toBeNull();
    g.goto('title');
    await settled(() => expect(g.hasSavedRun.value).toBe(false));
    expect(g.meta.value.runs).toBe(2);
  });

  it('sends what a session did once back at the title', async () => {
    const { w, a } = await cloud();
    const b = w.device('b');
    const { g, sync } = game(b);
    await sync.start();
    const writes = (): number => b.store.calls.filter((c) => c === 'write').length;
    const n = writes();
    g.startRun({ character: 'gunslinger', stake: 0, seed: 'mine' });
    g.goto('title');
    await settled(() => expect(writes()).toBe(n + 1));
    await a.go('launch');
    expect(a.run!.seed).toBe('mine');
  });
});

describe('a "Keep both" whose page died half way', () => {
  it('is finished by another open tab before that tab writes, and this device\'s save is not lost', () => {
    const career = (runs: number) => JSON.stringify({ version: 3, runs });
    // A page can die before any one of the writes that follow the note.
    for (let at = 1; at < 5; at++) {
      const base = memory({ 'deadhand.meta': career(3), 'deadhand.learned': '["mine"]' });
      cut({ storage: base }, at, 'closed');
      expect(() => writeBoth(base, { 'deadhand.meta': career(7), 'deadhand.learned': '["cloud"]' },
        { 'deadhand.meta': career(3), 'deadhand.learned': '["mine"]' })).toThrow();
      base.trip = null;
      const g = createController({
        stage: { addEventListener: () => {} } as unknown as HTMLElement, renderer, audio,
        storage: profileView(base, 1), randomSeed: () => 'seed', today: () => '2030-01-02',
      });
      g.hear('any');
      // The next start.
      openProfiles({ base, tab: memory(), lasts: true, loadable: () => true, reload: () => {} });
      const runs = [1, 2].map((id) => loadMeta(profileView(base, id as 1 | 2)).runs);
      expect(runs, `died at write ${at}`).toEqual([7, 3]);
    }
  });
});
