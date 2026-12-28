// What a player does and reads inside a fight. Every number comes from the game's own tables or the current run.
import { MIN_DECK } from '../run/shop';
import { playerStats } from '../run/stats';
import type { HandType, PlayerStats, Suit } from '../shared/types';
import { BASE_STATS, TUNING } from '../sim/config';
import { HAND_SPECS, HOLE_BITES, hitOf, SWEEPS } from '../sim/hands';
import type { Ctx, Entry } from './types';

export const stats = (c: Ctx): PlayerStats => (c.run ? playerStats(c.run) : BASE_STATS);
export const pct = (x: number): string => `${Math.round(x * 100)}%`;
export const num = (x: number): string => String(Math.round(x * 10) / 10);

const S = TUNING.score;
const A = TUNING.attack;

/** What a thrown hand does, in a few words. The preview bar and the hand list print these. */
export const HAND_DOES: Record<HandType, string> = {
  high: 'one thrown card',
  pair: '2 cards that seek enemies',
  twoPair: '4 cards that bounce between enemies',
  three: 'a shotgun cone',
  straight: 'a beam through everything',
  flush: 'a blast around you, clears shots',
  fullHouse: 'drops a turret',
  four: '4 meteors',
  straightFlush: 'a sweeping beam',
  royal: 'hits everything on screen',
  five: 'a black hole that pulls enemies in',
};

/** What a scoring card's suit does, beside its symbol: in the fight, and in the Codex's hand list. */
export const SUIT_WORDS: Record<Suit, string> = { S: 'Spades crit', H: 'Hearts fill Blood', D: 'Diamonds pay gold', C: 'Clubs burn' };
export const SUIT_GIVES: Record<Suit, string> = {
  S: `+${pct(S.spadeCrit)} crit chance`,
  H: `+${S.heartBlood} Blood; at ${TUNING.blood.perHeal} it heals 1`,
  D: `+${S.diamondGold} gold`,
  C: 'Burns, and reaches further',
};

const BASICS: Entry[] = [
  {
    id: 'time', name: 'Time and standing still', group: 'start', known: 'start',
    short: 'Time moves when you move. Stand still and the room nearly stops, so you can think.',
    long: (c) => `While you stand still the room runs at ${pct(stats(c).idleTime)} of full speed. It runs at full speed while you move or [dash], and for a moment after you play a hand. Enemies, their shots and your new cards all go by this [game-time|game time].`,
    see: ['game-time', 'draw', 'dash'],
  },
  {
    id: 'game-time', name: 'Game time', group: 'start', known: 'start', words: ['game time', 'world time', 'world second'],
    short: 'Time inside the room. It crawls while you stand still, and waits crawl with it.',
    long: (c) => `Anything counted in game time waits for the room, not for your clock. Standing still, 1 second of game time takes about ${Math.round(1 / stats(c).idleTime)} real seconds.`,
    see: ['time'],
  },
  {
    id: 'dash', name: 'Dash', group: 'start', known: 'start', words: ['dash', 'dashes', 'dashing'],
    short: 'A quick jump that nothing can hurt you during. Use it to get through shots.',
    long: (c) => `You have ${stats(c).dashCharges}. Each used dash comes back after ${num(stats(c).dashRecharge)} seconds of [game-time|game time]. Time runs at full speed while you dash.`,
  },
  {
    id: 'play', name: 'Playing a hand', group: 'start', known: 'start',
    short: 'Pick up to 5 cards and play them. Better poker hands make stronger attacks.',
    long: `You can play at any moment, even a single card. The cards attack as the best poker hand among them. No new card arrives for ${num(TUNING.hand.playPause)} second of [game-time|game time] afterwards, so many tiny hands get you fewer cards than one big one.`,
    see: ['scoring', 'preview'],
  },
  {
    id: 'pick-best', name: 'Best hand button', group: 'start', known: 'start',
    short: 'Picks the cards that would do the most damage. You still choose when to play them.',
    long: 'It looks at every set of 1 to 5 cards you hold and counts the [crit] chance too. It works from the cards you hold right now.',
  },
  {
    id: 'sidearm', name: 'Sidearm (your gun)', group: 'start', known: 'start', words: ['sidearm', 'auto gun'],
    short: 'Your gun. It shoots the nearest enemy by itself, so you only steer, dash and play cards.',
    long: 'It fires only as [game-time|game time] passes. Its shots are small: cards hit far harder.',
  },
  {
    id: 'run', name: 'Run', group: 'start', known: 'start',
    short: 'One attempt: from your first room until you die, win or give up.',
  },
  {
    id: 'seed', name: 'Seed', group: 'start', known: 'start', words: ['seed'],
    short: 'A code that fixes the map and the card order. Type one in to play that run again.',
    long: 'Two players with the same seed and the same character are dealt the same map and the same cards.',
  },
];

const CARDS: Entry[] = [
  {
    id: 'hand', name: 'Your cards', group: 'cards', known: 'start',
    short: 'The cards you hold. Pick from them to attack; new ones arrive while you move.',
    long: (c) => `You hold up to ${stats(c).handSize} cards. Cards drawn as a bonus can take you to ${TUNING.hand.max}, never more.`,
    see: ['draw', 'discard', 'deck'],
  },
  {
    id: 'deck', name: 'Deck', group: 'cards', known: 'start',
    short: 'All your cards for this run. When it runs out, used cards are shuffled back in.',
    long: `Rewards and the shop add cards. You can also remove them, down to ${MIN_DECK}. Fewer cards means your good ones come round more often.`,
    see: ['remove-card'],
  },
  {
    id: 'draw', name: 'Drawing cards', group: 'cards', known: 'start',
    short: (c) => `A new card arrives about every ${num(stats(c).drawInterval)} seconds of game time, until you are full.`,
    long: 'Stand still and new cards almost stop. Keep moving to get them.',
    see: ['game-time'],
  },
  {
    id: 'discard', name: 'Discard', group: 'cards', known: 'start', words: ['discard', 'discards'],
    short: 'Throws away picked cards to make room for new ones. You only get a few per room.',
    long: (c) => `You start each room with ${stats(c).discards}. One discard can throw away 1 to 5 cards, so throw several at once. You get 1 back for every ${TUNING.hand.killsPerDiscard} enemies you kill. New cards arrive as you move.`,
    see: ['draw'],
  },
  {
    id: 'scoring', name: 'Scoring cards', group: 'cards', known: 'start', words: ['scoring', 'scores', 'scored'],
    short: 'A card that is part of the poker hand. Only these add their [chips], suit and foil.',
    long: 'Play a Pair with three other cards and only the two paired cards score. The other three are used up and add nothing. With High Card only your highest card scores.',
    see: ['chips', 'foil'],
  },
  {
    id: 'remove-card', name: 'Removing cards', group: 'cards', known: 'start', words: ['remove a card', 'burn a card'],
    short: 'Removing a weak card for good means your good cards come round more often.',
    long: `Shops and rest rooms can do it. Your deck cannot go below ${MIN_DECK} cards.`,
    see: ['deck'],
  },
];

const example = (): string => {
  const p = HAND_SPECS.pair;
  const chips = p.chips + 20;
  return `A Pair of Kings has ${p.chips} chips from the Pair and 10 from each King: ${chips}. Its mult is ${p.mult}. ${chips} x ${p.mult} = ${chips * p.mult} damage, and each of its 2 hits does ${hitOf(chips, p.mult, p.share, 1)}.`;
};

const DAMAGE: Entry[] = [
  {
    id: 'chips', name: 'Chips', group: 'damage', known: 'start', tone: 'chips', words: ['chips'],
    short: 'Your hand’s base damage. Your scoring cards add more, then [mult] multiplies it.',
    long: 'Each kind of poker hand starts with some chips. Each scoring card adds its value: an Ace adds 11; Jack, Queen and King add 10; other cards add their number.',
    see: ['mult', 'damage', 'scoring'],
  },
  {
    id: 'mult', name: 'Mult', group: 'damage', known: 'start', tone: 'mult', words: ['mult'],
    short: 'The second damage number. [chips|Chips] are multiplied by it, so +1 mult adds a lot.',
    long: () => `Each kind of poker hand has its own mult. Vices and some foils add to it, and "x2 mult" doubles it. ${example()}`,
    see: ['chips', 'damage'],
  },
  {
    id: 'damage', name: 'Damage', group: 'damage', known: 'start',
    short: 'Chips times [mult]: how strong your played hand is, before it splits into hits.',
    long: () => `${example()} Some [vice|vices] raise all damage on top of this.`,
    see: ['each-hit', 'crit'],
  },
  {
    id: 'each-hit', name: 'Each hit', group: 'damage', known: 'start', words: ['each hit'],
    short: 'An attack can hit several times. Each hit does only a part of its full [damage].',
    long: () => `A Pair throws 2 cards and each does ${pct(HAND_SPECS.pair.share)}. The "each hit" number beside your cards is what one hit takes from an enemy. Some enemies are protected and lose less.`,
    see: ['preview'],
  },
  {
    id: 'crit', name: 'Crit', group: 'damage', known: 'start', words: ['crit', 'crits'],
    short: 'A lucky hit for double damage. Scoring [spades|Spades] make it more likely.',
    long: (c) => `Every hit has a ${pct(S.baseCrit)} chance, and each scoring Spade adds ${pct(S.spadeCrit)}. A crit does ${num(stats(c).critMult)} times the damage.`,
    see: ['spades'],
  },
  {
    id: 'burn', name: 'Burn', group: 'damage', known: 'start', words: ['burn', 'burns'],
    short: 'Fire on an enemy that keeps hurting it for a few seconds. Scoring [clubs|Clubs] start it.',
    long: `A burning enemy loses a further ${pct(TUNING.damage.burnFraction)} of the hit over ${TUNING.damage.burnTime} seconds of [game-time|game time]. "Burn a card" at a rest is something else: it removes the card.`,
    see: ['clubs'],
  },
  {
    id: 'preview', name: 'The attack bar', group: 'damage', known: 'start',
    short: 'Above your cards: what playing the picked cards would do, before you play them.',
    long: 'It reads chips x mult, then the part each hit does, then the damage of one hit. Its attack aims itself at the nearest enemy unless you aim.',
    see: ['chips', 'mult', 'each-hit'],
  },
  {
    id: 'hand-level', name: 'Level of a poker hand', group: 'damage', known: 'start', words: ['hand level'],
    short: 'Each level makes one kind of poker hand hit harder for the rest of the run.',
    long: () => `A [trick] adds a level. For a Pair one level adds ${HAND_SPECS.pair.levelChips} chips and ${HAND_SPECS.pair.levelMult} mult. "Lv 2" beside your cards means that hand is at level 2.`,
    see: ['trick'],
  },
  {
    id: 'high-card-repeat', name: 'High Card twice in a row', group: 'damage', known: 'met', words: ['high card again'],
    shroud: 'Something that changes as you climb.', act: 2,
    short: `From act ${S.repeatFromAct}, a High Card straight after a High Card does ${pct(S.repeatHigh)} damage.`,
    see: ['high-card'],
  },
];

interface HandText { id: string; type: HandType; does: string; more?: string; /** Its attack is kept until thrown. */ hidden?: boolean }

const HANDS_TEXT: HandText[] = [
  { id: 'high-card', type: 'high', does: 'One thrown card. It can go through 1 enemy and hit a second.' },
  { id: 'pair', type: 'pair', does: '2 cards that steer themselves at enemies.' },
  { id: 'two-pair', type: 'twoPair', does: '4 cards that bounce from enemy to enemy.' },
  { id: 'three-of-a-kind', type: 'three', does: `A wide spray of ${A.three.pellets} small shots. Strongest up close.` },
  { id: 'straight', type: 'straight', does: 'A beam across the whole room that goes through everything.' },
  { id: 'flush', type: 'flush', does: 'A blast all round you. It also wipes out enemy shots it reaches.' },
  { id: 'full-house', type: 'fullHouse', does: `Leaves a small gun on the floor that fires ${HAND_SPECS.fullHouse.hits} times over ${A.fullHouse.dur} seconds.` },
  { id: 'four-of-a-kind', type: 'four', does: `${A.four.count} falling rocks land where you aim.` },
  { id: 'straight-flush', type: 'straightFlush', does: `A beam that circles you ${SWEEPS} times.`, hidden: true },
  { id: 'royal-flush', type: 'royal', does: 'Hits every enemy at once and wipes out their shots.', hidden: true },
  { id: 'five-of-a-kind', type: 'five', does: `A black hole drags enemies in, bites ${HOLE_BITES} times, then bursts.`, more: 'Only possible with repeated or Wild cards in your deck.' },
];

const HANDS: Entry[] = HANDS_TEXT.map(({ id, type, does, more, hidden }): Entry => {
  const spec = HAND_SPECS[type];
  const share = `Each hit does ${pct(spec.share)} of chips x mult.`;
  const unknown = (c: Ctx): boolean => !!hidden && !c.met.has(id);
  return {
    id, name: spec.name, group: 'hands', known: type === 'five' ? 'met' : 'start', words: [spec.name.toLowerCase()],
    short: (c) => (unknown(c) ? 'A very rare poker hand. Play one to learn what its attack does.' : does),
    long: (c) => {
      if (unknown(c)) return `It starts with ${spec.chips} chips and ${spec.mult} mult.`;
      const level = c.run?.handLevels[type] ?? 1;
      return `${share} It starts with ${spec.chips} chips and ${spec.mult} mult, plus your scoring cards. Each level adds ${spec.levelChips} chips and ${spec.levelMult} mult.${level > 1 ? ` Yours is level ${level}.` : ''}${more ? ` ${more}` : ''}`;
    },
    see: ['each-hit', 'hand-level'],
  };
});

const FOIL_SHROUD = 'A kind of printed band. They turn up on cards you are offered.';

const SUITS: Entry[] = [
  {
    id: 'spades', name: 'Spades', group: 'suits', known: 'start', words: ['spades', 'spade'],
    short: `Each scoring Spade adds ${pct(S.spadeCrit)} to your chance of a double-damage [crit].`,
    see: ['crit'],
  },
  {
    id: 'hearts', name: 'Hearts', group: 'suits', known: 'start', words: ['hearts'],
    short: `Each scoring Heart adds ${S.heartBlood} [blood|Blood]. Enough Blood heals you.`,
    long: 'Hearts is one of the four suits of cards. Your health is drawn as hearts too.',
    see: ['blood', 'health'],
  },
  {
    id: 'diamonds', name: 'Diamonds', group: 'suits', known: 'start', words: ['diamonds', 'diamond'],
    short: `Each scoring Diamond pays you ${S.diamondGold} gold.`,
    see: ['gold'],
  },
  {
    id: 'clubs', name: 'Clubs', group: 'suits', known: 'start', words: ['clubs'],
    short: 'Scoring Clubs set enemies on fire, push them harder and make the attack wider.',
    long: `Each one adds ${pct(S.clubArea)} to the size of blasts and beams. Their extra damage comes from the fire.`,
    see: ['burn'],
  },
  {
    id: 'foil', name: 'Foil', group: 'suits', known: 'start', words: ['foil'],
    short: 'A printed band on a card: a bonus that works each time the card scores.',
    long: 'A card has one band at most. Rewards, shops and rest rooms offer them.',
    see: ['scoring'],
  },
  {
    id: 'gilded', name: 'Gilded foil (GILD)', group: 'suits', known: 'met', shroud: FOIL_SHROUD, words: ['gilded'],
    short: `A foil band. The card pays ${S.gildedGold} [gold] each time it scores.`, see: ['foil', 'gold'],
  },
  {
    id: 'loaded', name: 'Loaded foil (LOAD)', group: 'suits', known: 'met', shroud: FOIL_SHROUD, words: ['loaded'],
    short: `A foil band. The card adds ${S.loadedMult} [mult] each time it scores.`, see: ['foil', 'mult'],
  },
  {
    id: 'lead', name: 'Lead foil (LEAD)', group: 'suits', known: 'met', shroud: FOIL_SHROUD,
    short: `A foil band. The card adds ${S.leadChips} [chips] each time it scores.`, see: ['foil', 'chips'],
  },
  {
    id: 'wild', name: 'Wild foil (WILD)', group: 'suits', known: 'met', shroud: FOIL_SHROUD, words: ['wild'],
    short: 'A foil band. The card counts as every suit at once.',
    long: 'It helps make a Flush, and a scoring Wild card gives all four suit bonuses.', see: ['foil'],
  },
  {
    id: 'glass', name: 'Glass foil', group: 'suits', known: 'met', words: ['glass'],
    short: `A foil band. Multiplies [mult] by ${S.glassMult} when the card scores, but it may break.`,
    long: `Each time it scores there is a 1 in ${Math.round(1 / S.glassShatter)} chance the card shatters and leaves your deck for good.`, see: ['foil'],
  },
  {
    id: 'ghost', name: 'Ghost foil', group: 'suits', known: 'met', words: ['ghost'],
    short: `A foil band. The card comes back to you ${TUNING.hand.ghostReturn} second after you play it.`, see: ['foil'],
  },
];

const HEALTH: Entry[] = [
  {
    id: 'health', name: 'Health', group: 'health', known: 'start', words: ['health'],
    short: 'The hits you can take, shown as hearts. At 0 the run is over.',
    long: 'An enemy that touches you or a shot that hits you takes 1. For a moment afterwards nothing can hurt you again.',
    see: ['blood'],
  },
  {
    id: 'blood', name: 'Blood', group: 'health', known: 'start', tone: 'blood', words: ['blood'],
    short: `A red bar that scoring [hearts|Hearts] fill. At ${TUNING.blood.perHeal} it heals 1 health.`,
    long: `If your health is already full, the bar waits at ${TUNING.blood.perHeal} and heals you as soon as you are hurt. Blood stays with you from room to room.`,
    see: ['hearts', 'health'],
  },
  {
    id: 'gold', name: 'Gold', group: 'health', known: 'start', tone: 'gold', words: ['gold'],
    short: 'Money you spend in shops during a run.',
    long: 'Enemies drop coins, rooms pay when you clear them, and scoring Diamonds pay too. Gold you have not spent is gone when the run ends.',
    see: ['shop', 'diamonds'],
  },
  {
    id: 'heart-pickup', name: 'Heart on the floor', group: 'health', known: 'met', shroud: 'Something a tough enemy may leave behind.',
    short: `Walk over it to heal ${TUNING.pickup.heartHeal} health. [elite|Elite] enemies sometimes drop one.`,
    see: ['elite'],
  },
];

export const PLAY: readonly Entry[] = [...BASICS, ...CARDS, ...DAMAGE, ...HANDS, ...SUITS, ...HEALTH];
