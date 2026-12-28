// Edge marks for attacks being wound up where a phone screen does not reach. Touch screens only: a desktop
// shows more than twice the width and is left as it is.
import type { World } from '../shared/types';
import type { Atlas } from './art/atlas';
import { hudInsets, type Camera } from './camera';
import { C } from './palette';
import { Stamps } from './views';

const ATTACKING = new Set(['windup', 'lunge', 'dash']);
/** Screen pixels in from the edge the mark sits. */
const MARGIN = 16;

export class Threats {
  readonly marks: Stamps;
  private readonly on = window.matchMedia('(pointer: coarse)').matches;

  constructor(tex: Atlas) {
    this.marks = new Stamps(tex);
  }

  clear(): void {
    this.marks.begin();
    this.marks.end();
  }

  update(w: World, camera: Camera, width: number, height: number): void {
    if (!this.on) return;
    this.marks.begin();
    const z = camera.zoom;
    const hud = hudInsets(width, height);
    // The part of the table that is on the glass and clear of the furniture along the top and bottom.
    const left = camera.x - width / 2 / z, right = camera.x + width / 2 / z;
    const top = camera.y - (height / 2 - hud.top * 0.6) / z, bottom = camera.y + (height / 2 - hud.bottom * 0.8) / z;
    const p = w.player;
    const m = MARGIN / z;
    // A mark for something above sits below the wave badge, where it can be seen.
    const roof = camera.y - (height / 2 - Math.max(hud.top * 0.95, MARGIN)) / z;
    for (const e of w.enemies) {
      if (e.dead || !ATTACKING.has(e.state)) continue;
      if (e.x + e.r > left && e.x - e.r < right && e.y + e.r > top && e.y - e.r < bottom) continue;
      // Where the line from the player to it leaves the screen.
      const dx = e.x - p.x, dy = e.y - p.y;
      const k = Math.min(
        1,
        dx > 0 ? (right - m - p.x) / dx : dx < 0 ? (left + m - p.x) / dx : 1,
        dy > 0 ? (bottom - m - p.y) / dy : dy < 0 ? Math.min(0, roof - p.y) / dy : 1,
      );
      const x = p.x + dx * Math.max(0, k), y = p.y + dy * Math.max(0, k);
      const bearing = Math.atan2(dy, dx);
      const arm = 15 / z, thick = 5 / z;
      for (const side of [-1, 1]) {
        const back = bearing + Math.PI + side * 0.7;
        this.marks.line(x, y, back, arm, thick + 3 / z, C.ink, 0.9);
        this.marks.line(x, y, back, arm, thick, C.redLight, 1);
      }
    }
    this.marks.end();
  }
}
