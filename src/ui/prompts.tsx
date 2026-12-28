import { signal } from '@preact/signals';
import { keyName, padName, type Action } from '../game/bindings';
import { controls, device, mouseSeen, padStyle } from '../game/input';

/** The letters printed on this keyboard, where the browser will say; key codes name positions. */
const layout = signal<ReadonlyMap<string, string> | undefined>(undefined);
void (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<ReadonlyMap<string, string>> } })
  .keyboard?.getLayoutMap().then((m) => { layout.value = m; }).catch(() => {});

export const keyLabel = (code: string): string => keyName(code, layout.value);

/** The first binding of an action on whatever was used last. Reading it subscribes to all of that. */
export function prompt(action: Action): string {
  const c = controls.value;
  if (device.value === 'pad') {
    const button = c.pad[action][0];
    return button === undefined ? '' : padName(button, padStyle.value);
  }
  const code = c.keys[action][0];
  return code === undefined ? '' : keyLabel(code);
}

export function Key({ action }: { action: Action }) {
  const text = prompt(action);
  return text ? <kbd aria-hidden="true">{text}</kbd> : null;
}

/** How to play a hand: the mouse counts only once there is one. */
export function playPrompt(): string {
  const key = prompt('play');
  return device.value !== 'pad' && mouseSeen.value ? `Click / ${key}` : key;
}

/** The right button throws cards away too, once there is a mouse. */
function discardPrompt(): string {
  const key = prompt('discard');
  return device.value !== 'pad' && mouseSeen.value ? `${key} / Right click` : key;
}

/** "WASD" when that is what is bound, else the four keys in order. */
export function movePrompt(): string {
  if (device.value === 'pad') return controls.value.swapSticks ? 'the right stick' : 'the left stick';
  const keys = (['up', 'left', 'down', 'right'] as const).map((a) => prompt(a));
  return keys.every((k) => k.length === 1) ? keys.join('') : keys.join(' ');
}

const HELP: readonly [Action, string][] = [
  ['dash', 'dash'], ['cardPrev', 'card left'], ['cardNext', 'card right'], ['cardToggle', 'pick'], ['play', 'play'],
  ['discard', 'discard'], ['best', 'best hand'], ['clear', 'clear'], ['sortRank', 'sort by rank'], ['sortSuit', 'sort by suit'],
  ['pause', 'pause'],
];

/** The pause screen's list of controls, for whatever is in the player's hands. */
export function KeyHelp() {
  const pad = device.value === 'pad';
  return (
    <dl class="keys">
      <div><dt><kbd>{pad ? (controls.value.swapSticks ? 'R stick' : 'L stick') : movePrompt()}</kbd></dt><dd>move</dd></div>
      {pad && !controls.value.swapSticks && <div><dt><kbd>R stick</kbd></dt><dd>aim</dd></div>}
      {!pad && <div><dt><kbd>1-9</kbd></dt><dd>pick</dd></div>}
      {HELP.filter(([a]) => !pad || controls.value.pad[a].length > 0)
        .filter(([a]) => pad || !a.startsWith('card'))
        .map(([a, what]) => <div key={a}><dt><kbd>{a === 'play' ? playPrompt() : a === 'discard' ? discardPrompt() : prompt(a)}</kbd></dt><dd>{what}</dd></div>)}
    </dl>
  );
}
