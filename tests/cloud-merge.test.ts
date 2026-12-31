// The document, and the laws the merge keeps.
import { describe, expect, it } from 'vitest';
import { decodeDoc, encodeDoc, FORMAT, MAX_WRITE, type CloudDoc } from '../src/cloud/doc';
import { merge, spent } from '../src/cloud/merge';
import { bundleOf, keyOf, sideOf, type Side } from '../src/cloud/side';
import { shelf } from '../src/run/bundle';
import { judge } from '../src/run/contracts';
import { PERKS } from '../src/run/perks';
import { ENDED_KEPT, loadMeta } from '../src/run/save';
import { CHARACTERS_HERE, Device, World } from './cloud-kit';

function play(w: World, d: Device, steps: number): void {
  for (let i = 0; i < steps; i++) {
    // Runs end at different moments, which is the order history is kept in.
    w.pass(1);
    const r = w.dice.next();
    if (r < 0.55) d.playRoom(w.dice.int(12), w.dice.chance(0.93));
    else if (r < 0.62) d.startRun({ character: w.dice.pick(CHARACTERS_HERE), daily: w.dice.chance(0.3) });
    else if (r < 0.7) d.abandon();
    else if (r < 0.9) d.buy(w.dice.pick(PERKS).id);
    else if (r < 0.95) d.restore(w.dice.pick(['bar', 'gunsmith'] as const));
    else d.pin();
  }
}
const side = (d: Device, at: number): Side => sideOf(d.progress(), at);
/** A shared start and two ways on from it. */
function fork(seed: number): { base: Side; a: Side; b: Side } {
  const w = new World(seed);
  const a = w.device('a');
  play(w, a, 25);
  const base = side(a, 0);
  const b = w.device('b');
  for (const [k, v] of Object.entries(a.storage.all())) b.storage.setItem(k, v);
  play(w, a, w.dice.int(20));
  play(w, b, w.dice.int(20));
  return { base, a: side(a, 1), b: side(b, 2) };
}
function merged(base: Side, a: Side, b: Side, keep?: 'a' | 'b'): Side {
  const got = merge(base, a, b, keep);
  if ('ask' in got) throw new Error('asked');
  return got.side;
}

describe('merging', () => {
  it('does not care which side is which, and repeating it changes nothing', () => {
    let asks = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { base, a, b } = fork(seed);
      const ask = 'ask' in merge(base, a, b);
      if (ask) asks++;
      const one = merged(base, a, b, ask ? 'a' : undefined);
      const other = merged(base, b, a, ask ? 'b' : undefined);
      expect(keyOf(other), `seed ${seed}`).toBe(keyOf(one));
      expect(one.meta.markers, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(keyOf(merged(base, one, one)), `seed ${seed}`).toBe(keyOf(one));
      // Meeting one of the two again, as after a lost reply, adds nothing.
      const again = merged(b, one, b);
      expect(keyOf(again), `seed ${seed}`).toBe(keyOf(one));
      // One side unchanged gives the other, but for what the board notes of a career as soon as it looks.
      const looked = structuredClone(a);
      judge({ meta: looked.meta, run: null, room: null, end: null });
      looked.meta.pinned = looked.meta.pinned.filter((id) => !looked.meta.contracts.includes(id));
      expect(keyOf(merged(base, base, a)), `seed ${seed}`).toBe(keyOf(looked));
    }
    expect(asks).toBeGreaterThan(0);
  });

  it('can end differently by the order three devices arrive in, when they spent the same markers', () => {
    const start = new World().device('x');
    start.change((m) => { m.markers = 12; m.runs = 1; });
    const base = side(start, 0);
    const buying = (perks: Record<string, number>): Side => {
      const s = structuredClone(base);
      s.meta.perks = perks;
      s.meta.markers = 12 - spent(s.meta);
      return s;
    };
    const [x, y, z] = [buying({ nest_egg: 1 }), buying({ long_arms: 1 }), buying({ light_feet: 1 })];
    const first = merged(base, merged(base, x, y), z);
    const second = merged(base, merged(base, y, z), x);
    for (const m of [first, second]) expect(m.meta.markers).toBe(12 - spent(m.meta));
    // Which purchase stays is the order's to say; the devices still agree, since they all take the one cloud copy.
    expect(first.meta.perks).not.toEqual(second.meta.perks);
  });
});

async function sample(): Promise<CloudDoc> {
  const w = new World(3);
  const d = w.device('a');
  play(w, d, 40);
  return { format: FORMAT, schema: 3, career: 'c', epoch: 1, seen: { a: 1 }, ids: { a: 'x' }, by: 'a', at: 5, bundle: bundleOf(side(d, 5), 3, true) };
}

describe('the cloud document', () => {
  it('comes back as it went', async () => {
    const doc = await sample();
    const got = await decodeDoc(await encodeDoc(doc), 3);
    expect(got).toEqual({ state: 'ok', doc });
  });

  it('says empty only when there is nothing', async () => {
    expect(await decodeDoc(null, 3)).toEqual({ state: 'empty' });
    for (const raw of ['', 'x', 'e30=', 'not base64 !', 'A'.repeat(500_000), 7 as unknown as string]) {
      expect(await decodeDoc(raw, 3), String(raw).slice(0, 20)).toEqual({ state: 'damaged' });
    }
  });

  it('is damaged when cut anywhere', async () => {
    const whole = await encodeDoc(await sample());
    for (let i = 0; i < 40; i++) {
      const cut = whole.slice(0, Math.floor((whole.length * i) / 40));
      expect((await decodeDoc(cut, 3)).state, `${i}/40`).toBe('damaged');
    }
  });

  it('is damaged when a part is missing, and newer when from a newer build', async () => {
    const doc = await sample();
    const read = async (v: unknown, schema = 3): Promise<string> => (await decodeDoc(await encodeDoc(v as CloudDoc), schema)).state;
    for (const k of ['format', 'schema', 'career', 'epoch', 'seen', 'by', 'at', 'bundle'] as const) {
      expect(await read({ ...doc, [k]: undefined }), k).toBe('damaged');
    }
    expect(await read({ ...doc, bundle: {} })).toBe('damaged');
    expect(await read({ ...doc, bundle: { 'deadhand.meta': '{' } })).toBe('damaged');
    expect(await read([doc])).toBe('damaged');
    expect(await read({ ...doc, format: FORMAT + 1, bundle: 'another shape' })).toBe('newer');
    expect(await read({ ...doc, schema: 4 })).toBe('newer');
    expect(await read({ ...doc, bundle: { 'deadhand.meta': JSON.stringify({ version: 4 }) } })).toBe('newer');
  });

  it('stays far under what Puter takes, with every list full', async () => {
    const w = new World(9);
    const d = w.device('a');
    for (let i = 0; i < 60; i++) { d.startRun({ daily: true }); d.playRoom(); d.abandon(); }
    const s = side(d, 0);
    const meta = s.meta;
    meta.ended = Array.from({ length: ENDED_KEPT }, (_, i) => ({ ...meta.ended![0]!, id: `run-${i}-${w.dice.next()}`, n: i }));
    meta.daily = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`2026-${i}`, w.dice.int(30)]));
    meta.weekly = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`2026-W${i}`, { won: true, rooms: 24, seconds: w.dice.int(3000) }]));
    const out = await encodeDoc({ ...(await sample()), bundle: bundleOf(s, 3, true) });
    expect(out.length).toBeLessThan(MAX_WRITE / 4);
    expect(loadMeta(shelf(bundleOf(s, 3, true))).ended).toHaveLength(ENDED_KEPT);
  });
});
