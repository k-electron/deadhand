// Which line a screen between fights would give a newcomer, best first. Pure.
export type ScreenAt = 'map' | 'reward' | 'shop' | 'rest' | 'event' | 'end';

export interface ScreenFacts {
  act: number;
  /** Rooms of this run already won. */
  cleared: number;
  hp: number;
  maxHp: number;
  /** An elite is one step away on the map. */
  eliteNext: boolean;
  restNext: boolean;
  foilOffered: boolean;
  /** Something in the shop is affordable. */
  canBuy: boolean;
  lost: boolean;
}

/** Real seconds before the line is drawn: whoever decides quicker than this did not need it. */
export const AFTER: Record<ScreenAt, number> = { map: 1.5, reward: 2.5, shop: 2, rest: 2.5, event: 3, end: 1.2 };

export function screenKeys(at: ScreenAt, f: ScreenFacts): string[] {
  if (at === 'end') return f.lost ? ['death'] : [];
  if (f.act > 1) return [];
  switch (at) {
    case 'map':
      return [
        ...(f.restNext && f.hp * 2 <= f.maxHp ? ['map-hurt'] : []),
        ...(f.eliteNext ? ['map-elite'] : []),
      ];
    case 'reward': return [...(f.foilOffered ? ['foil'] : []), ...(f.cleared <= 1 ? ['reward'] : [])];
    case 'shop': return f.canBuy ? ['shop', 'cut', 'foil'].filter((k) => k !== 'foil' || f.foilOffered) : [];
    case 'rest': return [f.hp >= f.maxHp ? 'rest' : 'rest-hurt'];
    case 'event': return ['event'];
  }
}
