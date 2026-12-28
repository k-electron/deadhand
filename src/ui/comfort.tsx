import { signal } from '@preact/signals';
import { useUi } from './context';
import { canBuzz } from './haptics';
import { HintRows, initHints } from './hints/prefs';

/** Comfort choices the run's settings record has no field for, kept under their own key. */
interface Comfort { text: 0 | 1 | 2; thumb: 'both' | 'right' | 'left'; buzz: boolean }

const KEY = 'deadhand.access';
const DEFAULTS: Comfort = { text: 0, thumb: 'both', buzz: true };
let store: Storage | null = null;
export const comfort = signal<Comfort>(DEFAULTS);

export function initComfort(storage: Storage): void {
  store = storage;
  initHints(storage);
  let saved: Partial<Record<keyof Comfort, unknown>> = {};
  try {
    saved = (JSON.parse(storage.getItem(KEY) ?? '{}') as typeof saved | null) ?? {};
  } catch {
    // A broken record is the same as none.
  }
  comfort.value = {
    text: saved.text === 1 || saved.text === 2 ? saved.text : 0,
    thumb: saved.thumb === 'right' || saved.thumb === 'left' ? saved.thumb : 'both',
    buzz: saved.buzz !== false,
  };
}

function set(patch: Partial<Comfort>): void {
  comfort.value = { ...comfort.peek(), ...patch };
  try {
    store?.setItem(KEY, JSON.stringify(comfort.peek()));
  } catch {
    // Private windows refuse writes; the choice still holds until the tab closes.
  }
}

function Choice<K extends keyof Comfort>({ label, name, options }: { label: string; name: K; options: readonly (readonly [Comfort[K], string])[] }) {
  const { game } = useUi();
  return (
    <div class="opts" role="group" aria-label={label}>
      <span>{label}</span>
      {options.map(([value, text]) => (
        <button
          key={text}
          type="button"
          aria-pressed={comfort.value[name] === value}
          onClick={() => { game.uiSound('click'); set({ [name]: value } as Partial<Comfort>); }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function ComfortRows() {
  const { game } = useUi();
  return (
    <div class="comfort">
      <Choice label="Text size" name="text" options={[[0, 'Normal'], [1, 'Large'], [2, 'Largest']]} />
      {game.touch.value && <Choice label="Play with" name="thumb" options={[['both', 'Both thumbs'], ['right', 'Right'], ['left', 'Left']]} />}
      {game.touch.value && canBuzz() && <Choice label="Vibration" name="buzz" options={[[true, 'On'], [false, 'Off']]} />}
      <p>Reduce motion also removes the flash on big hands.</p>
      <HintRows />
    </div>
  );
}
