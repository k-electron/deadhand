import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindable, conflict, defaultControls, loadControls, preset, rebind, saveControls, unbound } from '../src/game/bindings';
import type { GameRenderer } from '../src/game/contracts';
import { cardCursor, capture, device, InputManager, listenPad, setControls, type MenuCommand } from '../src/game/input';
import { PadReader, radialDeadzone, type PadLike } from '../src/game/pad';
import { comfort, initComfort } from '../src/ui/comfort';
import { newRun } from '../src/run/run';
import { createWorld } from '../src/sim/combat';
import { director } from '../src/sim/director';
import type { MetaState, World } from '../src/shared/types';

/** A made-up standard pad; no physical one is involved. */
function fakePad() {
  const pad = {
    index: 0, id: 'Fake (STANDARD GAMEPAD)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  };
  return {
    pad: pad as PadLike & { connected: boolean },
    button: (i: number, value: number): void => { pad.buttons[i] = { pressed: value > 0.1, value }; },
    stick: (which: 0 | 1, x: number, y: number): void => { pad.axes[which * 2] = x; pad.axes[which * 2 + 1] = y; },
  };
}

function store(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
}

function room(): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'pad', daily: false, meta: { perks: {} } as unknown as MetaState });
  return createWorld(run, { id: 1, row: 0, col: 0, kind: 'fight', next: [] });
}

function manager(active = { fight: true }) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const target = { addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; } };
  vi.stubGlobal('window', target);
  vi.stubGlobal('HTMLInputElement', class {});
  const hooks = { active: () => active.fight, onPause: vi.fn(), onTouch: vi.fn() };
  const input = new InputManager(target as unknown as HTMLElement, hooks);
  const renderer = { screenToWorld: () => ({ x: 0, y: 0 }) } as unknown as GameRenderer;
  const p = fakePad();
  let now = 0;
  const poll = (ms = 16): void => input.poll([p.pad], (now += ms));
  // The first read only notes what is already held.
  poll();
  return {
    input, hooks, poll, listeners, ...p,
    frame: (w: World) => input.frame(w, renderer, false),
    tap(i: number): void { p.button(i, 1); poll(); p.button(i, 0); poll(); },
    key: (code: string): void => { listeners.keydown!({ code, preventDefault() {} }); listeners.keyup!({ code }); },
  };
}

afterEach(() => {
  setControls(defaultControls());
  device.value = 'keys';
  cardCursor.value = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('sticks and triggers', () => {
  it('ignores drift and starts from nothing at the edge of the dead zone', () => {
    expect(radialDeadzone(0.12, -0.12, 0.2)).toEqual({ x: 0, y: 0 });
    expect(radialDeadzone(0.21, 0, 0.2).x).toBeLessThan(0.05);
    expect(radialDeadzone(1, 0, 0.2)).toEqual({ x: 1, y: 0 });
    // Some pads report past 1 on the diagonals.
    const d = radialDeadzone(0.9, 0.9, 0.2);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
  });

  it('counts one press however a resting trigger wavers', () => {
    const reader = new PadReader();
    const p = fakePad();
    reader.read([p.pad], 0.2);
    const presses = [0.6, 0.5, 0.45, 0.58, 0.4].map((v) => { p.button(7, v); return reader.read([p.pad], 0.2)!.pressed.length; });
    expect(presses).toEqual([1, 0, 0, 0, 0]);
  });
});

describe('rebinding', () => {
  it('swaps on a clash, so no action is left without its binding', () => {
    const c = defaultControls();
    expect(conflict(c, 'keys', 'KeyQ', 'best')).toBe('discard');
    const next = rebind(c, 'keys', 'best', 'KeyQ');
    expect(next.keys.best).toEqual(['KeyQ']);
    expect(next.keys.discard).toEqual(['KeyE']);
    expect(unbound(next, 'keys')).toEqual([]);
    const pad = rebind(c, 'pad', 'play', 3);
    expect(pad.pad.play).toEqual([3]);
    expect(pad.pad.discard).toEqual([7]);
  });

  it('keeps the way to the pause menu and the card digits', () => {
    expect(bindable('keys', 'Escape')).toBe(false);
    expect(bindable('keys', 'Digit3')).toBe(false);
    expect(bindable('pad', 9)).toBe(false);
    expect(rebind(defaultControls(), 'pad', 'pause', 8).pad.pause).toEqual([8, 9]);
  });

  it('survives a reload, and a broken or hostile save falls back', () => {
    const s = store();
    saveControls(s, rebind(defaultControls(), 'keys', 'dash', 'KeyG'));
    expect(loadControls(s).keys.dash).toEqual(['KeyG']);
    s.setItem('deadhand.controls', '{"keys":{"dash":["Escape",7,"<b>"]},"pad":{"pause":[]},"deadzone":99}');
    const c = loadControls(s);
    expect(c.keys.dash).toEqual([]);
    expect(c.keys.play).toEqual(defaultControls().keys.play);
    expect(c.pad.pause).toEqual([9]);
    expect(c.deadzone).toBe(0.5);
    s.setItem('deadhand.controls', 'not json');
    expect(loadControls(s)).toEqual(defaultControls());
  });

  it('gives each one-handed layout every combat action it needs, with nothing doubled', () => {
    for (const name of ['both', 'leftHand', 'rightHand'] as const) {
      const c = preset(name);
      for (const device of ['keys', 'pad'] as const) {
        for (const a of ['dash', 'play', 'discard', 'best', 'cardPrev', 'cardNext', 'cardToggle'] as const) {
          // The right hand has one shoulder button, so its cursor only goes one way and wraps.
          if (!(name === 'rightHand' && device === 'pad' && a === 'cardPrev')) expect(c[device][a].length, `${name} ${device} ${a}`).toBeGreaterThan(0);
        }
        const all: (string | number)[] = Object.values(c[device]).flat();
        expect(new Set(all).size, `${name} ${device}`).toBe(all.length);
      }
    }
  });
});

describe('a fight on a pad', () => {
  it('moves with the left stick, aims with the right and takes each press once', () => {
    const w = room();
    const m = manager();
    m.stick(0, 1, 0);
    m.stick(1, 0, -1);
    m.button(7, 1);
    m.poll();
    const first = m.frame(w);
    expect(first.moveX).toBe(1);
    expect(first.aimY).toBeLessThan(w.player.y);
    expect(first.aimX).toBeCloseTo(w.player.x);
    // Nothing picked yet, so the trigger picks the best hand.
    expect(first.best).toBe(true);
    m.poll();
    expect(m.frame(w).best).toBe(false);
    expect(device.value).toBe('pad');
    expect(m.hooks.onTouch).toHaveBeenCalledWith(false);
  });

  it('picks cards with a cursor that wraps', () => {
    const w = room();
    const m = manager();
    m.frame(w);
    const n = w.hand.cards.length;
    m.tap(14);
    expect(cardCursor.value).toBe(n - 1);
    m.tap(0);
    expect(m.frame(w).toggleIds).toEqual([w.hand.cards[n - 1]!.id]);
    m.tap(15);
    expect(cardCursor.value).toBe(0);
  });

  it('follows a rebound button and a rebound key, and not the old ones', () => {
    const w = room();
    const m = manager();
    setControls(rebind(rebind(defaultControls(), 'pad', 'dash', 4), 'keys', 'dash', 'KeyG'));
    m.tap(4);
    expect(m.frame(w).dash).toBe(true);
    m.tap(6);
    expect(m.frame(w).dash).toBe(false);
    m.key('KeyG');
    expect(m.frame(w).dash).toBe(true);
    m.key('Space');
    expect(m.frame(w).dash).toBe(false);
  });

  it('pauses with Menu, and pauses if the pad is pulled out', () => {
    const m = manager();
    m.tap(9);
    expect(m.hooks.onPause).toHaveBeenCalledTimes(1);
    m.pad.connected = false;
    m.poll();
    expect(m.hooks.onPause).toHaveBeenCalledTimes(2);
    expect(device.value).toBe('keys');
  });
});

describe('menus on a pad', () => {
  it('steps once per push, then repeats if held', () => {
    const m = manager({ fight: false });
    const got: MenuCommand[] = [];
    const stop = listenPad({ command: (c) => got.push(c), scroll: () => {} });
    m.button(13, 1);
    for (let t = 0; t < 20; t++) m.poll(16);
    expect(got).toEqual(['down']);
    for (let t = 0; t < 20; t++) m.poll(16);
    expect(got.length).toBeGreaterThan(1);
    m.button(13, 0);
    m.poll();
    got.length = 0;
    m.tap(0);
    m.tap(1);
    m.tap(9);
    expect(got).toEqual(['confirm', 'back', 'start']);
    stop();
  });

  it('hands the next press to the rebinding screen and nowhere else', () => {
    const m = manager({ fight: false });
    const got: MenuCommand[] = [];
    const stop = listenPad({ command: (c) => got.push(c), scroll: () => {} });
    const done = vi.fn();
    capture.value = { device: 'pad', done };
    m.tap(0);
    expect(done).toHaveBeenCalledWith(0);
    expect(got).toEqual([]);
    capture.value = null;
    stop();
  });
});

describe('comfort choices', () => {
  it('keeps what is saved and shrugs off a broken or foreign record', () => {
    const s = store();
    s.setItem('deadhand.access', '{"text":2,"thumb":"left"}');
    initComfort(s);
    expect(comfort.value).toEqual({ text: 2, thumb: 'left', buzz: true });
    for (const bad of ['{"text":9,"thumb":"feet"}', 'null', 'not json']) {
      s.setItem('deadhand.access', bad);
      initComfort(s);
      expect(comfort.value).toEqual({ text: 0, thumb: 'both', buzz: true });
    }
    s.setItem('deadhand.access', '{"buzz":false}');
    initComfort(s);
    expect(comfort.value.buzz).toBe(false);
  });
});

describe('a key held through a pause', () => {
  const press = (m: ReturnType<typeof manager>, type: 'keydown' | 'keyup', code: string, key = ''): void => m.listeners[type]!({ code, key, preventDefault() {} });

  it('walks on when the fight does, and stops when it is let go', () => {
    const active = { fight: true };
    const m = manager(active);
    const w = room();
    press(m, 'keydown', 'KeyD');
    expect(m.frame(w).moveX).toBe(1);
    active.fight = false;
    m.input.reset();
    active.fight = true;
    expect(m.frame(w).moveX).toBe(1);
    press(m, 'keyup', 'KeyD');
    expect(m.frame(w).moveX).toBe(0);
    // Pressed while the fight was stopped, and still down.
    active.fight = false;
    press(m, 'keydown', 'KeyA');
    active.fight = true;
    expect(m.frame(w).moveX).toBe(-1);
  });

  it('is forgotten whenever its keyup could have gone missing', () => {
    const active = { fight: true };
    const m = manager(active);
    const w = room();
    const lost: (() => void)[] = [
      () => m.listeners.blur!({}),
      () => press(m, 'keyup', 'MetaLeft', 'Meta'),
      () => { active.fight = false; m.listeners.contextmenu!({ preventDefault() {} }); active.fight = true; },
    ];
    for (const lose of lost) {
      press(m, 'keydown', 'KeyD');
      expect(m.frame(w).moveX).toBe(1);
      lose();
      expect(m.frame(w).moveX).toBe(0);
    }
  });
});
