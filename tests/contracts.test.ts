import { describe, expect, it } from 'vitest';
import {
  CONTRACTS, contractById, FIRST_POSTED, judge, lockedFor, pinned, posted, progressOf, togglePin, type RoomFacts,
} from '../src/run/contracts';
import { CHARACTERS } from '../src/run/characters';
import { EVENTS } from '../src/run/events';
import { rollCard, rollVice } from '../src/run/rewards';
import { buyPerk, chooseEvent, enterNode, newRun, reachable, rollEvent, settle } from '../src/run/run';
import { loadMeta, loadRun, needsUpgrade, saveMeta, saveRun, type StorageLike } from '../src/run/save';
import { SIDEARMS } from '../src/run/sidearms';
import { VICES } from '../src/run/vices';
import type { MetaState, RunState } from '../src/shared/types';
import v1 from './fixtures/v1-save.json';

function memory(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const fresh = (): MetaState => loadMeta(memory());
const start = (meta: MetaState, seed = 's', daily = false): RunState =>
  newRun({ character: 'gunslinger', stake: 0, seed, daily, meta });
const room = (over: Partial<RoomFacts> = {}): RoomFacts => ({
  kind: 'fight', act: 1, hands: [], discards: 0, bigDiscard: 0, discardsLeft: 4, hits: 0, dashes: 1, bestMulti: 0, multi: 0,
  handAt: 0, seconds: 60, hp: 6, gold: 0, cleared: true, ...over,
});

describe('contract data', () => {
  it('has at least forty, each unlocking its own real thing', () => {
    expect(CONTRACTS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(CONTRACTS.map((x) => x.id)).size).toBe(CONTRACTS.length);
    expect(new Set(CONTRACTS.map((x) => x.reward)).size).toBe(CONTRACTS.length);
    const real = {
      vice: VICES.map((v) => v.id), event: EVENTS.map((e) => e.id), foil: ['glass', 'ghost'],
      character: CHARACTERS.map((c) => c.id), sidearm: SIDEARMS.map((g) => g.id),
      deck: ['pinochle', 'shaved', 'potters', 'dowry'], drink: ['coffee', 'absinthe', 'lastword'],
    };
    for (const x of CONTRACTS) {
      const [kind, id] = x.reward.split(':') as [keyof typeof real, string];
      expect(real[kind], x.id).toContain(id);
      expect(x.goal.length, x.id).toBeGreaterThan(5);
    }
  });

  it('keeps a broad starting pool with every rarity', () => {
    const locked = new Set(lockedFor(fresh()));
    const open = VICES.filter((v) => !locked.has(`vice:${v.id}`));
    expect(VICES.length - open.length).toBe(24);
    for (const [rarity, least] of [['common', 15], ['uncommon', 10], ['rare', 5]] as const) {
      expect(open.filter((v) => v.rarity === rarity).length, rarity).toBeGreaterThanOrEqual(least);
    }
    expect(EVENTS.filter((e) => !locked.has(`event:${e.id}`)).length).toBeGreaterThanOrEqual(9);
  });

  it('is not completed by simply starting a run', () => {
    const meta = fresh();
    expect(judge({ meta, run: start(meta), room: null, end: null })).toEqual([]);
  });
});

describe('progress', () => {
  it('counts what was done before a contract went up, between runs too', () => {
    const meta = fresh();
    meta.totals = { played: 1 };
    const regular = contractById('regular')!;
    expect(meta.progress).toEqual({});
    expect(progressOf(regular, meta, null)).toBe(1);
    for (const x of CONTRACTS) expect(progressOf(x, meta, null), x.id).toBeGreaterThanOrEqual(0);
  });
});

describe('pools', () => {
  it('never offers what is locked, except on a daily, which is the same for everyone', () => {
    const meta = fresh();
    const run = start(meta);
    const locked = new Set(lockedFor(meta));
    for (let i = 0; i < 600; i++) {
      const id = rollVice(run, { common: 1, uncommon: 1, rare: 1 }, new Set());
      expect(locked.has(`vice:${id}`)).toBe(false);
      expect(locked.has(`foil:${rollCard(run).foil}`)).toBe(false);
    }
    for (let i = 0; i < 40; i++) {
      const r = start(meta, `e${i}`);
      r.visited = [enterNode(r, reachable(r)[0]!).id];
      expect(locked.has(`event:${rollEvent(r).id}`)).toBe(false);
    }
    expect(start(meta, 'daily-2026-12-28', true).locked).toEqual([]);
    const out = chooseEvent(run, { id: 'tattooist', title: '', text: '', choices: [] }, 1);
    // Glass is locked, so the same choice inks a foil this player has.
    expect(out.pick).toEqual({ action: 'foil', foil: 'loaded', count: 2 });
  });

  it('adds what a contract unlocks to the run in progress at once', () => {
    const meta = fresh();
    const run = start(meta);
    expect(run.locked).toContain('vice:sunk_cost');
    const done = judge({ meta, run, room: room({ discards: 4, discardsLeft: 0 }), end: null });
    expect(done.map((x) => x.id)).toContain('spent');
    expect(run.locked).not.toContain('vice:sunk_cost');
    expect(run.done).toContain('spent');
    expect(meta.markers).toBe(done.reduce((s, x) => s + x.markers, 0));
    expect(judge({ meta, run, room: room({ discards: 4, discardsLeft: 0 }), end: null })).toEqual([]);
  });
});

describe('the board', () => {
  it('posts more after every run, and keeps three pinned', () => {
    const meta = fresh();
    // Five characters and the win itself are up from the start.
    expect(posted(meta).map((x) => x.id)).toContain('walkout');
    expect(posted(meta)).toHaveLength(6 + FIRST_POSTED);
    meta.totals.played = 4;
    expect(posted(meta)).toHaveLength(6 + FIRST_POSTED + 4);
    meta.totals.played = 20;
    expect(posted(meta)).toHaveLength(6 + FIRST_POSTED + 12 + 4);
    meta.totals.played = 99;
    expect(posted(meta)).toHaveLength(CONTRACTS.length);
    expect(pinned(meta)).toHaveLength(3);
    togglePin(meta, 'walkout');
    expect(pinned(meta)[0]!.id).toBe('walkout');
    togglePin(meta, 'walkout');
    expect(pinned(meta).map((x) => x.id)).not.toContain('walkout');
  });

  it('keeps the best progress seen', () => {
    const meta = fresh();
    const run = start(meta);
    judge({ meta, run, room: room({ hands: ['pair', 'high', 'pair'] }), end: null });
    expect(meta.progress.mixed).toBe(2);
    judge({ meta, run, room: room({ hands: ['pair'] }), end: null });
    expect(meta.progress.mixed).toBe(2);
  });

  it('counts a first death as a run sat through, not an abandoned doorway', () => {
    const meta = fresh();
    const quit = start(meta, 'quit');
    enterNode(quit, reachable(quit)[0]!);
    settle(quit, meta, false);
    expect(meta.totals.played ?? 0).toBe(0);
    expect(meta.contracts).not.toContain('sore');
    const died = start(meta, 'die');
    enterNode(died, reachable(died)[0]!);
    died.hp = 0;
    expect(settle(died, meta, false).done).toEqual(['sore']);
    expect(meta.totals).toMatchObject({ played: 1, losses: 1 });
  });

  it('adds career totals once', () => {
    const meta = fresh();
    meta.totals.played = 30;
    for (const kills of [100, 60]) {
      const run = start(meta, `k${kills}`);
      enterNode(run, reachable(run)[0]!);
      run.stats.roomsCleared = 1;
      run.stats.kills = kills;
      settle(run, meta, false);
    }
    expect(meta.totals.kills).toBe(160);
    expect(meta.contracts).toContain('heads');
  });
});

describe('upgrading a version 1 save', () => {
  const stored = () => memory({ 'deadhand.meta': v1.meta, 'deadhand.run': v1.run });
  const before = JSON.parse(v1.meta) as MetaState & { version: number };

  it('keeps every bit of progress', () => {
    const s = stored();
    expect(needsUpgrade(s)).toBe(true);
    saveMeta(s, loadMeta(s));
    expect(needsUpgrade(s)).toBe(false);
    const meta = loadMeta(stored());
    expect(meta.version).toBe(3);
    for (const key of ['perks', 'characters', 'stakes', 'seenVices', 'runs', 'wins', 'bestAct', 'bestHit', 'daily', 'tutorialDone'] as const) {
      expect(meta[key], key).toEqual(before[key]);
    }
    // Finished contracts pay out, so the purse can only have grown.
    expect(meta.markers).toBeGreaterThanOrEqual(before.markers);
    const locked = lockedFor(meta);
    for (const vice of before.seenVices) expect(locked).not.toContain(`vice:${vice}`);
    expect(locked.filter((k) => !k.startsWith('vice:'))).toEqual([]);
    expect(meta.totals.played).toBe(before.runs);
    for (const id of ['counter', 'widow', 'cheat', 'walkout']) expect(meta.contracts).toContain(id);
    expect(buyPerk(meta, 'long_arms')).toBe(true);
  });

  it('resumes the saved run as it was', () => {
    const old = JSON.parse(v1.run) as RunState & { version: number };
    const run = loadRun(stored())!;
    expect(run).not.toBeNull();
    for (const key of ['seed', 'rng', 'character', 'act', 'map', 'nodeId', 'visited', 'hp', 'maxHp', 'gold', 'deck', 'vices', 'handLevels', 'mods', 'stats'] as const) {
      expect(run[key], key).toEqual(old[key]);
    }
    expect(run).toMatchObject({ version: 3, door: null, aces: [], sidearm: 'peacemaker', deckId: 'standard', locked: [], tally: {} });
  });

  it('is stable, keeps a copy of the old save, and survives an old tab writing over it', () => {
    const s = stored();
    const first = loadMeta(s);
    expect(loadMeta(s)).toEqual(first);
    saveMeta(s, first);
    expect(JSON.parse(s.data.get('deadhand.meta.v1')!)).toEqual(before);
    expect(loadMeta(s)).toEqual(first);
    saveRun(s, loadRun(s)!);
    expect(loadRun(s)!.version).toBe(3);

    // The old build reads the new progress, drops the fields it does not know and writes it back.
    const { unlocked, contracts, progress, pinned: _p, totals, mastery, rooms, drink, grip, last, history, heard, ...rest } = first;
    s.setItem('deadhand.meta', JSON.stringify({ ...rest, version: 1, runs: first.runs + 1, markers: first.markers + 9 }));
    const back = loadMeta(s);
    expect(back.runs).toBe(first.runs + 1);
    expect(back.markers).toBe(first.markers + 9);
    expect(back.contracts).toEqual(first.contracts);
    expect(back.unlocked).toEqual(first.unlocked);
  });

  it('gives a brand new player nothing for free and refuses a save from the future', () => {
    expect(loadMeta(memory({ 'deadhand.meta': '{"version":1}' })).unlocked).toEqual([]);
    const s = memory({ 'deadhand.meta': '{"version":9,"markers":5}' });
    saveMeta(s, fresh());
    expect(s.data.get('deadhand.meta')).toBe('{"version":9,"markers":5}');
  });
});

it('names every contract it completes', () => {
  for (const x of CONTRACTS) expect(contractById(x.id)).toBe(x);
});
