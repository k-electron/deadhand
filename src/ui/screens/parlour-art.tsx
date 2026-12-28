// The furniture and the faces, in the same flat print as the rest: ink line, bone paper, one red.
import type { Speaker } from '../../run/story';

const Bottle = ({ x, h }: { x: number; h: number }) => (
  <path class="red" d={`M${x} 52V${52 - h}l3-5v-7h6v7l3 5V52Z`} />
);

const ART = {
  board: (
    <>
      <path class="wood" d="M18 8h124v80H18Z" />
      <path class="paper" d="M28 18h30v34H28ZM66 14h30v30H66ZM104 20h28v36h-28ZM40 58h34v24H40ZM84 52h30v30H84Z" />
      <path class="line" d="M33 28h20M33 34h20M33 40h13M71 24h20M71 30h14M109 30h18M109 36h18M45 66h24M45 72h16M89 62h20M89 68h12" />
      <path class="red" d="M41 17a3 3 0 1 0 .1 0ZM79 13a3 3 0 1 0 .1 0ZM116 19a3 3 0 1 0 .1 0ZM55 57a3 3 0 1 0 .1 0ZM97 51a3 3 0 1 0 .1 0Z" />
    </>
  ),
  codex: (
    <>
      <path class="wood" d="M22 6h116v96H22Z" />
      <path class="line" d="M22 38h116M22 70h116" />
      <path class="paper" d="M30 14h9v24h-9ZM41 18h7v20h-7ZM50 12h11v26H50ZM92 16h8v22h-8ZM104 46h10v24h-10ZM32 50h8v20h-8ZM43 46h12v24H43ZM60 78h9v24h-9ZM110 80h8v22h-8ZM121 76h11v26h-11Z" />
      <path class="red" d="M64 14h8v24h-8ZM74 20h15v18H74ZM68 48h9v22h-9ZM118 50h9v20h-9ZM34 76h13v26H34ZM84 82h9v20h-9Z" />
    </>
  ),
  perks: (
    <>
      <path class="wood" d="M14 66h132v12H14ZM24 78h8v26h-8ZM128 78h8v26h-8Z" />
      <path class="paper" d="M44 62q18-12 36-2 18-10 36 2v4H44Z" />
      <path class="line" d="M80 60v6M52 60q12-5 22-1M86 59q11-4 22 1" />
      <path class="red" d="M122 40h8v26h-8ZM119 36h14v6h-14Z" />
      <path class="paper" d="M126 14q9 12 0 22-9-10 0-22ZM34 52h6l8 14H32Z" />
    </>
  ),
  bar: (
    <>
      <Bottle x={32} h={24} /><Bottle x={54} h={18} /><Bottle x={94} h={28} /><Bottle x={116} h={20} />
      <path class="paper" d="M74 40h14l-2 12h-10Z" />
      <path class="line" d="M20 52h120" />
      <path class="wood" d="M10 66h140v10H10ZM20 76h120v28H20Z" />
      <path class="line" d="M50 76v28M80 76v28M110 76v28" />
    </>
  ),
  gunsmith: (
    <>
      <path class="wood" d="M20 8h120v62H20Z" />
      <path class="paper" d="M32 20h44v8H52l-4 14h-9l2-14h-9ZM90 18h38v6h-38ZM90 27h38v6h-20l-3 9h-9l2-9h-8ZM34 50h66v6H62l-8 10H34Z" />
      <path class="red" d="M108 46h22v18h-22Z" />
      <path class="wood" d="M12 78h136v10H12ZM24 88h8v18h-8ZM128 88h8v18h-8Z" />
      <path class="line" d="M42 77l20-6M96 74h26" />
    </>
  ),
} as const;

export function Art({ kind, shut }: { kind: keyof typeof ART; shut?: boolean }) {
  return (
    <svg class="art" viewBox="0 0 160 110" aria-hidden="true">
      {ART[kind]}
      {shut && <path class="plank" d="M8 20l148 62-6 14L2 34ZM6 80L150 12l7 14L13 94Z" />}
    </svg>
  );
}

const FACE: Record<Speaker, preact.JSX.Element> = {
  // Visor and spectacles.
  clerk: <><path class="red" d="M14 22q18-14 36 0v5H14Z" /><path class="line" d="M19 33h10v7H19ZM35 33h10v7H35ZM29 35h6M26 50h12" /></>,
  // Bob and a mouth that has heard it.
  mags: <><path class="red" d="M13 44V24q19-22 38 0v20l-7 2V26q-12-6-24 0v20Z" /><path class="line" d="M22 35h7M35 35h7M27 49q6 3 11-1" /></>,
  // Cap, loupe and moustache.
  ott: <><path class="red" d="M15 24q3-14 17-14t17 14l5 3H12Z" /><path class="line" d="M38 33a6 6 0 1 0 .1 0ZM21 36h7" /><path class="wood" d="M20 48q12-8 24 0-6 6-12 1-6 5-12-1Z" /></>,
};

export function Bust({ who }: { who: Speaker }) {
  return (
    <svg class="bust" viewBox="0 0 64 72" aria-hidden="true">
      <path class="wood" d="M4 72q2-16 28-16t28 16Z" />
      <path class="paper" d="M17 24q15-10 30 0v18q-5 17-15 17t-15-17Z" />
      {FACE[who]}
    </svg>
  );
}
