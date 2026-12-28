// Every icon is a solid 24x24 silhouette with straight gouges, like a linocut stamp.
import type { Rarity } from '../sim/api';
import type { NodeKind, Suit } from '../shared/types';

const circle = (cx: number, cy: number, r: number): string =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;

const SUIT_PATHS: Record<Suit, readonly string[]> = {
  S: ['M12 1.5C9.5 6 2 9 2 14.4c0 2.6 2 4.4 4.6 4.4 1.700 0 3.200-.7 4.100-1.800L9 22.5h6L13.3 17c.9 1.1 2.400 1.800 4.100 1.800 2.600 0 4.600-1.800 4.600-4.400C22 9 14.5 6 12 1.500Z'],
  H: ['M12 22C5.500 16.500 1.500 12.800 1.500 8.200 1.500 5 3.900 2.800 6.900 2.800c2.200 0 4.100 1.300 5.100 3.300 1-2 2.900-3.300 5.100-3.300 3 0 5.400 2.200 5.400 5.400C22.500 12.800 18.500 16.500 12 22Z'],
  D: ['M12 1L20.500 12L12 23L3.500 12Z'],
  C: [circle(12, 6.6, 4.8), circle(6.6, 14.2, 4.8), circle(17.4, 14.2, 4.8), 'M10.800 9h2.400l.300 7L15.500 22.500h-7L10.500 16Z'],
};
const SUIT_NAME: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };

const ICONS: Record<string, readonly string[]> = {
  anchor: [circle(12, 4, 3) + circle(12, 4, 1.2), 'M10.500 7h3v2h4v3h-4v7.500c3-.4 5-2 5.500-4L17 15l5-3v4c-1 4-5 6.500-10 7-5-.5-9-3-10-7v-4l5 3-2 .5c.5 2 2.500 3.600 5.500 4V12h-4V9h4Z'],
  bomb: [circle(10, 15, 8) + 'M5.500 13.500l2-3 2-1-.5 1.500-2 1.500Z', 'M13 7.500l2.500-3 3.500 3-2.500 3Z', 'M17 4l1.500-3h1.500L19 4.500ZM19.500 6l4-1v1.500l-3.500 1ZM19 3.500l3-2.500 1 1-3 3Z'],
  boot: ['M6 2h9v10l7 4v4H5v-6l1-1Zm2 3v1.500h5V5Zm0 3v1.500h5V8Z', 'M5 21h17v2h-6l-1-1h-3l-1 1H5Z'],
  bottle: ['M9.500 1h5v2h-1v4.500l3 3.500v12h-9V11l3-3.500V3h-1ZM9 13v6h6v-6Z', 'M10 14.500h4v3h-4Z'],
  bullet: ['M12 1c3 2.500 4 5.500 4 8v3H8V9c0-2.500 1-5.500 4-8Z', 'M8 13.500h8V20H8ZM7 21h10v2H7Z'],
  card: ['M5 2h14v20H5Zm2 2v16h10V4Z', 'M12 7l3.500 5-3.500 5-3.500-5Z'],
  cards: ['M2 5.500L11 3l1.200 4.500L7.500 9l2.700 10-3 1Z', 'M9 8h13v15H9Zm6.500 3.500l-3 4 3 4 3-4Z'],
  chair: ['M6 1h3v12h10v3h-1v7h-3v-7H9v7H6Z', 'M9 4h8v2H9ZM9 8h8v2H9Z'],
  cigar: ['M2 17L16 10l2 4L4 21Z', 'M17 9.500l3.500-1.800 2 4L19 13.500Z', 'M17 6c-2-1.500 2-3 0-5h2c2 2-1.500 3.500 0 5Z'],
  // Money, and nothing like a poker chip: a struck dollar with a second coin behind it.
  coin: [circle(10.3, 12, 9.6) + 'M9.300 4.800h2v1.900h3v2.200H9.400v2h3.500l1.900 1.800v3l-1.900 1.700h-1.600v1.900h-2v-1.900H5.900v-2.200h6.400v-2H8.700L6.900 11.400V8.400l1.800-1.700h.6Z', 'M16.200 3.200A9.600 9.600 0 0 1 16.200 20.800A11.200 11.200 0 0 0 16.200 3.200Z'],
  crown: ['M2 6l5.500 5L12 3l4.500 8L22 6l-2 12H4Z', 'M4 19.500h16V22H4Z'],
  dice: ['M3 3h18v18H3Zm4.500 2.700a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600Zm4.500 4.500a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600Zm4.500 4.500a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600Z'],
  door: ['M4 23V1h16v22h-2V3H6v20Z', 'M7 4l9 2v15l-9 2Zm7 9v3h1.500v-3Z'],
  eye: ['M1 12c3-5 6.500-7.500 11-7.500S20 7 23 12c-3 5-6.500 7.500-11 7.500S4 17 1 12Zm11-4.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9Z', circle(12, 12, 2.2)],
  fist: ['M3 8h4v7H3ZM8 5h4v10H8ZM13 5h4v10h-4ZM18 7h3.500v8H18Z', 'M3 16h18.500v2L17 22H7l-4-4Z'],
  flame: ['M12 1c1 5 8 7.500 8 14 0 4.500-3.500 8-8 8s-8-3.500-8-8c0-3 1.500-5.500 3.500-7 0 2 .5 3 2 4C9 8 10 4 12 1Zm0 12c-1 2.500-3.500 3.500-3.500 6a3.500 3.500 0 0 0 7 0c0-2.500-2.500-3.500-3.500-6Z'],
  glass: ['M4 2h16l-2 10-4.500 2.500V20H18v2.500H6V20h4.500v-5.500L6 12Zm3 2l.5 3h9L17 4Z'],
  glove: ['M6 22v-7L2.500 10 5 8.500l3 3V3h2.500v7h1V1.500H14V10h1V3h2.500v8h1V6H21v10l-3 6Z', 'M7 23h11v1H7Z'],
  hand: ['M7 23l-5-9 2.500-1.500L7 15V4h3v8h.500V1.500h3V12h.500V3h3v10h.500V6h3v11l-3 6Z'],
  hook: ['M13 1h3v4h-3ZM13 6h3v10a7 7 0 0 1-14 0v-3l5 4-2 .5a4 4 0 0 0 8-.5Z', circle(19, 4, 2)],
  key: [circle(7.5, 8, 6.5) + circle(7.5, 8, 2.5), 'M11 13.500l2.500-2.500L23 20.500V23h-4v-2.500h-2.500V18H14Z'],
  knife: ['M22 1v4L12 16l-4-4L18 1Z', 'M5.500 11.500l7 7-2 2L9 19l-4 4-4-4 4-4-1.500-1.500Z'],
  mask: ['M2 6c4-2 6.500-.5 10-.5S18 4 22 6c0 7-2 12-6 12-2 0-2.500-3-4-3s-2 3-4 3c-4 0-6-5-6-12Zm3.500 4l1 3 4-1-.5-2.500Zm13 0L14 9.500 13.500 12l4 1Z'],
  mirror: [circle(12, 9, 8.5) + circle(12, 9, 6), 'M11 6.500l1-1.500 3.500 4-1 1.500ZM8 9l1-1.500 3.500 4-1 1.500ZM10.500 18h3v5h-3Z'],
  moon: ['M15 1.500C9 3 7 8 8.500 13s6 7.500 13 5.500c-2 3-5 5-9 5C6.500 23.500 2 19 2 13 2 6 8 1 15 1.500Z', 'M18 5l1 2.500 2.500 1-2.500 1L18 12l-1-2.500-2.500-1 2.500-1Z'],
  needle: ['M21 1l2 2-12.500 13L8 13.500Zm-3 3v2h2V4Z', 'M7 14.500L9.500 17 1 23Z', 'M20 6c3 4 1 9-4 9v-2c3.500 0 4.500-3.500 2.500-6Z'],
  pocket: ['M3 3h18v11c0 5-5 8-9 9-4-1-9-4-9-9Zm3 3v1.500h12V6Z', 'M12 9l3.500 4.500L12 18l-3.500-4.500Z'],
  record: [circle(12, 12, 11) + circle(12, 12, 4.5), circle(12, 12, 2.6) + circle(12, 12, 1)],
  shell: ['M6 2h12v13H6Zm2.500 2v9H10V4Zm5 0v9H15V4Z', 'M5 16h14v3H5ZM6 20h12v3H6Z'],
  shoe: ['M2 8h7l3 4 9 3c1.500.5 2 1.500 2 3H2Zm8 5l1.500 2 1.500-1.500ZM13 14l1.500 2 1.500-1.500Z', 'M2 19h21v3H14l-1-1.500h-2L10 22H2Z'],
  skull: ['M12 1C6 1 2 5 2 10.500c0 3 1.500 5 4 6.500v4h2.500v-2h2v3h3v-3h2v2H18v-4c2.500-1.500 4-3.500 4-6.500C22 5 18 1 12 1ZM7.500 8.500a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400Zm9 0a2.700 2.700 0 1 0 0 5.400 2.700 2.700 0 0 0 0-5.400ZM12 13l-1.500 3h3Z'],
  wall: ['M2 4h9v4.500H2ZM13 4h9v4.500h-9ZM2 10h4v4.500H2ZM8 10h9v4.500H8ZM19 10h3v4.500h-3ZM2 16h9v4.500H2ZM13 16h9v4.500h-9Z'],
  watch: [circle(12, 14, 9) + circle(12, 14, 6.5), 'M11 1h2v3h-2ZM9 2.500h6V4H9Z', 'M11.200 9h1.600v4.500l3 2-1 1.400-3.600-2.400Z'],
  // Court cards.
  king: ['M3 8l4.500 4L10.500 7h-2V4.500h2V2h3v2.500h2V7h-2l3 5L21 8l-2 11H5Z', 'M5 20.500h14V23H5Z'],
  queen: [circle(12, 4.2, 2.6), circle(3.8, 7.5, 2.2), circle(20.2, 7.5, 2.2), 'M3 11l4.500 3.500L12 8l4.500 6.500L21 11l-2.500 8h-13Z', 'M5.500 20.500h13V23h-13Z'],
  jack: ['M3 17c0-5 3.500-9 8.500-9s8.500 3 9.500 9Z', 'M2 18.500h20V22H2Z', 'M13 7.500C14 3.500 18 1 22 1c-1 4-3 7-7 8Z'],
  // Map and chrome.
  fight: ['M3 2l11 11-2 2L2 5V2ZM21 2v3L12 14l-2-2L19 2Z', 'M5 14l5 5-1.500 1.500-1.500-1.500-3 4-3-3 4-3L3.500 15.500ZM19 14l1.500 1.500L19 17l4 3-3 3-3-4-1.500 1.500L14 19Z'],
  elite: ['M1 1c0 5 2 8 5 8l-1 3C1 11 0 6 1 1ZM23 1c0 5-2 8-5 8l1 3c4-1 5-6 4-11Z', 'M12 5c-4 0-7 3-7 7 0 2.500 1 4 3 5v5h2.500v-2h3v2H16v-5c2-1 3-2.500 3-5 0-4-3-7-7-7Zm-4.500 6l4 1.500-1 2.500-2.500-.5Zm9 0l-.500 3.500-2.500.5-1-2.500Z'],
  shop: ['M8 2h8l-2 4h-4ZM10 7.500h4c5 3 7 7 7 10.500 0 3-2 5-5 5H8c-3 0-5-2-5-5 0-3.500 2-7.500 7-10.500Zm2 3.500l-3 4.500 3 4.500 3-4.500Z'],
  rest: ['M12 1c2 3 4 4.500 4 7a4 4 0 0 1-8 0c0-2.500 2-4 4-7Zm0 6l-1.500 2a1.500 1.500 0 0 0 3 0Z', 'M9 13h6v8H9ZM4 21.500h16V23H4ZM15 14h2v4l-2-1Z'],
  event: ['M6 8c0-4.500 2.500-7 6-7s6.500 2.500 6.500 6c0 5-5 5-5 9h-3c0-5.500 4.500-6 4.500-9 0-1.800-1.200-3-3-3S9.200 5.500 9 8Zm4 11h4v4h-4Z'],
  treasure: ['M2 10c0-5 3-7 6-7h8c3 0 6 2 6 7Z', 'M2 11.500h8v4h4v-4h8V22H2Zm9.200 0v2.500h1.600v-2.500Z'],
  boss: ['M2 5l5.500 4.500L12 2l4.500 7.500L22 5l-2 9H4Z', 'M5 15.500h14V18c-1 1-2 1.500-3 2v3h-2v-2h-1v2h-2v-2h-1v2H8v-3c-1-.5-2-1-3-2Zm4 1v2h2v-1Zm6 0l-2 1v1h2Z'],
  pause: ['M5 3h5v18H5ZM14 3h5v18h-5Z'],
  lock: ['M6 10V7a6 6 0 0 1 12 0v3h2v13H4V10Zm3 0h6V7a3 3 0 0 0-6 0Zm3 3.500a2.200 2.200 0 0 0-1.200 4V20h2.400v-2.500a2.200 2.200 0 0 0-1.200-4Z'],
  heart: SUIT_PATHS.H,
  dash: ['M9 3l9 9-9 9v-5l4-4-4-4Z', 'M2 6l6 6-6 6v-4l2-2-2-2Z'],
  star: ['M12 1l3 7.500 8 .5-6.200 5 2 8L12 17.500 5.200 22l2-8L1 9l8-.5Z'],
  token: ['M12 2l10 10-10 10L2 12Zm0 5l-5 5 5 5 5-5Z'],
  back: ['M11 3v5h11v8H11v5L2 12Z'],
  gear: ['M10 1h4l.5 3 2.200 1 2.600-1.800 2.800 2.800L20.300 8.500l1 2.200 2.700.5v4l-3 .5-1 2.200 1.800 2.600-2.800 2.800-2.500-1.800-2 1-.5 2.500h-4l-.5-3-2.200-1-2.600 1.800-2.800-2.800L3.700 17l-1-2.200L0 14.300v-4l3-.5 1-2.200-1.800-2.600L5 2.200 7.500 4l2-1Zm2 7.500a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z'],
};

function Svg({ paths, class: cls, title }: { paths: readonly string[]; class?: string; title?: string }) {
  return (
    <svg viewBox="0 0 24 24" class={cls ? `icon ${cls}` : 'icon'} fill-rule="evenodd" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      {paths.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}

export function SuitIcon({ suit, class: cls }: { suit: Suit; class?: string }) {
  return <Svg paths={SUIT_PATHS[suit]} class={`suit suit-${suit}${cls ? ` ${cls}` : ''}`} title={SUIT_NAME[suit]} />;
}

export function Icon({ name, class: cls, title }: { name: string; class?: string; title?: string }) {
  return <Svg paths={ICONS[name] ?? ICONS['token']!} class={cls} title={title} />;
}

const FALLBACK: Record<Rarity, string> = { common: 'token', uncommon: 'star', rare: 'crown' };

export function ViceIcon({ icon, rarity, class: cls }: { icon: string; rarity: Rarity; class?: string }) {
  const paths = icon === 'S' || icon === 'H' || icon === 'D' || icon === 'C' ? SUIT_PATHS[icon] : ICONS[icon] ?? ICONS[FALLBACK[rarity]]!;
  return <Svg paths={paths} class={cls} />;
}

export function NodeIcon({ kind, class: cls }: { kind: NodeKind; class?: string }) {
  return <Svg paths={ICONS[kind]!} class={cls} />;
}
