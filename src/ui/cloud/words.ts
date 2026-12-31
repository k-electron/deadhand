// Every sentence cloud saves say about how things stand. A player who has never heard of syncing has to understand
// each one, and none may promise what the engine does not do.
import type { Status, Stopped, Waiting } from '../../cloud/sync';

export interface Words {
  /** For the sign on the title. */
  short: string;
  /** For the Cloud save sheet. */
  long: string;
  tone: 'good' | 'busy' | 'bad';
}

const bad = (short: string, long: string): Words => ({ short, long, tone: 'bad' });
const busy = (short: string, long: string): Words => ({ short, long, tone: 'busy' });

const WRONG_APP = bad('Stopped until you sign in again', 'Puter says this sign-in is for a different app, so nothing is being copied. Sign out, then sign in again.');

const WAITING: Record<Waiting, Words> = {
  offline: busy('Waiting for a connection', 'Puter cannot be reached just now. Your progress is saved on this device and will be copied when it can.'),
  'signed-out': bad('Signed out', 'You are signed out of Puter, so nothing is being copied. Your save stays on this device.'),
  'allowance-spent': bad('Puter account is full', 'Your Puter account has run out of room or allowance for now, so your save is not being copied. It is safe on this device, and the game tries again later.'),
  refused: bad('Not copied yet', 'Puter would not take the save just now. It is safe on this device, and the game tries again later.'),
  damaged: bad('Not copied yet', 'Puter sent back something the game could not read, so nothing was copied. The game tries again later.'),
  'wrong-app': WRONG_APP,
  play: busy('New progress is waiting', 'Progress from another device is waiting. It comes in on the title screen, once no other tab has a run open.'),
  later: busy('Copying shortly', 'Your newest progress is on this device and will be copied to the cloud shortly.'),
  tab: busy('Busy in another tab', 'Another tab of the game is using cloud save just now. This one tries again shortly.'),
  checking: busy('Checking the cloud copy', 'The cloud copy seems to be missing. The game looks again in a minute before doing anything.'),
};

const STOPPED: Record<Stopped, Words> = {
  newer: bad('Stopped until the game is updated', 'This copy of Deadhand is older than your save. Close every Deadhand tab and open it again to update it. Cloud save then carries on.'),
  'wrong-app': WRONG_APP,
  'damaged-here': bad('Stopped, this save cannot be read', 'The save on this device cannot be read, so nothing is being copied and the cloud copy is left alone.'),
  'no-room': bad('Stopped, no storage room', 'This device has run out of storage room, so nothing is being copied. Free some space, then press Sync now.'),
  'too-big': bad('Stopped, the save is too big', 'Your save has grown too big for cloud save. It stays on this device.'),
  unknown: bad('Stopped by a fault', 'Something went wrong, so cloud save has stopped. Press Sync now to try again.'),
};

const EMAIL = bad('Confirm your email', 'Puter wants your email address confirmed first. Open the email Puter sent you, follow it, then press Sync now.');

const clock = (d: Date): string => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** A time as a player would say it: "today at 14:05", "3 Jan at 14:05". */
export function when(at: number, now = Date.now()): string {
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) return `today at ${clock(d)}`;
  const year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' } as const;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...year })} at ${clock(d)}`;
}

export function ago(at: number, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes >= 0 && minutes < 1) return 'just now';
  if (minutes >= 1 && minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const said = when(at, now);
  return said.startsWith('today') ? said : `on ${said}`;
}

/** `code` is Puter's own word for the last failure. */
export function wordsFor(status: Status, code = '', now = Date.now()): Words {
  switch (status.state) {
    case 'off': return busy('Off', 'Cloud save is off.');
    case 'working': return busy('Saving', 'Saving to the cloud…');
    case 'saved': return { short: 'Saved', long: `Saved to the cloud ${ago(status.at, now)}.`, tone: 'good' };
    case 'ask': return bad('Needs your choice', 'Nothing is copied until you choose which save to keep.');
    case 'waiting': return status.reason === 'refused' && code === 'email_confirmation_required' ? EMAIL : WAITING[status.reason];
    case 'stopped': return STOPPED[status.reason];
  }
}

/** A name from Puter is someone else's text: no control or direction characters, and cut short. */
export function shortName(name: string, most = 24): string {
  const letters = [...name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim()];
  return letters.length > most ? `${letters.slice(0, most - 1).join('')}…` : letters.join('');
}

/** What ends a sentence that ends in `name`: one cut short already ends in its own dots. */
export const stop = (name: string): string => (name.endsWith('…') ? '' : '.');

/** How a sign-in that did not work is told. `pad`: a browser opens no window for a controller. */
export const TRIED = {
  closed: 'The Puter window closed before sign-in finished. Nothing has changed.',
  blocked: 'Your browser stopped the Puter window from opening. Allow pop-ups for this page, then try again.',
  pad: 'Your browser opens that window only for a click, a tap or a key press, not for a controller. Press the button again one of those ways.',
  'timed-out': 'Sign-in took too long, so it was stopped. Nothing has changed.',
  unavailable: 'Sign-in cannot start here. Check that you are online and your browser is up to date.',
};

/** Said once, when a sign-in has ended in a copy. A guest's copy does not last, and it must not say that it does. */
export const SAVED_MOMENT = 'Your progress is in the cloud. Sign in to the same Puter account on any device to pick it up.';
export const GUEST_MOMENT = 'Your progress is copied for this guest visit only. To keep it, finish making a full account at puter.com.';
