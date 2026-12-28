import type { Suit } from '../shared/types';

export const C = {
  ink: 0x140c0e,
  black: 0x080405,
  bone: 0xefe6d2,
  boneDim: 0xc3b69c,
  boneShade: 0x9d8f78,
  white: 0xfff8ea,
  red: 0xe0322b,
  redDark: 0x94201f,
  redDeep: 0x5c1418,
  redLight: 0xf5604a,
  flesh: 0xf39a82,
  gold: 0xe8b23a,
  goldDark: 0x9c6f1f,
  frost: 0xcfe0e2,
} as const;

export const SUIT_COLOR: Record<Suit, number> = { S: 0x8fb7d9, H: 0xe8506a, D: 0xe8b23a, C: 0x6fbf73 };

export const suitColor = (s: Suit | null, fallback: number = C.bone): number => (s ? SUIT_COLOR[s] : fallback);
