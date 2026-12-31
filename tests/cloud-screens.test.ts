// The words the cloud save screens put up, and the little they ask of the engine's side.
import { describe, expect, it } from 'vitest';
import { watched } from '../src/cloud/peek';
import { StoreError, type Store } from '../src/cloud/store';
import { ago, shortName, when, wordsFor } from '../src/ui/cloud/words';

const now = new Date(2026, 4, 10, 15, 30).getTime();

describe('what cloud save says', () => {
  it('says when the save was copied as a player would', () => {
    expect(ago(now - 20_000, now)).toBe('just now');
    expect(ago(now - 61_000, now)).toBe('1 minute ago');
    expect(ago(now - 59 * 60_000, now)).toBe('59 minutes ago');
    expect(ago(new Date(2026, 4, 10, 9, 5).getTime(), now)).toBe('today at 09:05');
    expect(ago(new Date(2026, 0, 3, 14, 5).getTime(), now)).toBe('on 3 Jan at 14:05');
    expect(when(new Date(2025, 0, 3, 14, 5).getTime(), now)).toBe('3 Jan 2025 at 14:05');
    // A clock since put back does not make a time in the future "just now".
    expect(ago(now + 3_600_000, now)).toBe('today at 16:30');
  });

  it('asks for the email to be confirmed only when that is what was refused', () => {
    const refused = { state: 'waiting', reason: 'refused' } as const;
    expect(wordsFor(refused, 'email_confirmation_required').long).toContain('email address confirmed');
    expect(wordsFor(refused, 'forbidden').long).toContain('would not take the save');
    expect(wordsFor({ state: 'waiting', reason: 'offline' }, 'email_confirmation_required').long).toContain('cannot be reached');
  });

  it("shows another's name as plain, short text", () => {
    expect(shortName('ann')).toBe('ann');
    expect(shortName('a‮n\u0000n​')).toBe('ann');
    expect(shortName('x'.repeat(100))).toBe(`${'x'.repeat(23)}…`);
    // Cut between letters, never through one.
    expect(shortName('🂱'.repeat(30), 4)).toBe('🂱🂱🂱…');
  });

  it('takes note of what Puter answered without changing it', async () => {
    let fail = true;
    const store = watched({
      read: async () => {
        if (fail) throw new StoreError('refused', 'email_confirmation_required');
        return 'doc';
      },
    } as unknown as Store);
    await expect(store.read()).rejects.toBeInstanceOf(StoreError);
    expect([store.code(), store.raw()]).toEqual(['email_confirmation_required', undefined]);
    fail = false;
    await expect(store.read()).resolves.toBe('doc');
    expect([store.code(), store.raw()]).toEqual(['', 'doc']);
  });
});
