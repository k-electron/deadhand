// Progress written by a newer version than this one must come through whatever this one is made to do.
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { reachable } from '../src/run/run';
import { applyBundle, exportCode, readCode } from '../src/run/transfer';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

let tabs = 0;
const open = (storage: Storage) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement,
  renderer, audio, storage,
  randomSeed: () => `TAB${++tabs}`,
  today: () => '2030-01-02',
});
type Game = ReturnType<typeof open>;

const DEVICE = ['deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.hints'];
/** Everything stored that was earned or played, as it stands. */
function progress(storage: Storage): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)!;
    if (!DEVICE.includes(k)) out[k] = storage.getItem(k)!;
  }
  return out;
}

/** What a later build leaves behind: its version number, and fields this one has never heard of. */
function upgradeElsewhere(storage: Storage, key: 'deadhand.meta' | 'deadhand.run' = 'deadhand.meta'): void {
  const v = JSON.parse(storage.getItem(key)!) as Record<string, unknown>;
  const text = JSON.stringify({ ...v, version: 99, later: ['kept'] });
  storage.setItem(key, text);
  storage.setItem(`${key}.bak`, text);
}

/** A career with something in it, and a run three rooms in. */
function played(): { g: Game; storage: Storage } {
  const storage = memory();
  const g = open(storage);
  g.startRun({ character: 'gunslinger', stake: 0, seed: 'newer' });
  const run = g.run.value!;
  g.chooseNode(reachable(run)[0]!);
  run.stats.roomsCleared = 2;
  run.stats.kills = 40;
  storage.setItem('deadhand.run', JSON.stringify({ ...run, visited: [0, 3, 6], nodeId: 6 }));
  storage.setItem('deadhand.meta', JSON.stringify({ ...JSON.parse(storage.getItem('deadhand.meta')!), markers: 200, runs: 5 }));
  return { g, storage };
}

/** Everything a player can press from the menus. */
function pressEverything(g: Game): void {
  g.continueRun();
  g.abandonRun();
  g.startRun({ character: 'gunslinger', stake: 0 });
  g.startRun({ character: 'gunslinger', stake: 0, daily: true });
  g.goto('parlour');
  g.pinContract('cheat');
  g.buyPerk('nest_egg');
  g.restoreRoom('bar');
  g.pour(null);
  g.fitGrip(null);
  g.hear('clerk0');
  g.learn('aces');
  g.meet(['flush']);
  g.readCodex(['flush']);
  g.startPractice();
  g.skipStep();
  g.endPractice(true);
  g.leaving();
}

const frames = (g: Game, n: number): void => { for (let i = 0; i < n; i++) g.frame(0.05); };

describe('progress from a newer version', () => {
  it.each(['deadhand.meta', 'deadhand.run'] as const)('is left exactly as it was when the newer part is %s', (key) => {
    const { storage } = played();
    upgradeElsewhere(storage, key);
    const before = progress(storage);
    const g = open(storage);
    expect(g.notice.value).toMatch(/newer version/);
    pressEverything(g);
    expect(progress(storage)).toEqual(before);
    expect(g.screen.value.id).toBe('title');
    expect(g.run.value).toBeNull();
    expect(g.notice.value).toMatch(/newer version/);
  });

  it('still keeps the settings of the device', () => {
    const { storage } = played();
    upgradeElsewhere(storage);
    const g = open(storage);
    g.setSettings({ music: 0.1, autoSort: 'suit' });
    expect(JSON.parse(storage.getItem('deadhand.settings')!)).toMatchObject({ music: 0.1, autoSort: 'suit' });
  });

  for (const [how, status] of [['a death', 'dead'], ['a room won', 'cleared']] as const) {
    it(`is not touched by ${how} in a tab that was already open`, () => {
      const storage = memory();
      const g = open(storage);
      g.startRun({ character: 'gunslinger', stake: 0, seed: 'open' });
      g.chooseNode(reachable(g.run.value!)[0]!);
      // Another tab, a newer build, takes the save while this one sits in a fight.
      upgradeElsewhere(storage);
      const before = progress(storage);
      g.sortHand('suit');
      frames(g, 2);
      g.world!.status = status;
      frames(g, 200);
      g.leaving();
      expect(progress(storage)).toEqual(before);
    });
  }

  it('sends an open tab back to the title as soon as it hears of it', () => {
    const storage = memory();
    const g = open(storage);
    g.startRun({ character: 'gunslinger', stake: 0, seed: 'heard' });
    g.chooseNode(reachable(g.run.value!)[0]!);
    upgradeElsewhere(storage);
    g.sync('deadhand.meta');
    expect(g.screen.value.id).toBe('title');
    expect(g.notice.value).toMatch(/newer version/);
  });

  it('is not replaced by a code, and a code with a newer run is refused', async () => {
    const { storage } = played();
    const code = await exportCode(storage);
    const { bundle } = await readCode(code);
    upgradeElsewhere(storage, 'deadhand.run');
    const before = progress(storage);
    expect(() => applyBundle(storage, bundle)).toThrow(/newer version/);
    expect(progress(storage)).toEqual(before);
    await expect(readCode(await exportCode(storage))).rejects.toThrow(/newer version/);
  });
});
