// The cloud document: what is in it, how it is packed, and how to tell which writes it includes.
import { readBundle, type Bundle } from '../run/bundle';
import { pipe } from '../run/transfer';
import { KEY, versionIn } from '../run/save';

/** The shape of the envelope. A higher one than this is from a newer build. */
export const FORMAT = 1;
/** Characters. A career of 500 runs packs to about 10,000; Puter takes 399,000 bytes. */
export const MAX_WRITE = 200_000;
const MAX_READ = 400_000;
/** Bytes a document may unpack to: far more than any career, far less than would stop a phone. */
export const MAX_UNPACKED = 4_000_000;
/** How deep the stored strings may nest. The game's own go no deeper than seven. */
const MAX_DEPTH = 32;

/**
 * The writes a copy includes: of each device how many, and the id of the last of them. A copied browser profile is two
 * devices under one name; the ids are never made twice, so the two can be told apart (see `CloudSync`).
 */
export type Vector = Record<string, number>;
export type Ids = Record<string, string>;
export interface Writes { seen: Vector; ids: Ids }
/** More names than one career's devices make. The busiest are kept. */
const NAMES_KEPT = 200;

// A device name is text from storage or from outside: it may be that of something every object has.
const own = <T>(of: Record<string, T>, key: string): T | undefined => (Object.hasOwn(of, key) ? of[key] : undefined);

/** `a` includes everything that `b` does. */
export const covers = (a: Writes, b: Writes): boolean =>
  Object.entries(b.seen).every(([d, n]) => {
    const has = own(a.seen, d) ?? 0;
    return has > n || (has === n && own(a.ids, d) === own(b.ids, d));
  });
export function joinSeen(...all: readonly (Writes | undefined)[]): Writes {
  const out = new Map<string, [number, string | undefined]>();
  for (const w of all) {
    for (const [d, n] of Object.entries(w?.seen ?? {})) if (n > (out.get(d)?.[0] ?? -1)) out.set(d, [n, own(w!.ids, d)]);
  }
  const kept = [...out].sort(([, [m]], [, [n]]) => n - m).slice(0, NAMES_KEPT);
  return {
    seen: Object.fromEntries(kept.map(([d, [n]]) => [d, n])),
    ids: Object.fromEntries(kept.flatMap(([d, [, id]]) => (id === undefined ? [] : [[d, id]]))),
  };
}

export interface CloudDoc {
  format: number;
  /** The save version of the progress inside. */
  schema: number;
  /** Made when a save is first uploaded. Two saves with the same one share a past. */
  career: string;
  /** Goes up when progress is deliberately replaced. A higher one wins over any merge. */
  epoch: number;
  seen: Vector;
  ids: Ids;
  /** The device that wrote it, and when by its own clock. */
  by: string;
  at: number;
  bundle: Bundle;
}

export type Decoded =
  /** The account has none. */
  | { state: 'empty' }
  | { state: 'ok'; doc: CloudDoc }
  /** Written by a newer build: not to be read further, or replaced. */
  | { state: 'newer' }
  /** Something is there and cannot be read. */
  | { state: 'damaged' };

const chunks = 0x8000;

export async function encodeDoc(doc: CloudDoc): Promise<string> {
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify(doc)), new CompressionStream('gzip'));
  let raw = '';
  for (let i = 0; i < bytes.length; i += chunks) raw += String.fromCharCode(...bytes.subarray(i, i + chunks));
  return btoa(raw);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A count that stays one however many are added to it. */
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= 1e12;
const tooDeep = (v: unknown, left: number): boolean =>
  typeof v === 'object' && v !== null && (left === 0 || Object.values(v).some((x) => tooDeep(x, left - 1)));
const nested = (raw: unknown): boolean => {
  try { return tooDeep(JSON.parse(raw as string), MAX_DEPTH); } catch { return false; }
};

/** Never throws, and never calls something it could not read empty. `schema` is the newest save version understood. */
export async function decodeDoc(raw: string | null, schema: number): Promise<Decoded> {
  if (raw === null) return { state: 'empty' };
  if (typeof raw !== 'string' || raw.length > MAX_READ) return { state: 'damaged' };
  let v: unknown;
  try {
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    // gzip carries a checksum, so a document cut short does not come through half read.
    v = JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('gzip'), MAX_UNPACKED)));
  } catch {
    return { state: 'damaged' };
  }
  if (!isObject(v)) return { state: 'damaged' };
  // Asked first: a newer shape must not be called damaged.
  if (Number(v.format) > FORMAT || Number(v.schema) > schema) return { state: 'newer' };
  const { format, career, epoch, seen, ids, by, at, bundle } = v;
  if (format !== FORMAT || !count(v.schema) || typeof career !== 'string' || !career || career.length > 100 || !count(epoch)
    || typeof by !== 'string' || !Number.isFinite(at) || !isObject(seen) || Object.keys(seen).length > NAMES_KEPT
    || !Object.values(seen).every(count) || !isObject(ids) || Object.values(ids).some((x) => typeof x !== 'string')
    || !isObject(bundle) || Object.values(bundle).some(nested)) {
    return { state: 'damaged' };
  }
  const inside = readBundle(bundle);
  if (inside.state === 'newer' || versionIn(bundle[KEY.meta] as string | undefined) > schema) return { state: 'newer' };
  // A document always carries a career, if a blank one.
  if (inside.state !== 'ok' || bundle[KEY.meta] === undefined) return { state: 'damaged' };
  return { state: 'ok', doc: v as unknown as CloudDoc };
}

/** A short mark of a text, to tell whether it has changed. Not a secret and not a proof. */
export function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(36)}.${(a >>> 0).toString(36)}`;
}
