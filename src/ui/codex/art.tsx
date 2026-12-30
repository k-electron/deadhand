// The table's own drawings, as SVG, so a name in the Codex can be matched to what was seen.
// The art is written for the canvas as Pixi shapes; only the few kinds of shape it uses are read back here.
import type { ComponentChildren } from 'preact';
import { BOSS_ART } from '../../render/art/bosses';
import { ENEMY_ART } from '../../render/art/enemies';
import { MISC_ART } from '../../render/art/misc';
import { Cutter } from '../../render/cutter';

interface Layer { key: string; x?: number; y?: number; turn?: number; flip?: boolean }

const ENEMIES: Record<string, readonly Layer[]> = {
  chip: [{ key: 'e.chip' }, { key: 'e.chip.face' }],
  die: [{ key: 'e.die5' }],
  croupier: [{ key: 'e.croupier' }],
  cherry: [{ key: 'e.cherry' }],
  bouncer: [{ key: 'e.bouncer' }],
  cutpurse: [{ key: 'e.cutpurse' }],
  shark: [{ key: 'e.shark' }],
  roulette: [{ key: 'e.roulette' }, { key: 'e.roulette.hub' }],
  shill: [{ key: 'e.shill' }],
  collector: [{ key: 'e.collector' }, { key: 'e.collector.eye', y: -11 }],
  ante: [{ key: 'e.ante' }],
  cooler: [{ key: 'e.cooler' }],
  usher: [{ key: 'e.usher' }, { key: 'e.usher.torch', y: 4, turn: -18 }],
  pitboss: [{ key: 'e.pitboss' }, { key: 'e.pitboss.arm', x: 3, y: -4, turn: 12 }],
  dealer: [{ key: 'b.dealer' }, { key: 'b.dealer.fan', x: -52, y: 6, turn: -20 }, { key: 'b.dealer.fan', x: 52, y: 6, turn: 20, flip: true }],
  pilot: [{ key: 'b.pilot.wheel' }, { key: 'b.pilot' }],
  snakeEyes: [{ key: 'b.snake' }, { key: 'b.pips6', x: -3, y: 3 }, { key: 'b.snake.coil' }],
  bookmaker: [{ key: 'b.bookmaker.board' }, { key: 'b.bookmaker' }],
  house: [{ key: 'b.house' }],
  founder: [{ key: 'b.founder' }, { key: 'b.founder.watch', x: 72, y: 14 }],
};

const DEFS = new Map([...ENEMY_ART, ...BOSS_ART, ...MISC_ART].map((d) => [d.key, d]));
const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const r1 = (n: number): number => Math.round(n * 10) / 10;

interface Shape { d: string; fill?: string; stroke?: string; width?: number; alpha: number }

function pathOf(steps: readonly { action: string; data: unknown[] }[]): string {
  let d = '';
  for (const { action, data } of steps) {
    if (action === 'moveTo') d += `M${r1(data[0] as number)} ${r1(data[1] as number)}`;
    else if (action === 'lineTo') d += `L${r1(data[0] as number)} ${r1(data[1] as number)}`;
    else if (action === 'poly') {
      const p = data[0] as number[];
      d += `M${r1(p[0]!)} ${r1(p[1]!)}`;
      for (let i = 2; i < p.length; i += 2) d += `L${r1(p[i]!)} ${r1(p[i + 1]!)}`;
      if (data[1] !== false) d += 'Z';
    } else if (action === 'circle') {
      const [x, y, r] = data as number[];
      d += `M${r1(x! - r!)} ${r1(y!)}a${r1(r!)} ${r1(r!)} 0 1 0 ${r1(r! * 2)} 0a${r1(r!)} ${r1(r!)} 0 1 0 ${r1(-r! * 2)} 0Z`;
    }
  }
  return d;
}

const drawn = new Map<string, Shape[]>();
function shapes(key: string): Shape[] {
  let out = drawn.get(key);
  if (out) return out;
  const def = DEFS.get(key);
  out = [];
  if (def) {
    // The same seed the atlas cuts with, so the uneven edges are the same ones.
    const c = new Cutter('art', 11 + def.key.length * 131 + def.key.charCodeAt(def.key.length - 1));
    def.draw(c);
    for (const i of c.g.context.instructions) {
      if (i.action !== 'fill' && i.action !== 'stroke') continue;
      const data = i.data as unknown as { style: { color: number; alpha: number; width?: number }; path: { instructions: { action: string; data: unknown[] }[] } };
      const paint = i.action === 'fill' ? { fill: hex(data.style.color) } : { stroke: hex(data.style.color), width: data.style.width ?? 1 };
      out.push({ d: pathOf(data.path.instructions), alpha: data.style.alpha, ...paint });
    }
    c.g.destroy();
  }
  drawn.set(key, out);
  return out;
}

function Drawing({ layers }: { layers: readonly Layer[] }): ComponentChildren {
  let left = 0;
  let top = 0;
  let right = 0;
  let bottom = 0;
  for (const l of layers) {
    const def = DEFS.get(l.key);
    if (!def) continue;
    // A turned layer is given its longer side both ways.
    const hw = l.turn ? Math.max(def.hw, def.hh) : def.hw;
    const hh = l.turn ? hw : def.hh;
    left = Math.min(left, (l.x ?? 0) - hw);
    right = Math.max(right, (l.x ?? 0) + hw);
    top = Math.min(top, (l.y ?? 0) - hh);
    bottom = Math.max(bottom, (l.y ?? 0) + hh);
  }
  return (
    <svg class="codex-art" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} aria-hidden="true" focusable="false">
      {layers.map((l, i) => (
        <g key={i} transform={`translate(${l.x ?? 0} ${l.y ?? 0}) rotate(${l.turn ?? 0})${l.flip ? ' scale(-1 1)' : ''}`}>
          {shapes(l.key).map((s, j) => (
            <path key={j} d={s.d} fill={s.fill ?? 'none'} stroke={s.stroke} stroke-width={s.width} stroke-linejoin="round" stroke-linecap="round" opacity={s.alpha} />
          ))}
        </g>
      ))}
    </svg>
  );
}

export const EnemyArt = ({ kind }: { kind: string }) => <Drawing layers={ENEMIES[kind] ?? []} />;
/** The small sign an elite wears over its head for this power. */
export const PowerSign = ({ power }: { power: string }) => <Drawing layers={[{ key: `affix.${power}` }]} />;
