// When cloud save is put to the player, and what is said: who is asked, which news earns a card, and words that are
// true of whoever reads them.
import { describe, expect, it } from 'vitest';
import { anything, cardWords, endWords, goodMoment, ON_IOS_APP, opening, standing, type Career, type Here } from '../src/ui/cloud/rules';

const fresh: Here = { lasts: true, outdated: false, inPuter: false, on: false, signedIn: false, signedOut: false, saved: false, chose: false };
const at = (o: Partial<Here>) => standing({ ...fresh, ...o });

describe('where a player stands', () => {
  it('is new only with nothing saved, no answer and not signed in', () => {
    expect(at({})).toBe('new');
    expect(at({ saved: true })).toBe('local');
    expect(at({ chose: true })).toBe('local');
    expect(at({ signedIn: true })).toBe('local');
  });

  it('is left alone when signed in with cloud save on, inside Puter, or where nothing could be copied', () => {
    expect(at({ on: true, signedIn: true, saved: true })).toBe('none');
    expect(at({ inPuter: true, saved: true })).toBe('none');
    expect(at({ inPuter: true })).toBe('none');
    expect(at({ lasts: false })).toBe('none');
    expect(at({ lasts: false, saved: true })).toBe('none');
    expect(at({ outdated: true, saved: true })).toBe('none');
  });

  it('is signed out when cloud save is on and the session is gone', () => {
    expect(at({ on: true, saved: true })).toBe('signed-out');
    expect(at({ on: true, signedIn: true, signedOut: true })).toBe('signed-out');
  });

  it('counts only what a player would mind losing as a save', () => {
    const none: Career = { runs: 0, wins: 0, markers: 0, rooms: [], perks: {}, contracts: [] };
    expect(anything(none, false)).toBe(false);
    expect(anything({ ...none, perks: { old_flame: 0 } }, false)).toBe(false);
    for (const meta of [{ runs: 1 }, { markers: 3 }, { rooms: ['bar'] }, { perks: { old_flame: 1 } }, { contracts: ['widow'] }]) {
      expect(anything({ ...none, ...meta }, false), JSON.stringify(meta)).toBe(true);
    }
    expect(anything(none, true)).toBe(true);
  });

  it('asks an iPhone home-screen app to sign in, as everyone else', () => {
    expect(ON_IOS_APP).toBe(true);
  });
});

describe('the first button for someone new', () => {
  const o = { ready: true, broken: false, signing: false, tried: null };

  it('waits for the rest, then offers to sign in', () => {
    expect(opening({ ...o, ready: false })).toBe('wait');
    expect(opening(o)).toBe('ready');
    expect(opening({ ...o, signing: true })).toBe('signing');
  });

  it('gives the usual Play when signing in cannot be had', () => {
    expect(opening({ ...o, broken: true })).toBe('fallback');
    expect(opening({ ...o, ready: false, broken: true })).toBe('fallback');
    for (const tried of ['blocked', 'pad', 'timed-out', 'unavailable']) expect(opening({ ...o, tried }), tried).toBe('fallback');
  });

  it('goes back to the same choice when the window is closed', () => {
    expect(opening({ ...o, tried: 'closed' })).toBe('ready');
  });
});

describe('the news that earns a card at the end of a run', () => {
  const run = { runs: 5, wins: 2, won: false, climb: false, done: [] as string[] };

  it('is the first finished run, the first win or a new character, and nothing else', () => {
    expect(goodMoment(run)).toBeNull();
    expect(goodMoment({ ...run, runs: 1, wins: 0 })).toBe('run');
    expect(goodMoment({ ...run, won: true, wins: 1 })).toBe('win');
    expect(goodMoment({ ...run, won: true, wins: 2 })).toBeNull();
    expect(goodMoment({ ...run, done: ['widow'] })).toBe('character');
    // A contract that opens something else is not one of them.
    expect(goodMoment({ ...run, done: ['walk_out'] })).toBeNull();
  });

  it('does not count the climb past the House as a first of anything', () => {
    expect(goodMoment({ ...run, runs: 1, wins: 1, won: true, climb: true })).toBeNull();
    expect(goodMoment({ ...run, climb: true, done: ['widow'] })).toBe('character');
  });
});

describe('what the cards say', () => {
  const n = { runs: 57, wins: 9, markers: 4321, savedRun: false };

  it('names the numbers that are kept only here', () => {
    expect(cardWords('local', n).lead).toBe('57 runs, 9 wins and 4321 markers are kept only in this browser.');
    expect(cardWords('local', { ...n, runs: 1, wins: 0, markers: 0 }).lead).toBe('1 run is kept only in this browser.');
    expect(cardWords('local', { ...n, runs: 2, wins: 0, markers: 1 }).lead).toBe('2 runs and 1 marker are kept only in this browser.');
    expect(cardWords('local', { runs: 0, wins: 0, markers: 0, savedRun: true }).lead).toBe('Your run is kept only in this browser.');
    expect(cardWords('local', { runs: 0, wins: 0, markers: 0, savedRun: false }).lead).toBe('Your progress is kept only in this browser.');
  });

  it('does not say "only here" of what is also in the cloud', () => {
    const off = cardWords('off', n);
    expect(off.lead).toBe('Cloud save is off, so new progress is kept only in this browser.');
    expect(off.more).toContain('You have 57 runs, 9 wins and 4321 markers here.');
  });

  it('asks someone signed out to sign in again', () => {
    const out = cardWords('signed-out', n);
    expect(out.lead).toBe('Sign in again to keep saving to the cloud.');
    expect(out.action).toBe('Sign in again');
    expect(out.more).toContain('57 runs');
  });

  it('names what was gained, and says the service is free, optional and another company', () => {
    const end = endWords({ wins: 0, markers: 34, characters: 2, off: false });
    expect(end.lead).toBe('You have 34 markers and 2 characters. Right now they live only in this browser.');
    expect(end.more).toBe('Free and optional. It uses your account at Puter, a separate company.');
    expect(endWords({ wins: 0, markers: 1, characters: 1, off: false }).lead).toBe('You have 1 marker. Right now it lives only in this browser.');
    expect(endWords({ wins: 0, markers: 0, characters: 1, off: false }).lead).toBe('Your first run is done. Right now your progress lives only in this browser.');
    expect(endWords({ wins: 1, markers: 90, characters: 1, off: true }).lead)
      .toBe('You have 1 win and 90 markers. Cloud save is off, so anything new stays only in this browser.');
  });

  it('keeps to plain words', () => {
    const all = [cardWords('local', n), cardWords('off', n), cardWords('signed-out', n), endWords({ wins: 1, markers: 1, characters: 3, off: false })];
    expect(JSON.stringify(all)).not.toMatch(/sync|token|gold|forever|hurry|lose everything/i);
  });
});
