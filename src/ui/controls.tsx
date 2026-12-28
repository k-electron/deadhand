import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import {
  ACTION_NAMES, ACTIONS, bindable, conflict, defaultControls, padName, preset, PRESET_NAMES, rebind, STICK_ACTIONS,
  unbound, type Action, type DeviceKind, type Preset,
} from '../game/bindings';
import { capture, controls, padStyle, setControls } from '../game/input';
import { useUi } from './context';
import { keyLabel } from './prompts';
import { Button, Modal } from './widgets';

interface Waiting { action: Action; device: DeviceKind; /** A press that clashed, waiting to be pressed again. */ clash?: string | number }

export function ControlsModal() {
  const { game, close } = useUi();
  const c = controls.value;
  const waiting = useSignal<Waiting | null>(null);
  const note = useSignal('');
  const name = (device: DeviceKind, input: string | number): string =>
    typeof input === 'string' ? keyLabel(input) : padName(input, padStyle.value);
  const label = (device: DeviceKind, action: Action): string => {
    if (device === 'pad' && STICK_ACTIONS.includes(action)) return c.swapSticks ? 'Right stick' : 'Left stick';
    return c[device][action].map((i) => name(device, i)).join(', ') || 'Not set';
  };

  const stop = (): void => { waiting.value = null; capture.value = null; };
  const got = (input: string | number | null): void => {
    const w = waiting.peek();
    if (!w) return stop();
    if (input === null || !bindable(w.device, input)) {
      note.value = input === null ? 'Cancelled.' : `${name(w.device, input)} is kept for the game.`;
      if (input === null) stop();
      return;
    }
    const other = conflict(controls.peek(), w.device, input, w.action);
    if (other && w.clash !== input) {
      waiting.value = { ...w, clash: input };
      note.value = `${name(w.device, input)} is used by ${ACTION_NAMES[other]}. Press it again to swap them.`;
      game.uiSound('deny');
      return;
    }
    setControls(rebind(controls.peek(), w.device, w.action, input));
    note.value = `${ACTION_NAMES[w.action]} is now ${name(w.device, input)}${other ? `, and ${ACTION_NAMES[other]} took the old one` : ''}.`;
    game.uiSound('click');
    stop();
  };
  const listen = (action: Action, device: DeviceKind): void => {
    waiting.value = { action, device };
    capture.value = { device, done: got };
    note.value = device === 'keys'
      ? `Press a key for ${ACTION_NAMES[action]}. Esc cancels.`
      : `Press a button for ${ACTION_NAMES[action]}. Menu or Esc cancels.`;
  };

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      const w = capture.peek();
      if (!w) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') w.done(null);
      else if (w.device === 'keys') w.done(e.code);
    };
    // Space presses a focused button as it comes up, which would start listening again.
    const up = (e: KeyboardEvent): void => { if (e.code === 'Space') e.preventDefault(); };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      capture.value = null;
    };
  }, []);

  const missing = [...unbound(c, 'keys'), ...unbound(c, 'pad')];

  return (
    <Modal title="Controls" onClose={() => { stop(); close(); }} class="controls">
      <div class="presets" role="group" aria-label="Layout">
        {(Object.keys(PRESET_NAMES) as Preset[]).map((p, i) => (
          <Button key={p} autofocus={i === 0} onClick={() => { stop(); setControls(preset(p, c.deadzone)); note.value = `${PRESET_NAMES[p]} layout set.`; }}>
            {PRESET_NAMES[p]}
          </Button>
        ))}
      </div>
      <p class="note" role="status">{note.value || 'Pick a box, then press the new key or button.'}</p>
      {missing.length > 0 && <p class="note unbound">No binding: {[...new Set(missing.map((a) => ACTION_NAMES[a]))].join(', ')}.</p>}
      <table class="binds">
        <thead><tr><th scope="col">Action</th><th scope="col">Keyboard</th><th scope="col">Gamepad</th></tr></thead>
        <tbody>
          {ACTIONS.map((a) => (
            <tr key={a}>
              <th scope="row">{ACTION_NAMES[a]}</th>
              {(['keys', 'pad'] as const).map((d) => {
                const fixed = d === 'pad' && STICK_ACTIONS.includes(a);
                const on = waiting.value?.action === a && waiting.value.device === d;
                return (
                  <td key={d}>
                    <button
                      type="button"
                      class={`bind${on ? ' waiting' : ''}`}
                      aria-disabled={fixed || undefined}
                      aria-label={`${ACTION_NAMES[a]}, ${d === 'keys' ? 'keyboard' : 'gamepad'}: ${label(d, a)}${fixed ? '' : '. Change'}`}
                      onClick={() => { if (fixed) game.uiSound('deny'); else listen(a, d); }}
                    >
                      {on ? 'Press…' : label(d, a)}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p class="note">Esc and {padName(9, padStyle.value)} always pause. Keys 1-9 always pick cards.</p>
      <label class="row toggle">
        <span>Move with the right stick</span>
        <input type="checkbox" role="switch" checked={c.swapSticks} onChange={(e) => { game.uiSound('click'); setControls({ ...controls.peek(), swapSticks: e.currentTarget.checked }); }} />
        <output>{c.swapSticks ? 'On' : 'Off'}</output>
      </label>
      <label class="row slider">
        <span>Stick dead zone</span>
        <input
          type="range" min="0.05" max="0.5" step="0.05" value={c.deadzone} aria-valuetext={`${Math.round(c.deadzone * 100)}%`}
          onInput={(e) => setControls({ ...controls.peek(), deadzone: Number(e.currentTarget.value) })}
        />
        <output>{Math.round(c.deadzone * 100)}%</output>
      </label>
      <Button class="reset" onClick={() => { stop(); setControls(defaultControls()); note.value = 'Controls reset.'; }}>Reset to defaults</Button>
    </Modal>
  );
}
