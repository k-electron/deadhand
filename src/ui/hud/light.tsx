// Words beside a Hold room's light, the one place where the game's first rule is turned round: time runs there
// while the player stands still. Said as they first step in, and kept in view while they stand in it.
import { useSignal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import { lens } from '../../render/aim-point';
import { objectiveOf, spotlit } from '../../sim/director';
import type { World } from '../../shared/types';
import { useHudEffect } from './use-hud';

/** Real seconds the fuller words stay up. */
const FIRST = 7;
const MOVED = 4;

export function LightWords() {
  const ref = useRef<HTMLDivElement>(null);
  const words = useSignal('');
  const seen = useRef({ world: null as World | null, entered: null as number | null, x: NaN, moved: -Infinity });

  useHudEffect((w) => {
    const el = ref.current;
    if (!el) return;
    if (seen.current.world !== w) seen.current = { world: w, entered: null, x: NaN, moved: -Infinity };
    const s = seen.current;
    const to = lens.toScreen;
    const { sx, sy, sr, sent } = w.director as { sx?: number; sy?: number; sr?: number; sent?: number };
    if (w.status !== 'fighting' || objectiveOf(w) !== 'hold' || !sent || !to) { el.hidden = true; return; }
    const lit = spotlit(w);
    if (lit) s.entered ??= w.realTime;
    if (sx !== s.x) {
      if (s.entered !== null) s.moved = w.realTime;
      s.x = sx!;
    }
    const say = lit
      ? w.realTime - s.entered! < FIRST ? 'Time does not stop in the light. Keep dodging.' : 'Time is running'
      : w.realTime - s.moved < MOVED ? 'The light moved. Follow it.' : '';
    el.hidden = !say;
    if (!say) return;
    if (words.peek() !== say) words.value = say;
    el.classList.toggle('lit', lit);
    // Above the light, or under it where it lies near the top, and never off the screen.
    const at = to(sx!, sy!);
    const r = Math.abs(to(sx! + sr!, sy!).x - at.x);
    const frame = el.parentElement!.getBoundingClientRect();
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const roof = (el.parentElement!.querySelector('.hud-centre')?.getBoundingClientRect().bottom ?? frame.top + 60) - frame.top + 4;
    const floor = (el.parentElement!.querySelector('.hand')?.getBoundingClientRect().top || frame.bottom - 120) - frame.top - 4;
    const above = at.y - frame.top - r - height - 4;
    const top = above >= roof ? above : at.y - frame.top + r + 4;
    const x = Math.max(6, Math.min(frame.width - width - 6, at.x - frame.left - width / 2));
    let y = Math.max(roof, Math.min(floor - height, top));
    // A fight's hint keeps its place; these words stand over it, never under.
    const hint = el.parentElement!.querySelector<HTMLElement>('.coach:not([hidden])');
    const box = hint && hint.style.visibility !== 'hidden' ? hint.getBoundingClientRect() : null;
    if (box && box.width && x < box.right - frame.left && x + width > box.left - frame.left && y < box.bottom - frame.top && y + height > box.top - frame.top) {
      y = Math.max(roof, box.top - frame.top - height - 6);
    }
    // Who just hit the player matters more: these words are back in a moment.
    const b = lens.blame;
    const covers = !!b && Math.abs(x + width / 2 - b.x) < width / 2 + b.across && Math.abs(y + height / 2 - b.y) < height / 2 + b.half;
    el.style.visibility = covers ? 'hidden' : '';
    el.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
  });

  return <div class="light-words" ref={ref} role="status" hidden><i aria-hidden="true" />{words}</div>;
}
