import type { World } from '../shared/types';
import { inHoldLight, objectiveOf } from '../sim/director';
import type { Atlas } from './art/atlas';
import { C } from './palette';
import { Stamps } from './views';
import { crown } from './enemies';

const TAU = Math.PI * 2;
/** Ticks round a progress dial. */
const TICKS = 36;

/**
 * What a room wants, drawn in the arena. Gold throughout: it is neither a threat (red) nor the player (bone).
 * `ground` lies under the actors, `over` sits above them.
 */
export class ObjectiveMarks {
  readonly ground: Stamps;
  readonly over: Stamps;

  constructor(tex: Atlas) {
    this.ground = new Stamps(tex);
    this.over = new Stamps(tex);
  }

  clear(): void {
    for (const s of [this.ground, this.over]) { s.begin(); s.end(); }
  }

  update(w: World, motion: boolean): void {
    this.ground.begin();
    this.over.begin();
    const kind = w.status === 'fighting' && w.director.sent ? objectiveOf(w) : null;
    const d = w.director;
    const pulse = motion ? 0.5 + 0.5 * Math.sin(w.realTime * 4) : 0.5;
    if (kind === 'hold') {
      const { sx, sy, sr } = d as { sx: number; sy: number; sr: number };
      const lit = inHoldLight(w);
      this.ground.put('px.disc', sx, sy, C.gold, lit ? 0.24 : 0.14, 0, sr / 64);
      this.ground.put('px.disc', sx, sy, C.bone, lit ? 0.1 : 0.05, 0, (sr * 0.6) / 64);
      this.ground.put('px.ringThin', sx, sy, C.gold, 0.95, 0, sr / 64);
      if (!lit) this.ground.put('px.ringThin', sx, sy, C.gold, 0.6 * (1 - pulse), 0, (sr * (1 + pulse * 0.18)) / 64);
      this.dial(sx, sy, sr - 14, d.held! / d.goal!);
      if (!lit) this.pointer(w, sx, sy, sr);
    } else if (kind === 'debt') {
      this.dial(w.player.x, w.player.y, 54, d.held! / d.goal!);
    } else if (kind === 'hunt') {
      const mark = w.enemies.find((e) => e.id === d.mark && !e.dead);
      if (mark) {
        const bob = motion ? Math.sin(w.realTime * 5) * 3 : 0;
        this.ground.put('px.disc', mark.x, mark.y, C.gold, 0.22, 0, (mark.r * 1.9) / 64);
        this.ground.put('px.ringThin', mark.x, mark.y, C.gold, 0.9, 0, (mark.r * 1.9) / 64);
        // Above the health bar and affix marks, not on them: what the marked one is matters as much as which.
        this.over.put('px.chevron', mark.x, mark.y - crown(mark) - 16 + bob, C.gold, 1, Math.PI / 2, 2.4);
        this.ground.put('px.ringThin', mark.x, mark.y, C.gold, 0.7 * (1 - pulse), 0, (mark.r * (1.9 + pulse)) / 64);
        this.pointer(w, mark.x, mark.y, mark.r * 2);
      }
    }
    this.ground.end();
    this.over.end();
  }

  /** Ticks that go dark as the goal is paid off, clockwise from the top. */
  private dial(x: number, y: number, r: number, paid: number): void {
    for (let i = 0; i < TICKS; i++) {
      const a = -Math.PI / 2 + (i / TICKS) * TAU;
      const owed = i / TICKS >= paid;
      this.over.put('px.white', x + Math.cos(a) * r, y + Math.sin(a) * r, owed ? C.gold : C.boneShade, owed ? 0.95 : 0.25, a, 1.4, 0.5);
    }
  }

  /** A nudge beside the player towards something that is not near. */
  private pointer(w: World, x: number, y: number, clear: number): void {
    const p = w.player;
    if (Math.hypot(x - p.x, y - p.y) < clear + 120) return;
    const a = Math.atan2(y - p.y, x - p.x);
    this.over.put('px.chevron', p.x + Math.cos(a) * 52, p.y + Math.sin(a) * 52, C.gold, 0.9, a, 0.9);
  }
}
