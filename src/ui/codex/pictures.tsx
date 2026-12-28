// A small picture for an entry, from what the game itself shows: so a word can be matched to what was seen.
// Only ever drawn for a known entry, and all of it is decoration: the name beside it says what it is.
import type { ComponentChildren } from 'preact';
import { sidearmById } from '../../run/sidearms';
import { viceById } from '../../run/vices';
import type { Card, CharacterId, Foil, HandType, NodeKind, Rank, SidearmId, Suit } from '../../shared/types';
import { CardFace } from '../card';
import { Icon, NodeIcon, SuitIcon, ViceIcon } from '../icons';
import { EnemyArt, PowerSign } from './art';

const EXAMPLES: Record<HandType, string> = {
  high: 'AS', pair: 'KH KS', twoPair: 'JC JD 4S 4H', three: '9S 9H 9C', straight: '5S 6H 7C 8D 9S',
  flush: '2H 6H 9H JH KH', fullHouse: 'QS QH QD 3C 3S', four: '7S 7H 7C 7D', straightFlush: '5C 6C 7C 8C 9C',
  royal: 'TS JS QS KS AS', five: 'AS AH AD AC AS',
};
export const HAND_OF: Record<string, HandType> = {
  'high-card': 'high', pair: 'pair', 'two-pair': 'twoPair', 'three-of-a-kind': 'three', straight: 'straight', flush: 'flush',
  'full-house': 'fullHouse', 'four-of-a-kind': 'four', 'straight-flush': 'straightFlush', 'royal-flush': 'royal', 'five-of-a-kind': 'five',
};
const FACES: Record<string, Rank> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
const example = (hand: HandType): Card[] =>
  EXAMPLES[hand].split(' ').map((s, id) => ({ id, rank: FACES[s[0]!] ?? (Number(s[0]) as Rank), suit: s[1] as Suit, foil: null }));

/** A hand laid out in cards. */
export const Cards = ({ hand }: { hand: HandType }) => (
  <span class="codex-cards" aria-hidden="true">{example(hand).map((c) => <CardFace key={c.id} card={c} />)}</span>
);

const SUITS: Record<string, Suit> = { spades: 'S', hearts: 'H', diamonds: 'D', clubs: 'C' };
const FOILS = new Set(['gilded', 'loaded', 'lead', 'wild', 'glass', 'ghost']);
const ROOMS: Record<string, NodeKind> = { fight: 'fight', elite: 'elite', shop: 'shop', rest: 'rest', event: 'event', treasure: 'treasure', boss: 'boss' };
const EMBLEM: Record<CharacterId, string> = { gunslinger: 'bullet', counter: 'eye', widow: 'heart', cheat: 'mask', undertaker: 'skull', heiress: 'coin' };
const POWERS = new Set(['swift', 'armoured', 'splitting', 'vampiric', 'volatile']);
/** Everything else, by the icon the game already has for it, or the nearest. */
const ICONS: Record<string, string> = {
  time: 'watch', 'game-time': 'watch', dash: 'dash', play: 'cards', 'pick-best': 'star', sidearm: 'bullet', run: 'door', seed: 'key',
  hand: 'hand', deck: 'cards', draw: 'cards', discard: 'knife', scoring: 'star', 'remove-card': 'flame',
  burn: 'flame', preview: 'eye', 'hand-level': 'star', 'high-card-repeat': 'card', 'hand-kind': 'cards', foil: 'card',
  gold: 'coin', health: 'heart', 'heart-pickup': 'heart', vice: 'token', trick: 'card', rarity: 'crown', reroll: 'dice',
  act: 'door', staff: 'skull', 'last-orders': 'glass', 'house-rule': 'record',
  markers: 'token', parlour: 'chair', 'story-debt': 'hook', contracts: 'needle', unlock: 'lock', perks: 'key', bar: 'bottle',
  gunsmith: 'bullet', 'character-level': 'star', 'side-grade': 'mirror', 'alt-deck': 'cards', stake: 'anchor', daily: 'moon',
  weekly: 'watch', 'house-law': 'record', stairs: 'door', endless: 'anchor',
};

const Drawn = ({ children }: { children: ComponentChildren }) => (
  <svg class="codex-art" viewBox="-12 -12 24 24" aria-hidden="true" focusable="false">{children}</svg>
);
const RING = 'M0 -9a9 9 0 1 0 0 18a9 9 0 1 0 0 -18';

/** Marks on the floor of a fight, drawn the way they look there. */
const FLOOR: Record<string, ComponentChildren> = {
  wave: <path d={RING} fill="#e0322b" fill-opacity=".2" stroke="#ff6f63" stroke-width="2.2" stroke-dasharray="4 3" />,
  'own-ring': <ellipse rx="10" ry="6" fill="none" stroke="#efe6d2" stroke-width="2.4" stroke-dasharray="1.6 2.4" />,
  warning: <><path d="M-10 7L10 -7" stroke="#e0322b" stroke-width="5" stroke-opacity=".45" /><path d="M-10 7L10 -7" stroke="#ff6f63" stroke-width="1.6" /></>,
  cover: <>{[6, 1, -4].map((y) => <g key={y}><ellipse cy={y} rx="9" ry="4" fill="#b0201a" stroke="#efe6d2" stroke-width="1.2" /><ellipse cy={y} rx="4" ry="1.6" fill="#efe6d2" /></g>)}</>,
  hold: <><circle r="9" fill="#e8b23a" fill-opacity=".25" stroke="#e8b23a" stroke-width="2" /><circle r="4.5" fill="none" stroke="#e8b23a" stroke-width="1" /></>,
  hunt: <><path d="M-7 -9L0 -2L7 -9" fill="none" stroke="#e8b23a" stroke-width="3.5" /><circle cy="5" r="5.5" fill="#efe6d2" stroke="#e8b23a" stroke-width="2" /></>,
  'debt-room': <path d={RING} fill="none" stroke="#e8b23a" stroke-width="3" stroke-dasharray="3 1.7" />,
};

export function Picture({ id }: { id: string }) {
  const [kind, rest] = id.includes(':') ? (id.split(':') as [string, string]) : ['', id];
  let body: ComponentChildren;
  if (kind === 'foe') body = <EnemyArt kind={rest} />;
  else if (kind === 'vice') {
    const v = viceById(rest);
    body = v ? <ViceIcon icon={v.icon} rarity={v.rarity} /> : <Icon name="token" />;
  } else if (kind === 'gun') body = <Icon name={sidearmById(rest as SidearmId).icon} />;
  else if (kind === 'char') body = <Icon name={EMBLEM[rest as CharacterId]} />;
  else if (POWERS.has(id)) body = <PowerSign power={id} />;
  else if (id === 'shield') body = <EnemyArt kind="shill" />;
  else if (HAND_OF[id]) body = <span class="codex-mini">{example(HAND_OF[id]!).slice(0, 2).map((c) => <CardFace key={c.id} card={c} />)}</span>;
  else if (SUITS[id]) body = <SuitIcon suit={SUITS[id]!} />;
  else if (FOILS.has(id)) body = <CardFace card={{ id: 0, rank: 12, suit: 'S', foil: id as Foil }} />;
  else if (ROOMS[id]) body = <NodeIcon kind={ROOMS[id]!} />;
  else if (id === 'marked-door' || id === 'ace-prize') body = <span class="codex-mini"><CardFace card={{ id: 0, rank: 14, suit: 'H', foil: null }} /></span>;
  else if (FLOOR[id]) body = <Drawn>{FLOOR[id]}</Drawn>;
  else if (id === 'chips') body = <span class="codex-box chips">32</span>;
  else if (id === 'mult') body = <span class="codex-box mult">×2</span>;
  else if (id === 'damage' || id === 'each-hit' || id === 'crit') body = <span class="codex-box dmg">64{id === 'crit' ? '!' : ''}</span>;
  else if (id === 'blood') body = <span class="codex-blood"><i /></span>;
  else body = <Icon name={ICONS[id] ?? 'token'} />;
  return <span class={`codex-pic p-${id.replace(':', '-')}`} aria-hidden="true">{body}</span>;
}
