// Progress as one line of text, to carry between a browser, an installed app and another device.
import { readBundle, shelf, type Bundle } from './bundle';
import { finishWrites, loadMeta, loadRun, newerStored, writeTogether, type Changes, type StorageLike } from './save';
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
const MAX_BYTES = 4_000_000;

export interface Progress { runs: number; wins: number; markers: number; inRun: boolean }

/** Throws rather than give more than `limit` bytes: a little text can unpack to more than a device can hold. */
export async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  let left = limit;
  const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, out) {
      left -= chunk.byteLength;
      if (left < 0) out.error(new Error('too much'));
      else out.enqueue(chunk);
    },
  });
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through).pipeThrough(counted)).arrayBuffer());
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
    parsed = JSON.parse(new TextDecoder().decode(await pipe(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream('gzip'), MAX_BYTES)));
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

/** The changes that make the progress stored here `bundle`. The spare copies go: they are of what was here. */
export const changesFor = (bundle: Bundle): Changes =>
  Object.fromEntries([...KEYS, ...DROP].map((k) => [k, bundle[k] ?? null]));

/** Counts the moves the player has made, so that each shows even when the copy it keeps is the same as the last. */
export const MOVED = 'deadhand.moved';

/** Replaces the progress here and keeps the old one for `undoMove`. Reload the page straight after. */
export function applyBundle(storage: StorageLike, bundle: Bundle): void {
  if (newerStored(storage) || readBundle(bundle).state === 'newer') {
    throw new Error('The progress here is from a newer version. Update the game first.');
  }
  try {
    // Something cut off earlier first, so that the copy kept is of a whole save.
    if (!finishWrites(storage)) throw new Error('unfinished');
    writeTogether(storage, {
      // Another tab may still have the old run open. It stops writing once the run is no longer its own.
      [OWNER]: '"moved"',
      [BEFORE]: JSON.stringify(gather(storage)),
      [MOVED]: String((Number(storage.getItem(MOVED)) || 0) + 1),
      ...changesFor(bundle),
    });
  } catch {
    throw new Error('There is no room to save here, so nothing was changed.');
  }
}

export const canUndo = (storage: StorageLike): boolean => storage.getItem(BEFORE) !== null;

const before = (storage: StorageLike): Bundle => JSON.parse(storage.getItem(BEFORE) ?? '{}') as Bundle;
export const progressBefore = (storage: StorageLike): Progress => progressIn(shelf(before(storage)));

/** Swaps back to what was here before the last move. What it replaces is kept in turn, so this can be undone too. */
export const undoMove = (storage: StorageLike): void => applyBundle(storage, before(storage));
