import { describe, expect, it, vi } from 'vitest';
import { context, ENTRIES, entry, marksIn, parse, plain, say, sections, stateOf, tell, termId, unread, type Ctx, type Entry } from '../src/codex';
import { inFight, onScreen, proven, seed, withMet, withRead } from '../src/codex/discovery';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { restOptions } from '../src/run/rest';
import { describeOffer, foilText, FOILS } from '../src/run/rewards';
import { newRun, reachable } from '../src/run/run';
import { loadMeta, saveMeta, type StorageLike } from '../src/run/save';
import { rollShop } from '../src/run/shop';
import { applyBundle, exportCode, readCode } from '../src/run/transfer';
import { VICES } from '../src/run/vices';
import { TUNING } from '../src/sim/config';
import { HAND_ORDER } from '../src/sim/hands';
import { director } from '../src/sim/director';
import { createWorld } from '../src/sim/combat';
import type { MetaState, RunState } from '../src/shared/types';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

function memory(data = new Map<string, string>()): StorageLike {
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const fresh = (): MetaState => loadMeta(memory());
const run = (meta = fresh(), patch: Partial<RunState> = {}): RunState =>
  Object.assign(newRun({ character: 'gunslinger', stake: 0, seed: 'codex', daily: false, meta }), patch);
const nobody = (): Ctx => context(fresh(), null);
/** Everything met, late in a long career: the widest every sentence gets. */
const everything = (): Ctx => {
  const meta = fresh();
  meta.codex = { met: ENTRIES.map((e) => e.id), read: [] };
  meta.stakes = { gunslinger: 7 };
  meta.characters = ['gunslinger', 'counter'];
  meta.bestAct = 3;
  const r = run(meta, { act: 3, stake: 7 });
  r.handLevels.pair = 3;
  return context(meta, r);
};
const texts = (e: Entry, c: Ctx): string[] => [say(e.short, c), ...(e.long === undefined ? [] : [say(e.long, c)])];
const isVice = (e: Entry): boolean => e.id.startsWith('vice:');

/** Every description the game marks: what a ticket or a note prints about a thing. */
function descriptions(): [string, string][] {
  const r = run();
  r.hp = 2;
  const out: [string, string][] = [
    ...VICES.map((v): [string, string] => [`vice ${v.id}`, v.desc]),
    ...FOILS.map((f): [string, string] => [`foil ${f}`, foilText(f)]),
    ...HAND_ORDER.map((hand): [string, string] => [`trick ${hand}`, describeOffer(r, { kind: 'trick', hand }).text]),
    ...FOILS.map((foil): [string, string] => [`card ${foil}`, describeOffer(r, { kind: 'card', card: { id: 1, rank: 14, suit: 'S', foil } }).text]),
    ...(['gold', 'heal', 'maxHp'] as const).map((kind): [string, string] => [kind, describeOffer(r, { kind, amount: 3 } as never).text]),
    ...restOptions(r).map((o): [string, string] => [`rest ${o.label}`, o.detail]),
  ];
  return out;
}

describe('marks', () => {
  it('splits a sentence into words and terms, and gives it back without them', () => {
    expect(parse('A [mult] and [clubs|Club].')).toEqual(['A ', { id: 'mult', text: 'mult' }, ' and ', { id: 'clubs', text: 'Club' }, '.']);
    expect(plain('[game-time|Game time] runs for [vice|vices] [dash].')).toBe('Game time runs for vices dash.');
    expect(marksIn('[mult] [chips]', '[mult]')).toEqual(['mult', 'chips']);
    expect(termId('Game time')).toBe('game-time');
  });

  it('every one of them names an entry', () => {
    const c = everything();
    const all = [...descriptions(), ...ENTRIES.flatMap((e) => texts(e, c).map((t): [string, string] => [e.id, t]))];
    for (const [where, text] of all) {
      for (const id of marksIn(text)) expect(entry(id), `${where}: [${id}]`).toBeDefined();
      expect(plain(text), where).not.toMatch(/[[\]|]/);
    }
    for (const e of ENTRIES) for (const id of e.see ?? []) expect(entry(id), `${e.id} sees ${id}`).toBeDefined();
  });

  it('no description uses a term’s word unmarked', () => {
    // Plain senses of the same words, and names.
    const allowed = [
      /burn a card/i, /Lead, Loaded or Glass foil/, /Hearts and Diamonds are one suit, and so are Spades and Clubs/,
      /a scoring Heart/, /High Cards get/, /Two Pair holding Aces/,
    ];
    const missing: string[] = [];
    for (const [where, text] of descriptions()) {
      const marked = marksIn(text);
      // Three underlines is as many as a description takes.
      expect(marked.length, `${where}: ${text}`).toBeLessThanOrEqual(3);
      if (marked.length === 3) continue;
      const bare = allowed.reduce((t, a) => t.replace(a, ''), text.replace(/\[[^\]]*\]/g, '§'));
      for (const e of ENTRIES) {
        if (marked.includes(e.id)) continue;
        for (const word of e.words ?? []) if (new RegExp(`\\b${word}\\b`, 'i').test(bare)) missing.push(`${where}: "${word}" in ${text}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('the sentences', () => {
  it('keeps a short line to one note: 90 characters, one mark', () => {
    for (const c of [nobody(), everything()]) {
      for (const e of ENTRIES.filter((x) => !isVice(x))) {
        const short = say(e.short, c);
        expect(plain(short).length, `${e.id}: ${plain(short)}`).toBeLessThanOrEqual(90);
        expect(marksIn(short).length, e.id).toBeLessThanOrEqual(1);
      }
    }
  });

  it('says nothing in pixels and uses no dash for a comma', () => {
    const c = everything();
    for (const e of ENTRIES) for (const t of texts(e, c)) expect(t, e.id).not.toMatch(/\d\s?px\b|—|–|undefined|NaN/);
  });

  it('takes its numbers from the game', () => {
    const c = nobody();
    expect(say(entry('blood')!.short, c)).toContain(`At ${TUNING.blood.perHeal} `);
    const r = run(fresh(), { vices: [{ id: 'getaway', n: 0 }] });
    expect(say(entry('dash')!.long!, context(fresh(), r))).toContain('You have 3.');
    expect(say(entry('dash')!.long!, c)).toContain('You have 2.');
    expect(say(entry('mult')!.long!, c)).toContain('32 x 2 = 64 damage, and each of its 2 hits does 45.');
    expect(say(entry('vice:body_count')!.short, context(fresh(), run(fresh(), { vices: [{ id: 'body_count', n: 7 }] })))).toContain('Kills so far: 7.');
  });
});

describe('what may be told', () => {
  it('starts with the plain things, blanks what can be met, and hides the rest entirely', () => {
    const c = nobody();
    expect(stateOf(entry('mult')!, c)).toBe('known');
    expect(stateOf(entry('foe:chip')!, c)).toBe('shrouded');
    for (const id of ['glass', 'ghost', 'stake', 'markers', 'stairs', 'foe:founder', 'endless', 'house-law', 'foe:house', 'foe:cooler', 'five-of-a-kind']) {
      expect(stateOf(entry(id)!, c), id).toBe('absent');
      expect(tell(id, c), id).toBeNull();
    }
    expect(tell('foe:chip', c)).toBeNull();
    expect(say(entry('royal-flush')!.short, c)).not.toContain('every enemy');
  });

  it('blanks the staff of a later act once it has been reached, as one row with no count', () => {
    const meta = fresh();
    const rows = (): string[] => sections(context(meta, null)).find((s) => s.group === 'enemies')!.rows
      .flatMap((r) => (r.state === 'shrouded' ? [r.line] : []));
    expect(rows().filter((l) => /higher up/.test(l))).toHaveLength(0);
    meta.bestAct = 2;
    expect(rows().filter((l) => /higher up/.test(l))).toHaveLength(1);
    expect(rows().filter((l) => /casino floor/.test(l))).toHaveLength(1);
    expect(sections(context(meta, null)).map((s) => s.group)).not.toContain('upstairs');
  });

  it('names nothing absent in any sentence a new player can reach', () => {
    const c = nobody();
    const absent = ENTRIES.filter((e) => stateOf(e, c) === 'absent' && !isVice(e));
    const names = [
      // A name counts as written; a term's own word in any case. Some have a plain sense too.
      ...absent.map((e) => new RegExp(`\\b${e.name.replace(/^The /, '').replace(/ \(.*/, '')}\\b`)),
      ...absent.flatMap((e) => e.words ?? []).map((w) => new RegExp(`\\b${w}\\b`, 'i')),
    ].filter((n) => !/\\b(Act|Boss|Lead)\\b/.test(n.source));
    const reachable = ENTRIES.filter((e) => stateOf(e, c) !== 'absent').flatMap((e) =>
      (stateOf(e, c) === 'known' ? texts(e, c) : [e.shroud!]).map((t): [string, string] => [e.id, plain(t)]));
    const leaks = reachable.flatMap(([id, t]) => names.filter((n) => n.test(t)).map((n) => `${id}: ${n.source} in ${t}`));
    expect(leaks).toEqual([]);
    for (const e of ENTRIES) for (const s of tell(e.id, c)?.see ?? []) expect(stateOf(entry(s.id)!, c), `${e.id} links ${s.id}`).toBe('known');
  });

  it('marks what has arrived until it is read', () => {
    const meta = fresh();
    meta.codex = withMet(undefined, ['foe:chip', 'mult', 'no-such-thing'])!;
    expect(meta.codex.met).toEqual(['foe:chip', 'mult']);
    // What was always there is never new.
    expect(unread(meta)).toEqual(['foe:chip']);
    expect(withMet(meta.codex, ['foe:chip'])).toBeNull();
    meta.codex = withRead(meta.codex, ['foe:chip'])!;
    expect(unread(meta)).toEqual([]);
    expect(withRead(meta.codex, ['foe:chip'])).toBeNull();
  });
});

describe('meeting things', () => {
  it('reads the tickets on a reward and in a shop', () => {
    const r = run();
    const reward = onScreen({ id: 'reward', gold: 1, taken: false, choices: [
      { kind: 'vice', viceId: 'knuckles' }, { kind: 'trick', hand: 'flush' }, { kind: 'card', card: { id: 1, rank: 9, suit: 'S', foil: 'glass' } },
    ] }, r);
    expect(reward).toEqual(expect.arrayContaining(['vice:knuckles', 'trick', 'flush', 'glass', 'char:gunslinger']));
    expect(onScreen({ id: 'shop', shop: rollShop(r) }, r)).toContain('reroll');
    expect(onScreen({ id: 'map' }, r, false)).not.toContain('marked-door');
    expect(onScreen({ id: 'map' }, r, true)).toContain('marked-door');
  });

  it('looks over a fight only when something new can have arrived', () => {
    const r = run();
    r.nodeId = reachable(r)[0]!;
    const w = createWorld(r, r.map.nodes.find((n) => n.id === r.nodeId)!);
    w.enemies.push({ kind: 'bouncer', elite: true, boss: false, affixes: ['swift'], shielded: false } as never);
    expect(inFight(w, [{ t: 'shoot', x: 0, y: 0 }, { t: 'hit', x: 0, y: 0, damage: 1, crit: false, enemyId: 1, suit: null }])).toEqual([]);
    expect(inFight(w, [{ t: 'spawn', x: 0, y: 0, kind: 'bouncer' }])).toEqual(['foe:bouncer', 'elite', 'swift']);
    expect(inFight(w, null)).toEqual(expect.arrayContaining(['foe:bouncer']));
  });

  it('starts an older career with what its record proves, all read', () => {
    const data = new Map([['deadhand.meta', JSON.stringify({
      version: 3, runs: 12, wins: 1, seenVices: ['knuckles'], unlocked: ['foil:glass', 'sidearm:rifle'], characters: ['gunslinger', 'widow'],
      history: [{ character: 'gunslinger', killer: 'pilot', won: false, rooms: 9 }],
    })]]);
    const meta = loadMeta(memory(data));
    expect(meta.codex).toBeUndefined();
    const codex = seed(meta);
    expect(codex.read).toEqual(codex.met);
    expect(codex.met).toEqual(expect.arrayContaining(['markers', 'vice:knuckles', 'glass', 'gun:rifle', 'char:widow', 'foe:pilot', 'foe:house', 'stake']));
    // Nothing the record does not show.
    for (const id of ['foe:chip', 'foe:dealer', 'ghost', 'stairs', 'foe:founder', 'endless', 'elite']) expect(codex.met, id).not.toContain(id);
    expect(proven(fresh())).toEqual([]);
  });

  it('is not lost by an older tab, nor by a copy read a while ago', () => {
    const data = new Map<string, string>();
    const s = memory(data);
    const a = loadMeta(s);
    a.codex = { met: ['foe:chip'], read: [] };
    saveMeta(s, a);
    const b = loadMeta(s);
    b.codex = { met: ['foe:chip', 'foe:die'], read: ['foe:die'] };
    saveMeta(s, b);
    saveMeta(s, a);
    // An older build rewrites the progress from fields it knows.
    const { codex: _, ...old } = loadMeta(s);
    data.set('deadhand.meta', JSON.stringify(old));
    expect(loadMeta(s).codex).toEqual({ met: ['foe:chip', 'foe:die'], read: ['foe:die'] });
  });

  it('goes with the progress to another device', async () => {
    const from = memory();
    const meta = loadMeta(from);
    meta.codex = { met: ['foe:chip'], read: [] };
    saveMeta(from, meta);
    const to = memory();
    applyBundle(to, (await readCode(await exportCode(from))).bundle);
    expect(loadMeta(to).codex).toEqual({ met: ['foe:chip'], read: [] });
  });
});

describe('the controller', () => {
  const nothing = (): void => {};
  const renderer: GameRenderer = {
    setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
    screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
  };
  const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };
  const open = (storage: StorageLike) => createController({
    stage: { addEventListener: nothing } as unknown as HTMLElement, renderer, audio, storage: storage as Storage,
    randomSeed: () => 'CODEX', today: () => '2030-01-02',
  });

  it('writes nothing until there is something, then records what each screen shows, once', () => {
    const data = new Map<string, string>();
    const storage = memory(data);
    const game = open(storage);
    expect(data.has('deadhand.codex')).toBe(false);
    vi.spyOn(director, 'start').mockImplementation((w) => { w.director = {}; });
    game.startRun({ character: 'gunslinger', sidearm: 'peacemaker', stake: 0, deckId: 'standard', sidegrade: false, daily: false });
    const met = (): string[] => loadMeta(storage).codex?.met ?? [];
    expect(met()).not.toContain('markers');
    game.meet(['foe:die']);
    expect(met()).toContain('foe:die');
    const writes = vi.spyOn(storage, 'setItem');
    game.meet(['foe:die', 'mult', 'nothing-at-all']);
    writes.mockClear();
    game.meet(['foe:die', 'mult']);
    expect(writes).not.toHaveBeenCalled();
    game.readCodex(['foe:die']);
    expect(loadMeta(storage).codex!.read).toContain('foe:die');
    vi.restoreAllMocks();
  });
});
