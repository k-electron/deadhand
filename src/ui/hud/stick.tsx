import { useEffect, useRef } from 'preact/hooks';
import { useUi } from '../context';
import { REACH, StickTracker, type Thumb } from './stick-track';

/** Floating stick: it appears wherever the left thumb lands. */
export function Stick() {
  const { game } = useUi();
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLElement>(null);
  const track = useRef(new StickTracker()).current;

  const draw = (thumb: Thumb | null): void => {
    const b = base.current;
    if (!b) return;
    b.classList.toggle('live', !!thumb);
    // Measured from where it rests, so the last offset has to be off it first.
    b.style.translate = '';
    if (knob.current) knob.current.style.translate = thumb ? `${thumb.stick.x * REACH}px ${thumb.stick.y * REACH}px` : '';
    if (!thumb) return;
    const rest = b.getBoundingClientRect();
    b.style.translate = `${thumb.ax - rest.left - rest.width / 2}px ${thumb.ay - rest.top - rest.height / 2}px`;
  };
  const apply = (): void => {
    const thumb = track.driver;
    draw(thumb);
    game.setStick(thumb?.stick.x ?? 0, thumb?.stick.y ?? 0);
  };
  const screen = () => ({ w: window.innerWidth, h: window.innerHeight });
  const release = (e: PointerEvent): void => {
    if (!track.up(e.pointerId)) return;
    apply();
  };

  useEffect(() => {
    let width = window.innerWidth;
    // A turned phone leaves every anchor somewhere else on the glass. A height change alone is only a browser bar.
    const turned = (): void => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      track.lose();
      apply();
    };
    window.addEventListener('resize', turned);
    return () => {
      window.removeEventListener('resize', turned);
      game.setStick(0, 0);
    };
  }, [game]);

  return (
    <div
      class="stick-zone"
      aria-hidden="true"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        track.down(e.pointerId, e.clientX, e.clientY, screen());
        apply();
      }}
      onPointerMove={(e) => {
        if (track.move(e.pointerId, e.clientX, e.clientY, screen())) apply();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <div class="stick" ref={base}><i ref={knob} /></div>
    </div>
  );
}
