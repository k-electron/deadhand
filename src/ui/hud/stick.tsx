import { useEffect, useRef } from 'preact/hooks';
import { useUi } from '../context';

const REACH = 52;
const DEADZONE = 0.14;

/** Floating stick: it appears wherever the left thumb lands. */
export function Stick() {
  const { game } = useUi();
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLElement>(null);
  const held = useRef<{ id: number; x: number; y: number } | null>(null);

  const release = (e: PointerEvent): void => {
    if (held.current?.id !== e.pointerId) return;
    held.current = null;
    base.current?.classList.remove('live');
    if (base.current) base.current.style.translate = '';
    if (knob.current) knob.current.style.translate = '';
    game.setStick(0, 0);
  };
  useEffect(() => () => game.setStick(0, 0), [game]);

  return (
    <div
      class="stick-zone"
      aria-hidden="true"
      onPointerDown={(e) => {
        e.preventDefault();
        if (held.current || !base.current) return;
        held.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        const b = base.current.getBoundingClientRect();
        base.current.classList.add('live');
        base.current.style.translate = `${e.clientX - b.left - b.width / 2}px ${e.clientY - b.top - b.height / 2}px`;
      }}
      onPointerMove={(e) => {
        const h = held.current;
        if (h?.id !== e.pointerId) return;
        const dx = e.clientX - h.x;
        const dy = e.clientY - h.y;
        const len = Math.hypot(dx, dy);
        const scale = len > REACH ? REACH / len : 1;
        if (knob.current) knob.current.style.translate = `${dx * scale}px ${dy * scale}px`;
        const push = Math.min(1, len / REACH);
        if (push < DEADZONE) game.setStick(0, 0);
        else game.setStick((dx / len) * push, (dy / len) * push);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <div class="stick" ref={base}><i ref={knob} /></div>
    </div>
  );
}
