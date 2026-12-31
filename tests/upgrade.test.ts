// The list of upgrade steps, proven with steps that exist only here: none is shipped yet.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shelf, type Bundle } from '../src/run/bundle';
import { CONTRACTS } from '../src/run/contracts';
import { newRun, reachable, enterNode, settle } from '../src/run/run';
import { loadMeta, loadRun, META_VERSION, newerStored, saveMeta, saveRun, saveSession, type StorageLike } from '../src/run/save';
import { STEPS, type UpgradeStep } from '../src/run/steps';
import { exportCode, readCode } from '../src/run/transfer';
import { closeNotes, copyKey, guard, pendingNotes, upgrade, upgradeStored } from '../src/run/upgrade';
import type { MetaState } from '../src/shared/types';
import { runHeadline } from '../src/ui/cause';

const NEXT = META_VERSION + 1;
/** Everything that can be reset, at once. */
const ALL: UpgradeStep = {
  to: NEXT, resets: ['run', 'stakes', 'daily', 'weekly'], refundPerks: { nest_egg: [7, 11, 13], long_arms: [100] },
  markers: 5, message: 'Perks were sold back.',
};

const fixture = (name: string): Bundle => {
  const raw = JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => {
    const key = k.startsWith('deadhand.') ? k : `deadhand.${k}`;
    return [key, typeof v === 'string' ? v : JSON.stringify(v)];
  }));
};

/** A career with something in every part, and a run two rooms in. */
function bundle(): Bundle {
  const s = shelf({});
  const meta = loadMeta(s);
  Object.assign(meta, {
    markers: 40, runs: 4, wins: 1, perks: { nest_egg: 2, thick_hide: 1 }, stakes: { gunslinger: 3 },
    daily: { '2030-01-01': 6 }, weekly: { '2030-W01': { won: true, rooms: 9, seconds: 4 } }, rooms: ['bar'], totals: { played: 4, losses: 3 },
  } satisfies Partial<MetaState>);
  saveMeta(s, meta);
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'up', daily: false, meta, id: 'the-run' });
  enterNode(run, reachable(run)[0]!);
  enterNode(run, reachable(run)[0]!);
  run.stats.roomsCleared = 1;
  run.stats.kills = 9;
  saveRun(s, run);
  saveSession(s, run, { id: 'combat' }, null);
  return s.all();
}
const meta = (b: Bundle) => JSON.parse(b['deadhand.meta']!) as MetaState;

describe('upgrade steps', () => {
  it('ships none, and then changes nothing at all', () => {
    expect(STEPS).toEqual([]);
    for (const b of [bundle(), fixture('v1-save.json'), fixture('v2-save.json'), {}]) expect(upgrade(b)).toBe(b);
  });

  it('are listed in order, each above the version before it', () => {
    // Holds for whatever is added to the list: META_VERSION follows the last of them.
    const to = STEPS.map((s) => s.to);
    expect(to).toEqual([...new Set(to)].sort((a, b) => a - b));
    expect(to.every((v) => v > 3 && v <= META_VERSION)).toBe(true);
  });

  it('resets each part alone, and keeps the rest', () => {
    const before = loadMeta(shelf(bundle()));
    for (const part of ['stakes', 'daily', 'weekly'] as const) {
      const out = upgrade(bundle(), [{ to: NEXT, resets: [part] }]);
      expect(meta(out), part).toEqual({ ...before, [part]: {}, version: NEXT });
      expect(loadRun(shelf(out)), part).toEqual(loadRun(shelf(bundle())));
      expect(out['deadhand.screen']).toBe(bundle()['deadhand.screen']);
    }
  });

  it('sells perks back at the prices frozen in the step, and only those it names', () => {
    const out = upgrade(bundle(), [{ to: NEXT, refundPerks: { nest_egg: [7, 11, 13] } }]);
    expect(meta(out)).toMatchObject({ markers: 40 + 7 + 11, perks: { thick_hide: 1 }, stakes: { gunslinger: 3 } });
  });

  it('pays a perk that is no longer sold, and a withdrawn one only once', () => {
    const b = { 'deadhand.meta': JSON.stringify({ version: 3, markers: 0, runs: 1, perks: { gone_perk: 1, deep_breath: 1 } }) };
    const out = upgrade(b, [{ to: NEXT, refundPerks: { gone_perk: [30], deep_breath: [500] } }]);
    // deep_breath was withdrawn before this step and is paid by the reader, at its own price.
    expect(meta(out)).toMatchObject({ markers: 30 + 14, perks: {} });
  });

  it('closes a run fairly: paid as walking away pays, and no loss', () => {
    const b = bundle();
    const walked = loadMeta(shelf(b));
    settle(loadRun(shelf(b))!, walked, false);
    // Walking away also completes "lose a run", which a run the game closed does not.
    expect(walked.contracts).toContain('sore');
    const sore = CONTRACTS.find((c) => c.id === 'sore')!.markers;
    const out = upgrade(b, [{ to: NEXT, resets: ['run'] }]);
    expect(out['deadhand.run']).toBeUndefined();
    expect(out['deadhand.run.bak']).toBeUndefined();
    expect(out['deadhand.screen']).toBeUndefined();
    const after = meta(out);
    expect(walked.markers - sore).toBeGreaterThan(40);
    expect(after.markers).toBe(walked.markers - sore);
    // Mastery counts contracts done in the run, so it too is short of that one.
    expect(after.mastery.gunslinger).toBeGreaterThan(0);
    expect(after.runs).toBe(5);
    expect(after.totals).toMatchObject({ played: 5, losses: 3, kills: 9 });
    expect(after.contracts).not.toContain('sore');
    expect(after.history[0]).toMatchObject({ id: 'the-run', won: false, rooms: 2 });
    expect(runHeadline(after.history[0]!)).toBe('Closed by an update');
  });

  it('changes nothing the second time, and two copies upgraded apart agree', () => {
    for (const b of [bundle(), fixture('v1-save.json'), fixture('v2-save.json')]) {
      const once = upgrade({ ...b }, [ALL]);
      expect(upgrade(once, [ALL])).toBe(once);
      expect(upgrade({ ...b }, [ALL])).toEqual(once);
    }
  });

  it('runs a version 1 career through the reader first, then the steps', () => {
    const v1 = fixture('v1-save.json');
    const read = loadMeta(shelf(v1));
    const out = meta(upgrade(v1, [{ to: NEXT, markers: 5 }]));
    expect(out).toEqual({ ...read, markers: read.markers + 5, version: NEXT });
  });

  it('applies only the steps above the stored version, in order', () => {
    const steps: UpgradeStep[] = [{ to: NEXT, markers: 1 }, { to: NEXT + 1, markers: 100 }];
    expect(meta(upgrade(bundle(), steps))).toMatchObject({ markers: 141, version: NEXT + 1 });
    const mid = upgrade(bundle(), steps.slice(0, 1));
    expect(meta(upgrade(mid, steps))).toMatchObject({ markers: 141, version: NEXT + 1 });
  });
});

describe('upgrading what is stored', () => {
  const stored = () => shelf(bundle());

  it('keeps a copy of how it was, and says its piece until closed', () => {
    const s = stored();
    const before = s.all();
    expect(upgradeStored(s, [ALL])).toBe(true);
    expect(JSON.parse(s.getItem(copyKey(3))!)).toEqual(before);
    expect(s.getItem('deadhand.run')).toBeNull();
    const said = [{ id: `v${NEXT}`, text: 'Perks were sold back.' }];
    expect(pendingNotes(s)).toEqual(said);
    expect(pendingNotes(s)).toEqual(said);
    closeNotes(s, [`v${NEXT}`]);
    expect(pendingNotes(s)).toEqual([]);
    const after = s.all();
    expect(upgradeStored(s, [ALL])).toBe(true);
    expect(s.all()).toEqual(after);
  });

  it('leaves a blank device blank: a new career starts at the newest version', () => {
    const s = shelf({});
    upgradeStored(s, [ALL]);
    expect(s.all()).toEqual({});
  });

  it('is left alone by the build that does not know the step', () => {
    const s = stored() as unknown as Storage;
    upgradeStored(s, [ALL]);
    expect(newerStored(s)).toBe(true);
    const gate = guard(s);
    const kept = (s as unknown as ReturnType<typeof shelf>).all();
    for (const k of Object.keys(kept)) { gate.setItem(k, '{}'); gate.removeItem(k); }
    saveMeta(s, loadMeta(s));
    expect((s as unknown as ReturnType<typeof shelf>).all()).toEqual(kept);
  });

  it('writes nothing where there is no room for the copy, and lets nothing mark the step as done', () => {
    const inner = stored();
    const before = inner.all();
    const full: StorageLike = { ...inner, setItem: (k) => { if (k !== 'deadhand.settings') throw new Error('full'); } };
    expect(upgradeStored(full, [ALL])).toBe(false);
    expect(inner.all()).toEqual(before);
    const gate = guard(inner as unknown as Storage, [ALL]);
    saveMeta(gate, loadMeta(gate));
    gate.removeItem('deadhand.run');
    expect(inner.all()).toEqual(before);
    gate.setItem('deadhand.settings', '{"music":0}');
    expect(inner.getItem('deadhand.settings')).toBe('{"music":0}');
  });

  it('is the same for a pasted code', async () => {
    // No step ships, so a code of an old save comes through as it was.
    const { bundle: out } = await readCode(await exportCode(shelf(fixture('v2-save.json'))));
    expect(out['deadhand.meta']).toBe(fixture('v2-save.json')['deadhand.meta']);
  });
});
