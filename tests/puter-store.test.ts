// The Puter store against every shape of reply in Puter's source (paths under its src/). Nothing is sent anywhere.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { puterStore, type PuterOptions } from '../src/cloud/puter';
import { StoreError, type StoreErrorKind } from '../src/cloud/store';

const APP = 'app-00000000-0000-4000-8000-000000000000';

/** extensions/whoami.ts, as an app's token sees it: the account's email and the like are taken out. */
const ME = { username: 'ann', uuid: 'u-1', is_temp: false, app_name: APP, email_confirmed: false };
/** backend/controllers/drivers/DriverController.ts */
const ok = (result: unknown) => ({ success: true, result, service: { name: 'puter-kvstore' } });

type Reply = { status?: number; body: unknown } | 'network' | 'silent' | 'cut';
interface Sent { url: string; init: RequestInit; args: { method: string; args: Record<string, unknown>; auth_token: string; interface: string } | null }

/** A fetch that answers each request with what `how` says, and remembers it. */
function fake(how: (sent: Sent) => Reply, who: Reply = { body: ME }) {
  const sent: Sent[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const s: Sent = { url, init, args: typeof init.body === 'string' ? JSON.parse(init.body) : null };
    sent.push(s);
    const reply = url.endsWith('/whoami') ? who : how(s);
    if (reply === 'network') throw new TypeError('Failed to fetch');
    if (reply === 'silent') return new Promise<never>(() => {});
    if (reply === 'cut') return { status: 200, text: () => Promise.reject(new TypeError('network error')) };
    const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, sent };
}

const store = (fetch: typeof globalThis.fetch, more: PuterOptions = {}) =>
  puterStore({ app: APP, token: () => 'tok', fetch, ...more });

async function kindOf(what: Promise<unknown>): Promise<StoreErrorKind | 'resolved'> {
  try {
    await what;
    return 'resolved';
  } catch (err) {
    expect(err).toBeInstanceOf(StoreError);
    return (err as StoreError).kind;
  }
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('requests', () => {
  it('reads with a simple cross-origin request and no cookie', async () => {
    const f = fake(() => ({ body: ok('doc') }));
    expect(await store(f.fetch).read()).toBe('doc');
    const [who, get] = f.sent;
    expect(who!.url).toBe('https://api.puter.com/whoami');
    expect(who!.init.headers).toEqual({ Authorization: 'Bearer tok' });
    expect(get!.url).toBe('https://api.puter.com/drivers/call');
    expect(get!.init.method).toBe('POST');
    expect(get!.init.headers).toEqual({ 'Content-Type': 'text/plain;actually=json' });
    expect(get!.args).toEqual({ auth_token: 'tok', interface: 'puter-kvstore', method: 'get', args: { key: 'save' } });
    for (const s of f.sent) expect(s.init.credentials).toBe('omit');
  });

  it("keeps Profile 2's under two keys of its own", async () => {
    const f = fake(() => ({ body: ok(true) }));
    const s = store(f.fetch, { profile: 2 });
    await s.write('a');
    await s.writeBefore('b');
    await s.read().catch(() => {});
    expect(f.sent.slice(1).map((r) => [r.args!.method, (r.args!.args as { key: string }).key]))
      .toEqual([['set', 'save.2'], ['set', 'save.2.before'], ['get', 'save.2']]);
  });

  it('writes the save, the copy before it, and removes both of both profiles, the copies first', async () => {
    const f = fake(() => ({ body: ok(true) }));
    const s = store(f.fetch);
    await s.write('a');
    await s.writeBefore('b');
    await s.remove();
    expect(f.sent.slice(1).map((r) => [r.args!.method, r.args!.args])).toEqual([
      ['set', { key: 'save', value: 'a' }],
      ['set', { key: 'save.before', value: 'b' }],
      ['del', { key: 'save.before' }],
      ['del', { key: 'save.2.before' }],
      ['del', { key: 'save.2' }],
      ['del', { key: 'save' }],
    ]);
    expect(f.sent.filter((r) => r.url.endsWith('/whoami'))).toHaveLength(1);
  });
});

describe('not there is not the same as not read', () => {
  // SystemKVStore.get: a missing or expired entry is `null`.
  it('is null only for a result of null', async () => {
    expect(await store(fake(() => ({ body: ok(null) })).fetch).read()).toBeNull();
  });
  it.each([
    ['no result at all', { success: true }],
    ['no success', { result: null }],
    ['an empty object', {}],
    ['an array', []],
    ['the word null', 'null'],
    ['a sign-in page', '<!DOCTYPE html><title>Wi-Fi login</title>'],
    ['half a reply', '{"success":true,"result":"H4sIAAAA'],
    ['nothing', ''],
  ])('is damaged for %s with a 200', async (_, body) => {
    expect(await kindOf(store(fake(() => ({ body })).fetch).read())).toBe('damaged');
  });
  it('hands on a value the game never writes as text, so it is found damaged', async () => {
    expect(await store(fake(() => ({ body: ok({ a: 1 }) })).fetch).read()).toBe('{"a":1}');
    expect(await store(fake(() => ({ body: ok('') })).fetch).read()).toBe('');
  });
});

// backend/core/http/middleware/errorHandler.ts: `{ error, message, code }`, the status saying the rest.
const err = (status: number, code?: string, more: object = {}) => ({ status, body: { error: 'x', message: 'x', ...(code ? { code } : {}), ...more } });
const html = (status: number) => ({ status, body: '<html><body><h1>Bad gateway</h1></body></html>' });

const FAILURES: [string, Reply, StoreErrorKind][] = [
  ['no network', 'network', 'offline'],
  ['a reply cut off', 'cut', 'offline'],
  // gates.ts `rejectAuth`; an app token past its time is one that fails to verify.
  ['401 expired or unknown token', err(401, 'token_auth_failed'), 'signed-out'],
  ['401 session ended', err(401, 'reauth_required', { reason: 'session_expired' }), 'signed-out'],
  ['401 session revoked', err(401, 'reauth_required', { reason: 'session_revoked' }), 'signed-out'],
  ['401 no token', err(401, 'token_missing'), 'signed-out'],
  ['401 bare', { status: 401, body: 'Unauthorized' }, 'signed-out'],
  // services/metering/enforcement.ts `insufficientCreditsError`
  ['402', err(402, 'insufficient_funds'), 'allowance-spent'],
  ['402 bare', { status: 402, body: '' }, 'allowance-spent'],
  ['403 app blocked', err(403, 'app_blocked'), 'refused'],
  ['403 suspended', err(403, 'forbidden'), 'refused'],
  ['403 email not confirmed', err(403, 'email_confirmation_required'), 'refused'],
  ['403 no permission', err(403, 'permission_denied'), 'refused'],
  ['404 no such driver', err(404, 'not_found'), 'refused'],
  ['400 value too large', err(400, 'value_too_large'), 'refused'],
  ['413 over the storage limit', err(413, 'storage_limit_reached'), 'allowance-spent'],
  ['413 body too large', html(413), 'refused'],
  // DriverController `checkDriverRateLimit`
  ['429', err(429, 'too_many_requests'), 'refused'],
  ['408', html(408), 'offline'],
  // errorHandler: an unexpected error, and the database shedding load.
  ['500', err(500, 'internal_error'), 'offline'],
  ['502 page', html(502), 'offline'],
  ['503', err(503, 'db_unavailable'), 'offline'],
  ['504 page', html(504), 'offline'],
  ['a status nobody planned for', { status: 418, body: '' }, 'refused'],
  // The older driver reply, still allowed for by puter-js networkUtils.js.
  ['200 success:false', { body: { success: false, error: { code: 'permission_denied', message: 'x' } } }, 'refused'],
  ['200 success:false, no funds', { body: { success: false, error: { code: 'insufficient_funds' } } }, 'allowance-spent'],
  ['200 success:false, dead token', { body: { success: false, error: { code: 'token_auth_failed' } } }, 'signed-out'],
  ['200 success:false, nothing said', { body: { success: false } }, 'refused'],
];

describe('failures', () => {
  it.each(FAILURES)('%s, reading', async (_, reply, kind) => {
    expect(await kindOf(store(fake(() => reply).fetch).read())).toBe(kind);
  });
  it.each(FAILURES)('%s, writing', async (_, reply, kind) => {
    expect(await kindOf(store(fake(() => reply).fetch).write('d'))).toBe(kind);
  });
  it.each(FAILURES)('%s, asking who', async (_, reply, kind) => {
    expect(await kindOf(store(fake(() => reply, reply).fetch).who())).toBe(kind);
  });

  it('does not take a write as done unless told so', async () => {
    expect(await kindOf(store(fake(() => ({ body: ok(false) })).fetch).write('d'))).toBe('refused');
  });

  it('gives up on a reply that never comes, even from a fetch that ignores its signal', async () => {
    const f = fake(() => 'silent');
    expect(await kindOf(store(f.fetch, { timeoutMs: 20 }).read())).toBe('offline');
    expect(f.sent.at(-1)!.init.signal!.aborted).toBe(true);
  });

  it('ends at once when aborted, under way or already', async () => {
    const stop = new AbortController();
    const s = store(fake(() => 'silent').fetch, { signal: stop.signal });
    const reading = kindOf(s.read());
    await new Promise((r) => setTimeout(r, 10));
    stop.abort();
    expect(await reading).toBe('offline');
    expect(await kindOf(s.who())).toBe('offline');
  });

  it('keeps the token and the server\'s words out of the error', async () => {
    const f = fake(() => ({ status: 403, body: { error: 'secret tok', code: 'forbidden' } }));
    await expect(store(f.fetch).read()).rejects.toMatchObject({ message: 'forbidden' });
  });
});

describe('which app, which account', () => {
  it('answers who the account is, and knows a guest', async () => {
    expect(await store(fake(() => 'network').fetch).who()).toEqual({ id: 'u-1', name: 'ann', guest: false });
    // is_temp: whoami.ts takes it from util/userDetails.ts
    const guest = fake(() => 'network', { body: { ...ME, is_temp: true } });
    expect((await store(guest.fetch).who()).guest).toBe(true);
  });

  it.each([
    ['another app', { ...ME, app_name: 'app-ffffffff-0000-4000-8000-000000000000' }],
    // A token of the whole account has no `app_name`.
    ['the whole account', { username: 'ann', uuid: 'u-1' }],
  ])('refuses a token of %s, and sends nothing with it but the question', async (_, me) => {
    const f = fake(() => ({ body: ok(true) }), { body: me });
    const s = store(f.fetch);
    for (const call of [s.who(), s.read(), s.write('d'), s.writeBefore('d'), s.remove()]) expect(await kindOf(call)).toBe('wrong-app');
    expect(f.sent.every((r) => r.url.endsWith('/whoami'))).toBe(true);
  });

  it('calls an account it cannot make out damaged', async () => {
    expect(await kindOf(store(fake(() => 'network', { body: { app_name: APP } }).fetch).who())).toBe('damaged');
  });

  it('sends nothing without an app id or a token', async () => {
    const f = fake(() => ({ body: ok(null) }));
    expect(await kindOf(puterStore({ app: '', token: () => 'tok', fetch: f.fetch }).read())).toBe('wrong-app');
    expect(await kindOf(puterStore({ app: APP, token: () => null, fetch: f.fetch }).read())).toBe('signed-out');
    expect(f.sent).toHaveLength(0);
  });

  it('does not carry on to another account that signed in between who and the write', async () => {
    let token = 'ann';
    const f = fake(() => ({ body: ok(true) }));
    const s = store(f.fetch, { token: () => token });
    await s.who();
    token = 'bob';
    expect(await kindOf(s.write('ann\'s save'))).toBe('signed-out');
    expect(f.sent).toHaveLength(1);
    await s.who();
    expect(await kindOf(s.write('d'))).toBe('resolved');
    expect(f.sent.at(-1)!.args!.auth_token).toBe('bob');
  });
});
