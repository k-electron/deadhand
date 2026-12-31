// Puter's launch, and the links that only look like one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launched, takeLaunch } from '../src/cloud/launch';
import { forgetAll, forgetToken, keepSignIn, token } from '../src/cloud/session';

const APP = 'app-00000000-0000-4000-8000-000000000000';
const GAME = 'https://game.test/';
/** What launchApp.js and appLaunchUrl.js put on the address. */
const WORDS = `puter.app_instance_id=i-1&puter.app.id=${APP}&puter.app.name=deadhand&puter.auth.token=tok.en.x&puter.origin=https%3A%2F%2Fputer.com&utm_source=puter.com`;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
  };
}

interface Page { href: string; parent?: string | null; referrer?: string; ancestors?: boolean; opener?: object }

function page({ href, parent = null, referrer, ancestors = true, opener }: Page) {
  const listeners = new Set<(e: MessageEvent) => void>();
  const w = {
    location: { href, ancestorOrigins: ancestors ? (parent === null ? [] : [parent]) : undefined },
    document: { referrer: referrer ?? (parent === null ? '' : `${parent}/`) },
    parent: {} as unknown,
    opener: opener ?? null,
    history: { state: null, replaceState: vi.fn((_s: unknown, _t: string, to: string) => { w.location.href = new URL(to, w.location.href).href; }) },
    addEventListener: (_: string, f: (e: MessageEvent) => void) => listeners.add(f),
    removeEventListener: (_: string, f: (e: MessageEvent) => void) => listeners.delete(f),
  };
  if (parent === null) w.parent = w;
  const hear = (e: Partial<MessageEvent>) => { for (const f of [...listeners]) f(e as MessageEvent); };
  return { w: w as unknown as Window, at: () => w.location.href, replaced: w.history.replaceState, hear, listeners };
}

const framed = (href = `${GAME}?debug=1&${WORDS}`, more: Partial<Page> = {}) => page({ href, parent: 'https://puter.com', ...more });

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
});
afterEach(() => { forgetAll(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a launch in Puter\'s window', () => {
  it.each(['https://puter.com', 'https://desktop.puter.com'])('takes the token from %s and cleans the address', async (parent) => {
    const p = framed(undefined, { parent });
    const done = takeLaunch(APP, p.w);
    // Already, not some time later.
    expect(p.at()).toBe(`${GAME}?debug=1&puter.app.id=${APP}&puter.app.name=deadhand&puter.origin=https%3A%2F%2Fputer.com&utm_source=puter.com`);
    expect(await done).toEqual({ state: 'taken' });
    expect(await launched()).toEqual({ state: 'taken' });
    expect(token()).toBe('tok.en.x');
  });

  it('manages where the parent cannot be read, by the referrer', async () => {
    expect(await takeLaunch(APP, framed(undefined, { ancestors: false }).w)).toEqual({ state: 'taken' });
  });

  it('keeps the token through a reload of the window, whichever referrer the browser then gives', async () => {
    const p = framed();
    await takeLaunch(APP, p.w);
    expect(await takeLaunch(APP, framed(p.at()).w)).toEqual({ state: 'taken' });
    // Chromium: the frame that reloads itself is its own referrer.
    expect(await takeLaunch(APP, framed(p.at(), { referrer: p.at() }).w)).toEqual({ state: 'taken' });
    expect(token()).toBe('tok.en.x');
    expect(await takeLaunch(APP, framed(p.at(), { parent: 'https://evil.test' }).w)).toEqual({ state: 'none' });
    expect(await takeLaunch(APP, framed(p.at(), { referrer: 'https://evil.test/' }).w)).toEqual({ state: 'none' });
  });

  it('comes before a sign-in kept from earlier, until the player signs in again', async () => {
    keepSignIn('mine');
    await takeLaunch(APP, framed().w);
    expect(token()).toBe('tok.en.x');
    keepSignIn('other');
    expect(token()).toBe('other');
    expect(sessionStorage.length).toBe(0);
  });

  it('drops a token Puter has refused, and no other', async () => {
    keepSignIn('mine');
    await takeLaunch(APP, framed().w);
    forgetToken('tok.en.x');
    expect(token()).toBe('mine');
    forgetToken('older');
    expect(token()).toBe('mine');
  });
});

describe('a link that carries a token', () => {
  const link = `${GAME}?${WORDS}&debug=1`;
  it.each<[string, Page, 'elsewhere' | 'other-app']>([
    ['opened on its own', { href: link }, 'elsewhere'],
    ['opened from a page at Puter', { href: link, referrer: 'https://puter.com/' }, 'elsewhere'],
    ['framed by another site', { href: link, parent: 'https://evil.test' }, 'elsewhere'],
    ['framed by a Puter app', { href: link, parent: 'https://evil.puter.site' }, 'elsewhere'],
    ['framed by a look-alike', { href: link, parent: 'https://puter.com.evil.test' }, 'elsewhere'],
    ['framed with no referrer', { href: link, parent: 'https://evil.test', referrer: '', ancestors: false }, 'elsewhere'],
    ['sent into Puter\'s frame by another app', { href: link, parent: 'https://puter.com', referrer: 'https://evil.puter.site/' }, 'elsewhere'],
    ['with our own address as referrer', { href: link, parent: 'https://puter.com', referrer: GAME }, 'elsewhere'],
    ['with no launch id', { href: `${GAME}?puter.auth.token=tok.en.x`, parent: 'https://puter.com' }, 'elsewhere'],
    ['for another app', { href: link.replace(APP, 'app-other'), parent: 'https://puter.com' }, 'other-app'],
    ['under the other name', { href: `${GAME}?auth_token=tok.en.x` }, 'elsewhere'],
  ])('%s is refused, said so, and wiped', async (_, at, reason) => {
    keepSignIn('mine');
    const p = page(at);
    expect(await takeLaunch(APP, p.w)).toEqual({ state: 'refused', reason });
    expect(p.at()).not.toContain('tok.en.x');
    // Whatever the player had signed in to stays what is used.
    expect(token()).toBe('mine');
    expect(sessionStorage.length).toBe(0);
  });
});

describe('a launch in a tab', () => {
  const href = `${GAME}?puter.app_instance_id=i-1&puter.app.id=${APP}&utm_source=puter.com`;
  const tab = (more: Partial<Page> = {}) => {
    const opener = { postMessage: vi.fn() };
    return { opener, ...page({ href, referrer: 'https://puter.com/', opener, ...more }) };
  };

  it('asks the Puter tab, and takes the answer from nobody else', async () => {
    const p = tab();
    const done = takeLaunch(APP, p.w);
    expect(p.at()).toBe(`${GAME}?puter.app.id=${APP}&utm_source=puter.com`);
    expect(p.opener.postMessage).toHaveBeenCalledWith({ msg: 'puter.requestLaunch', env: 'app-tab', appInstanceID: 'i-1' }, 'https://puter.com');
    const data = { msg: 'puter.launch', appInstanceID: 'i-1', token: 'tab.tok.en' };
    p.hear({ data, source: p.opener as never, origin: 'https://evil.test' });
    p.hear({ data, source: {} as never, origin: 'https://puter.com' });
    p.hear({ data: { ...data, appInstanceID: 'i-2' }, source: p.opener as never, origin: 'https://puter.com' });
    expect(token()).toBeNull();
    p.hear({ data, source: p.opener as never, origin: 'https://puter.com' });
    expect(await done).toEqual({ state: 'taken' });
    expect(token()).toBe('tab.tok.en');
    expect(p.w.opener).toBeNull();
    expect(p.listeners.size).toBe(0);
    // Reloaded, with the launch id gone from the address.
    expect(await takeLaunch(APP, page({ href: p.at() }).w)).toEqual({ state: 'taken' });
  });

  it('gives up if nobody answers', async () => {
    vi.useFakeTimers();
    const done = takeLaunch(APP, tab().w);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await done).toEqual({ state: 'none' });
  });

  it('asks nothing for another app, or with no opener', async () => {
    const p = tab({ href: href.replace(APP, 'app-other') });
    expect(await takeLaunch(APP, p.w)).toEqual({ state: 'none' });
    expect(p.opener.postMessage).not.toHaveBeenCalled();
    expect(await takeLaunch(APP, page({ href }).w)).toEqual({ state: 'none' });
  });
});

describe('any other visit', () => {
  it.each([`${GAME}`, `${GAME}?debug=1&x=%20`])('leaves %s alone', async (href) => {
    const p = page({ href });
    expect(await takeLaunch(APP, p.w)).toEqual({ state: 'none' });
    expect(p.replaced).not.toHaveBeenCalled();
  });

  it('does nothing at all in a build with no app id', async () => {
    const p = framed();
    await takeLaunch('', p.w);
    expect(p.replaced).not.toHaveBeenCalled();
    expect(token()).toBeNull();
  });
});
