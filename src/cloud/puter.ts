// The cloud copy, kept in the player's own Puter key-value store, by plain requests. Puter's library is not used: it
// opens windows by itself when a session has run out, the network is down or the allowance is spent.
//
// Where each thing here comes from, in Puter's source (github.com/HeyPuter/puter, src/):
//   request and reply   backend/controllers/drivers/DriverController.ts, puter-js/src/lib/networkUtils.js
//   get, set, del       backend/drivers/kv/KVStoreDriver.ts, backend/stores/systemKv/SystemKVStore.ts
//   errors              backend/core/http/middleware/errorHandler.ts and gates.ts
//   who the token is    extensions/whoami.ts
//
// Which app a token belongs to. Puter keeps data per app, and which app's data a call reaches is decided by the token,
// never by anything this page says. `GET /whoami` answers an app's token with `app_name`, which despite its name is
// that app's uid; a token of the whole account has no `app_name`. It is the server's own reading of the token, so it is
// as sure as the storage itself. That is from the source: no real token has been sent from here.

import { APP_ID, forgetToken, token as sessionToken } from './session';
import { StoreError, type Account, type Store, type StoreErrorKind } from './store';

export const API = 'https://api.puter.com';
export const TIMEOUT_MS = 15_000;
export const KEY = 'save';
export const BEFORE = 'save.before';
/** Profile 2's two. The same document, and nothing of one is ever written under the other's. */
export const KEY2 = 'save.2';
export const BEFORE2 = 'save.2.before';

export interface PuterOptions {
  /** Whose document is read and written. */
  profile?: 1 | 2;
  app?: string;
  /** Asked at every call. */
  token?: () => string | null;
  fetch?: typeof fetch;
  /** For one request, its reply read whole. */
  timeoutMs?: number;
  /** Aborting it ends whatever is under way, as `offline`. */
  signal?: AbortSignal;
}

type Body = Record<string, unknown>;

const isObject = (v: unknown): v is Body => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The server's code for an error: at the top, or inside `error` in the older driver reply. */
function codeOf(body: unknown): string {
  if (!isObject(body)) return '';
  const code = body.code ?? (isObject(body.error) ? body.error.code : undefined);
  return typeof code === 'string' ? code : '';
}

const DEAD_TOKEN = ['token_auth_failed', 'reauth_required'];

/** `status` is 0 for a reply that arrived as a success and says inside that it failed. */
function kindOf(status: number, code: string): StoreErrorKind {
  if (code === 'insufficient_funds' || code === 'storage_limit_reached') return 'allowance-spent';
  if (status === 401 || code === 'token_missing' || DEAD_TOKEN.includes(code)) return 'signed-out';
  if (status === 402) return 'allowance-spent';
  if (status === 408 || status >= 500) return 'offline';
  return 'refused';
}

/**
 * Makes no request until it is called. A call reaches only the account that `who` last found; if the token has changed
 * since, it fails as `signed-out` rather than carry one account's save to another.
 */
export function puterStore(o: PuterOptions = {}): Store {
  const app = o.app ?? APP_ID;
  const tokenNow = o.token ?? sessionToken;
  const limit = o.timeoutMs ?? TIMEOUT_MS;
  /** The token `who` last found to be ours. */
  let checked: string | null = null;
  const [main, spare] = o.profile === 2 ? [KEY2, BEFORE2] : [KEY, BEFORE];

  /** One request and its whole reply, or `offline`: no network, too slow, cut off or aborted. */
  async function send(path: string, init: RequestInit): Promise<{ status: number; text: string }> {
    const stop = new AbortController();
    let fail!: (why: StoreError) => void;
    const failed = new Promise<never>((_, reject) => { fail = reject; });
    const end = (why: string) => (): void => { stop.abort(); fail(new StoreError('offline', why)); };
    const timer = setTimeout(end('timed out'), limit);
    const aborted = end('aborted');
    o.signal?.addEventListener('abort', aborted, { once: true });
    const exchange = async (): Promise<{ status: number; text: string }> => {
      if (o.signal?.aborted) throw new StoreError('offline', 'aborted');
      // No cookies: the token alone says who this is, and it goes in no address.
      const res = await (o.fetch ?? fetch)(API + path, { ...init, signal: stop.signal, credentials: 'omit', cache: 'no-store' });
      return { status: res.status, text: await res.text() };
    };
    try {
      // Raced, so that not even a fetch that ignores its signal can hold the game's sync for ever.
      return await Promise.race([exchange(), failed]);
    } catch (err) {
      throw err instanceof StoreError ? err : new StoreError('offline', 'no reply');
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', aborted);
    }
  }

  async function ask(path: string, init: RequestInit, token: string): Promise<Body> {
    const { status, text } = await send(path, init);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    const ok = status >= 200 && status < 300;
    if (ok && isObject(body) && body.success !== false) return body;
    // A page of HTML, half a reply, nothing at all.
    if (ok && !isObject(body)) throw new StoreError('damaged', 'unreadable reply');
    const code = codeOf(body);
    const kind = kindOf(ok ? 0 : status, code);
    if (DEAD_TOKEN.includes(code)) forgetToken(token);
    // Only the code or the status: a reply's own words may hold anything.
    throw new StoreError(kind, code || `HTTP ${status}`);
  }

  function usable(): string {
    if (!app) throw new StoreError('wrong-app', 'this build has no app id');
    const token = tokenNow();
    if (!token) throw new StoreError('signed-out', 'no token');
    return token;
  }

  async function who(): Promise<Account> {
    checked = null;
    const token = usable();
    const me = await ask('/whoami', { method: 'GET', headers: { Authorization: `Bearer ${token}` } }, token);
    const { uuid, username, app_name: of, is_temp: temp } = me;
    if (typeof uuid !== 'string' || !uuid || typeof username !== 'string') {
      throw new StoreError('damaged', 'unreadable account');
    }
    if (of !== app) throw new StoreError('wrong-app');
    checked = token;
    // `is_temp`: no password, no outside sign-in and no email. Its data goes with its session.
    return { id: uuid, name: username, guest: temp === true };
  }

  async function call(method: 'get' | 'set' | 'del', args: Body): Promise<unknown> {
    const token = usable();
    if (checked === null) await who();
    if (checked !== token || tokenNow() !== token) throw new StoreError('signed-out', 'the sign-in changed');
    const body = await ask('/drivers/call', {
      method: 'POST',
      // Puter's own label for JSON that needs no preflight (backend/core/http/middleware/jsonBody.ts).
      headers: { 'Content-Type': 'text/plain;actually=json' },
      body: JSON.stringify({ auth_token: token, interface: 'puter-kvstore', method, args }),
    }, token);
    // Nothing kept under a key is said outright, as `result: null`. A reply without a result says nothing.
    if (body.success !== true || !('result' in body)) throw new StoreError('damaged', 'unreadable reply');
    return body.result;
  }

  async function put(key: string, value: string): Promise<void> {
    if (await call('set', { key, value }) !== true) throw new StoreError('refused', 'not written');
  }

  return {
    who,
    async read() {
      const value = await call('get', { key: main });
      if (value === null) return null;
      // Something is there that the game never writes: handed on as text, to be found damaged rather than absent.
      return typeof value === 'string' ? value : JSON.stringify(value);
    },
    write: (doc) => put(main, doc),
    writeBefore: (doc) => put(spare, doc),
    async remove() {
      // Both profiles, whichever this store is for. The copies first: stopped halfway, the first save is still there.
      for (const key of [BEFORE, BEFORE2, KEY2, KEY]) await call('del', { key });
    },
  };
}
