// Signing in, against a pretend Puter window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { token } from '../src/cloud/session';
import { cancelSignIn, signedIn, signIn, signOut } from '../src/cloud/signin';

const APP = 'app-00000000-0000-4000-8000-000000000000';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
  };
}

interface Popup { closed: boolean; close(): void; focus(): void; postMessage: ReturnType<typeof vi.fn>; url: string }
let opened: Popup[];
let block: boolean;
let listeners: Set<(e: MessageEvent) => void>;

beforeEach(() => {
  vi.useFakeTimers();
  opened = [];
  block = false;
  listeners = new Set();
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('location', { protocol: 'https:', origin: 'https://game.test' });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('window', {
    open: (url: string) => {
      if (block) return null;
      const p: Popup = { url, closed: false, close() { this.closed = true; }, focus: vi.fn(), postMessage: vi.fn() };
      opened.push(p);
      return p;
    },
    addEventListener: (_: string, f: (e: MessageEvent) => void) => listeners.add(f),
    removeEventListener: (_: string, f: (e: MessageEvent) => void) => listeners.delete(f),
  });
});
afterEach(() => { signOut(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const hear = (data: unknown, source: unknown = opened.at(-1), origin = 'https://puter.com') => {
  for (const f of [...listeners]) f({ data, source, origin } as MessageEvent);
};
const msgId = () => new URL(opened.at(-1)!.url).searchParams.get('msg_id');
const answer = (more: object = {}) => ({ msg: 'puter.token', msg_id: msgId(), success: true, token: 'tok', ...more });

describe('sign-in', () => {
  it('opens Puter\'s window at once, asking for no temporary account', async () => {
    const result = signIn({ app: APP });
    // Before anything is awaited: the tap's permission to open a window does not outlast that.
    expect(opened).toHaveLength(1);
    const url = new URL(opened[0]!.url);
    expect(url.origin + url.pathname).toBe('https://puter.com/action/sign-in');
    expect(url.searchParams.get('embedded_in_popup')).toBe('true');
    expect(opened[0]!.url).not.toContain('temp');
    hear(answer());
    expect(await result).toBe('signed-in');
    expect(token()).toBe('tok');
    expect(signedIn()).toBe(true);
    expect(opened[0]!.closed).toBe(true);
    expect(listeners.size).toBe(0);
    signOut();
    expect(token()).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('answers the window when it asks who opened it', async () => {
    const result = signIn({ app: APP });
    hear({ msg: 'requestOrigin' });
    expect(opened[0]!.postMessage).toHaveBeenCalledWith({ msg: 'originResponse' }, 'https://puter.com');
    cancelSignIn();
    expect(await result).toBe('closed');
  });

  it('takes a token from nothing but its own window at Puter, for this attempt', async () => {
    let settled = false;
    const result = signIn({ app: APP }).then((r) => (settled = true, r));
    hear(answer(), {});
    hear(answer(), opened[0], 'https://evil.test');
    hear(answer(), opened[0], 'https://puter.com.evil.test');
    hear(answer({ msg_id: 'another' }));
    hear(null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(settled).toBe(false);
    expect(token()).toBeNull();
    hear(answer());
    expect(await result).toBe('signed-in');
  });

  it('is closed when Puter says no', async () => {
    const result = signIn({ app: APP });
    hear(answer({ success: false, token: null }));
    expect(await result).toBe('closed');
    expect(signedIn()).toBe(false);
  });

  it('is closed when the player shuts the window, but not before a late answer is read', async () => {
    let result = signIn({ app: APP });
    opened[0]!.closed = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(await result).toBe('closed');
    result = signIn({ app: APP });
    opened[1]!.closed = true;
    await vi.advanceTimersByTimeAsync(600);
    hear(answer());
    expect(await result).toBe('signed-in');
  });

  it('times out, and closes its window', async () => {
    const result = signIn({ app: APP, timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe('timed-out');
    expect(opened[0]!.closed).toBe(true);
    expect(listeners.size).toBe(0);
  });

  it('can be cancelled, by the call or the signal', async () => {
    const first = signIn({ app: APP });
    cancelSignIn();
    expect(await first).toBe('closed');
    const stop = new AbortController();
    const second = signIn({ app: APP, signal: stop.signal });
    stop.abort();
    expect(await second).toBe('closed');
    expect(await signIn({ app: APP, signal: stop.signal })).toBe('closed');
    expect(opened).toHaveLength(2);
  });

  it('keeps one window for two taps', async () => {
    const first = signIn({ app: APP });
    const second = signIn({ app: APP });
    expect(second).toBe(first);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.focus).toHaveBeenCalled();
    cancelSignIn();
    await first;
  });

  it('says when the window was blocked', async () => {
    block = true;
    expect(await signIn({ app: APP })).toBe('blocked');
  });

  it.each([
    ['there is no app id', () => {}, ''],
    ['the device is offline', () => vi.stubGlobal('navigator', { onLine: false }), APP],
    ['the page is a file', () => vi.stubGlobal('location', { protocol: 'file:', origin: 'null' }), APP],
  ])('opens nothing when %s', async (_, arrange, app) => {
    arrange();
    expect(await signIn({ app })).toBe('unavailable');
    expect(opened).toHaveLength(0);
  });
});
