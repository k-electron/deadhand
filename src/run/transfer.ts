// Progress as one line of text, to carry between a browser, an installed app and another device.
import { readBundle, shelf, type Bundle } from './bundle';
import { loadMeta, loadRun, newerStored, type StorageLike } from './save';
import { upgrade } from './upgrade';

const PREFIX = 'DEADHAND1.';
export const BEFORE = 'deadhand.before-move';
/** Everything the player made. Which tab owns the run and the spare copies stay behind. */
const KEYS = [
  'deadhand.meta', 'deadhand.career', 'deadhand.run', 'deadhand.screen', 'deadhand.learned',
  'deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.hints', 'deadhand.codex', 'deadhand.notes', 'deadhand.ended',
];
const DROP = ['deadhand.meta.bak', 'deadhand.run.bak'];
const OWNER = 'deadhand.tab';
const MAX_CHARS = 2_000_000;

export interface Progress { runs: number; wins: number; markers: number; inRun: boolean }

export async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer());
}

/** What "Move your save" carries, as stored here. */
export function gather(storage: StorageLike): Bundle {
  const out: Bundle = {};
  for (const k of KEYS) {
    const v = storage.getItem(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

export function progressIn(storage: StorageLike): Progress {
  const meta = loadMeta(storage);
  return { runs: meta.runs, wins: meta.wins, markers: meta.markers, inRun: loadRun(storage) !== null };
}

export async function exportCode(storage: StorageLike): Promise<string> {
  // gzip, for its checksum: a code that lost a character on the way is refused, not half read.
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify(gather(storage))), new CompressionStream('gzip'));
  let raw = '';
  for (const b of bytes) raw += String.fromCharCode(b);
  return PREFIX + btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Reads a code without changing anything. Throws an Error whose message is for the player. */
export async function readCode(text: string): Promise<{ bundle: Bundle; progress: Progress }> {
  // Mail and chat apps break long lines.
  const code = text.replace(/\s+/g, '');
  if (!code.startsWith(PREFIX)) throw new Error(`That is not a Deadhand code. It should start with ${PREFIX}`);
  if (code.length > MAX_CHARS) throw new Error('That code is too long to be real.');
  let parsed: unknown;
  try {
    const raw = atob(code.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/'));
    parsed = JSON.parse(new TextDecoder().decode(await pipe(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream('gzip'))));
  } catch {
    throw new Error('That code is damaged or cut short. Copy all of it and try again.');
  }
  const found: Bundle = {};
  for (const k of KEYS) {
    const v = (parsed as Record<string, unknown> | null)?.[k];
    if (typeof v === 'string') found[k] = v;
  }
  const reading = readBundle(found);
  if (reading.state === 'newer') throw new Error('That code is from a newer version. Update this copy of the game first.');
  if (reading.state === 'empty') throw new Error('That code holds no progress.');
  // A run that cannot be read costs the run alone, and loadRun leaves it be.
  if (reading.state === 'damaged' && reading.part === 'career') throw new Error('The progress in that code is damaged.');
  const bundle = upgrade(found);
  return { bundle, progress: progressIn(shelf(bundle)) };
}

function put(storage: StorageLike, bundle: Bundle): void {
  for (const k of [...KEYS, ...DROP]) {
    const v = bundle[k];
    if (v === undefined) storage.removeItem(k);
    else storage.setItem(k, v);
  }
}

/** Replaces the progress here and keeps the old one for `undoMove`. Reload the page straight after. */
export function applyBundle(storage: StorageLike, bundle: Bundle): void {
  if (newerStored(storage) || readBundle(bundle).state === 'newer') {
    throw new Error('The progress here is from a newer version. Update the game first.');
  }
  const old = gather(storage);
  const kept = storage.getItem(BEFORE);
  try {
    storage.setItem(BEFORE, JSON.stringify(old));
    put(storage, bundle);
    // Another tab may still have the old run open. It stops writing once the run is no longer its own.
    storage.setItem(OWNER, '"moved"');
  } catch {
    // Clear first: a half-written new save must not crowd out the old one.
    for (const k of [BEFORE, ...KEYS]) storage.removeItem(k);
    put(storage, old);
    if (kept !== null) storage.setItem(BEFORE, kept);
    throw new Error('There is no room to save here, so nothing was changed.');
  }
}

export const canUndo = (storage: StorageLike): boolean => storage.getItem(BEFORE) !== null;

const before = (storage: StorageLike): Bundle => JSON.parse(storage.getItem(BEFORE) ?? '{}') as Bundle;
export const progressBefore = (storage: StorageLike): Progress => progressIn(shelf(before(storage)));

/** Swaps back to what was here before the last move. What it replaces is kept in turn, so this can be undone too. */
export const undoMove = (storage: StorageLike): void => applyBundle(storage, before(storage));
