// Named actions and what is bound to them. Pure: the storage is handed in, nothing here touches the DOM.

export const ACTIONS = [
  'up', 'down', 'left', 'right', 'dash', 'play', 'discard', 'best', 'clear',
  'cardPrev', 'cardNext', 'cardToggle', 'sortRank', 'sortSuit', 'pause',
] as const;
export type Action = (typeof ACTIONS)[number];
export type DeviceKind = 'keys' | 'pad';

export const ACTION_NAMES: Record<Action, string> = {
  up: 'Move up', down: 'Move down', left: 'Move left', right: 'Move right', dash: 'Dash', play: 'Play hand',
  discard: 'Discard', best: 'Pick best hand', clear: 'Clear picks', cardPrev: 'Card cursor left',
  cardNext: 'Card cursor right', cardToggle: 'Pick card at cursor', sortRank: 'Sort by rank',
  sortSuit: 'Sort by suit', pause: 'Pause',
};
/** A pad moves with a stick, so these have no button to bind. */
export const STICK_ACTIONS: readonly Action[] = ['up', 'down', 'left', 'right'];

export interface Controls {
  keys: Record<Action, string[]>;
  pad: Record<Action, number[]>;
  /** Radial stick deadzone, 0..0.5. */
  deadzone: number;
  /** Move with the right stick instead, for one-handed play. */
  swapSticks: boolean;
}

const PAD_START = 9;
/** Never bindable: Escape and Start always reach the pause menu, Tab moves focus, digits pick cards. */
const RESERVED_KEY = /^(Escape|Tab|Digit[0-9]|Numpad[1-9]|F\d+|Meta.*|Control.*|Alt.*|ContextMenu)$/;
const KEY_CODE = /^[A-Z][A-Za-z0-9]{1,19}$/;

type Keys = Controls['keys'];
type Pad = Controls['pad'];

const BOTH_KEYS: Keys = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  dash: ['Space', 'ShiftLeft'], play: ['KeyF', 'Enter'], discard: ['KeyQ'], best: ['KeyE'], clear: ['KeyC'],
  cardPrev: ['KeyZ'], cardNext: ['KeyX'], cardToggle: ['KeyV'], sortRank: ['KeyR'], sortSuit: ['KeyT'], pause: ['KeyP'],
};
const BOTH_PAD: Pad = {
  up: [], down: [], left: [], right: [],
  play: [7], dash: [6, 1], cardToggle: [0, 12], cardPrev: [4, 14], cardNext: [5, 15], best: [2], discard: [3],
  clear: [13], sortRank: [8], sortSuit: [11], pause: [PAD_START],
};

export type Preset = 'both' | 'leftHand' | 'rightHand';
export const PRESET_NAMES: Record<Preset, string> = { both: 'Both hands', leftHand: 'Left hand only', rightHand: 'Right hand only' };

/** One-handed layouts. Aim is left to the nearest enemy, which the game already does when nothing aims. */
const PRESETS: Record<Preset, { keys: Keys; pad: Pad; swapSticks: boolean }> = {
  both: { keys: BOTH_KEYS, pad: BOTH_PAD, swapSticks: false },
  leftHand: {
    keys: BOTH_KEYS,
    pad: { ...BOTH_PAD, play: [6], dash: [4], cardPrev: [14], cardNext: [15], cardToggle: [12], discard: [13], best: [10], pause: [8, PAD_START], clear: [], sortRank: [], sortSuit: [] },
    swapSticks: false,
  },
  rightHand: {
    // The right hand rests on I J K L, with the thumb on Space.
    keys: {
      ...BOTH_KEYS, up: ['KeyI'], down: ['KeyK'], left: ['KeyJ'], right: ['KeyL'],
      dash: ['Space'], play: ['Enter'], discard: ['Period'], best: ['KeyO'], clear: ['KeyM'],
      cardPrev: ['KeyU'], cardNext: ['KeyP'], cardToggle: ['Semicolon'], sortRank: ['KeyN'], sortSuit: ['Comma'], pause: ['Backspace'],
    },
    pad: { ...BOTH_PAD, play: [7], dash: [1], cardPrev: [], cardNext: [5], cardToggle: [0], best: [2], discard: [3], clear: [], sortRank: [11], sortSuit: [] },
    swapSticks: true,
  },
};

const copy = <V>(m: Record<Action, V[]>): Record<Action, V[]> =>
  Object.fromEntries(ACTIONS.map((a) => [a, [...m[a]]])) as Record<Action, V[]>;

export function preset(name: Preset, deadzone = 0.2): Controls {
  const p = PRESETS[name];
  return { keys: copy(p.keys), pad: copy(p.pad), deadzone, swapSticks: p.swapSticks };
}
export const defaultControls = (): Controls => preset('both');

export const bindable = (device: DeviceKind, input: string | number): boolean =>
  typeof input === 'string'
    ? device === 'keys' && KEY_CODE.test(input) && !RESERVED_KEY.test(input)
    : device === 'pad' && Number.isInteger(input) && input >= 0 && input < 32 && input !== PAD_START;

/** The other action already using this input, if any. */
export function conflict(c: Controls, device: DeviceKind, input: string | number, action: Action): Action | null {
  const map = c[device] as Record<Action, (string | number)[]>;
  return ACTIONS.find((a) => a !== action && map[a].includes(input)) ?? null;
}

/**
 * Binds `input` to `action` alone. An input already in use is taken from the other action, which gets
 * what this one had, so nothing is left without a binding it had before.
 */
export function rebind(c: Controls, device: DeviceKind, action: Action, input: string | number): Controls {
  if (!bindable(device, input)) return c;
  const map = copy(c[device] as Record<Action, (string | number)[]>);
  const other = conflict(c, device, input, action);
  if (other) {
    const rest = map[other].filter((i) => i !== input);
    map[other] = rest.length ? rest : map[action].filter((i) => i !== input);
  }
  map[action] = device === 'pad' && action === 'pause' ? [input, PAD_START] : [input];
  return { ...c, [device]: map };
}

/** Actions that can no longer be done at all on a device. Sticks move on a pad, so those do not count. */
export function unbound(c: Controls, device: DeviceKind): Action[] {
  return ACTIONS.filter((a) => c[device][a].length === 0 && !(device === 'pad' && STICK_ACTIONS.includes(a)));
}

const KEY = 'deadhand.controls';

/** Anything missing or unusable falls back to the default for that action alone. */
export function loadControls(storage: Pick<Storage, 'getItem'>): Controls {
  const out = defaultControls();
  let raw: unknown;
  try {
    raw = JSON.parse(storage.getItem(KEY) ?? 'null');
  } catch {
    return out;
  }
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { keys?: Record<string, unknown>; pad?: Record<string, unknown>; deadzone?: unknown; swapSticks?: unknown };
  for (const device of ['keys', 'pad'] as const) {
    const map = out[device] as Record<Action, (string | number)[]>;
    for (const a of ACTIONS) {
      const v = r[device]?.[a];
      // An empty list is a real choice: the one-handed layouts leave some actions off.
      if (Array.isArray(v) && v.length <= 4) map[a] = v.filter((i): i is string | number => bindable(device, i as string | number));
    }
  }
  out.pad.pause = [...out.pad.pause, PAD_START];
  if (typeof r.deadzone === 'number' && Number.isFinite(r.deadzone)) out.deadzone = Math.min(0.5, Math.max(0.05, r.deadzone));
  if (typeof r.swapSticks === 'boolean') out.swapSticks = r.swapSticks;
  return out;
}

export function saveControls(storage: Pick<Storage, 'setItem'>, c: Controls): void {
  try {
    storage.setItem(KEY, JSON.stringify(c));
  } catch {
    // A full or blocked store: the choice still holds until the page closes.
  }
}

const KEY_NAMES: Record<string, string> = {
  Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R Shift', Enter: 'Enter', Escape: 'Esc', Backspace: 'Back',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Slash: '/', Period: '.', Comma: ',',
  Semicolon: ';', Quote: '\'', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\',
};

/** `layout` is the browser's map from physical key to the letter printed on it, when it has one. */
export function keyName(code: string, layout?: ReadonlyMap<string, string>): string {
  const named = KEY_NAMES[code];
  if (named) return named;
  const printed = layout?.get(code);
  if (printed) return printed.toUpperCase();
  return code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}

export type PadStyle = 'xbox' | 'ps';
const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'D↑', 'D↓', 'D←', 'D→', 'Home'];
const PS = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'D↑', 'D↓', 'D←', 'D→', 'PS'];
export const padName = (button: number, style: PadStyle = 'xbox'): string =>
  (style === 'ps' ? PS : XBOX)[button] ?? `Button ${button}`;
