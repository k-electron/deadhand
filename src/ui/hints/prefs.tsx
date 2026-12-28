// The player's say about hints, and who is still being shown them. Kept beside the other comfort choices, under its own key.
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { useUi } from '../context';
import { hintMode, type HintMode } from '../disclose';
import type { Memory } from './rules';

interface Prefs {
  on: boolean;
  /** Which time through: asking to see them again starts a new one, with nothing remembered as told. */
  round: number;
  /** See `hintMode`. */
  from: number | null;
}

const KEY = 'deadhand.hints';
const DEFAULTS: Prefs = { on: true, round: 0, from: null };
let store: Storage | null = null;
export const prefs = signal<Prefs>(DEFAULTS);

export function initHints(storage: Storage): void {
  store = storage;
  let saved: Partial<Record<keyof Prefs, unknown>> = {};
  try {
    saved = (JSON.parse(storage.getItem(KEY) ?? '{}') as typeof saved | null) ?? {};
  } catch {
    // A broken record is the same as none.
  }
  prefs.value = {
    on: saved.on !== false,
    round: typeof saved.round === 'number' ? saved.round : 0,
    from: typeof saved.from === 'number' ? saved.from : null,
  };
}

function setHints(patch: Partial<Prefs>): void {
  prefs.value = { ...prefs.peek(), ...patch };
  try {
    store?.setItem(KEY, JSON.stringify(prefs.peek()));
  } catch {
    // Private windows refuse writes; the choice still holds until the tab closes.
  }
}

/** Who this is, deciding it the first time it is asked: no finished run makes a newcomer. */
export function useHintMode(): HintMode {
  const { game } = useUi();
  const { on, from } = prefs.value;
  const runs = game.meta.value.runs;
  const who = from ?? (runs === 0 ? 0 : -1);
  // The practice table names everything for anyone, and decides nothing about who is coached.
  const practising = !!game.practice.value;
  useEffect(() => { if (!practising && prefs.peek().from === null) setHints({ from: who }); }, []);
  return practising ? 'teach' : hintMode(on, who, runs);
}

/** Hints already given, in the same list as every other explanation, apart for each time through. */
export function useMemory(): () => Memory {
  const { game } = useUi();
  return () => {
    const id = (key: string): string => `c${prefs.peek().round}:${key}`;
    return { has: (key) => game.learned.peek().has(id(key)), add: (key) => game.learn(id(key)) };
  };
}

export function HintRows() {
  const { game } = useUi();
  const press = (change: () => void) => (): void => { game.uiSound('click'); change(); };
  const { on } = prefs.value;
  return (
    <>
      <div class="opts" role="group" aria-label="Hints">
        <span>Hints</span>
        <button type="button" aria-pressed={on} onClick={press(() => setHints({ on: true }))}>On</button>
        <button type="button" aria-pressed={!on} onClick={press(() => setHints({ on: false }))}>Off</button>
      </div>
      <div class="opts">
        <button type="button" onClick={press(() => setHints({ on: true, round: prefs.peek().round + 1, from: game.meta.peek().runs }))}>Show the hints again</button>
      </div>
    </>
  );
}
