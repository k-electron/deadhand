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
  pair: '2 cards that chase enemies',
  twoPair: '4 cards that bounce between enemies',
  three: 'a spray of small shots',
  straight: 'a beam through everything',
  flush: 'a blast around you, clears shots',
  fullHouse: 'leaves a small gun',
  four: '4 falling rocks',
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
    long: (c) => `While you stand still, a wide circle spreads and the colour drains. Everything in the room then moves at ${pct(stats(c).idleTime)} of its normal speed. It moves at full speed while you walk or [dash], and for a moment after you play a hand. Enemies, their shots and your new cards all follow this [game-time|game time].`,
    see: ['game-time', 'draw', 'dash'],
  },
  {
    id: 'game-time', name: 'Game time', group: 'start', known: 'start', words: ['game time', 'world time', 'world second'],
    short: 'The room’s own clock. It runs while you move and almost stops while you stand still.',
    long: (c) => `Some things are counted in seconds of game time. These are seconds on the room’s clock, not yours. While you stand still, 1 of them takes about ${Math.round(1 / stats(c).idleTime)} real seconds.`,
    see: ['time'],
  },
  {
    id: 'dash', name: 'Dash', group: 'start', known: 'start', words: ['dash', 'dashes', 'dashing'],
    short: 'A very fast step. Nothing can hurt you during it, so you can pass through shots.',
    long: (c) => `You have ${stats(c).dashCharges}. A used dash comes back after ${num(stats(c).dashRecharge)} seconds of [game-time|game time]. Time runs at full speed while you dash.`,
  },
  {
    id: 'play', name: 'Playing a hand', group: 'start', known: 'start',
    short: 'Pick 1 to 5 cards and play them to attack. Better poker hands hit harder.',
    long: `To aim on a touch screen, drag from the Play button and let go; drag back to cancel. With a mouse, click the table. A tap on Play attacks the nearest enemy. You can play at any moment, even a single card. The cards attack as the best poker hand among them. After you play, no new card arrives for ${num(TUNING.hand.playPause)} second of [game-time|game time], so many tiny hands get you fewer cards than one big one.`,
    see: ['scoring', 'preview'],
  },
  {
    id: 'pick-best', name: 'Best hand button', group: 'start', known: 'start',
    short: 'A button that picks your strongest cards for you. You still choose when to play.',
    long: 'It looks at every set of 1 to 5 cards you hold and counts the chance of a [crit] too.',
  },
  {
    id: 'sidearm', name: 'Your gun (sidearm)', group: 'start', known: 'start', words: ['sidearm'],
    short: 'The gun you carry. It aims and fires at the nearest enemy by itself as time moves.',
    long: 'You move, dash and play cards; the gun does its own shooting. Its shots are weak: your cards hit far harder.',
  },
  {
    id: 'run', name: 'Run', group: 'start', known: 'start',
    short: 'One game, from your first room until you die, win or give up.',
    long: 'The cards you add, your gold and your vices last for one run. The next run starts fresh.',
  },
  {
    id: 'seed', name: 'Seed', group: 'start', known: 'start', words: ['seed'],
    short: 'A short code for one run’s luck. The same code gives the same map and cards.',
    long: 'You see it when a run ends. Type it in before a new run to get that luck again. Two players with the same seed and character get the same map and the same cards.',
  },
];

const CARDS: Entry[] = [
  {
    id: 'hand', name: 'Your cards', group: 'cards', known: 'start',
    short: 'The cards you hold, at the bottom of the screen. New ones arrive while you move.',
    long: (c) => `You hold up to ${stats(c).handSize} cards, and they are yours alone: play any of them whenever you like. Some bonuses give extra cards, up to ${TUNING.hand.max} in all.`,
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
    short: (c) => `A new card arrives every ${num(stats(c).drawInterval)} seconds or so of game time, until your hand is full.`,
    long: 'Standing still, cards almost stop arriving. Keep moving to get them.',
    see: ['game-time'],
  },
  {
    id: 'discard', name: 'Discard', group: 'cards', known: 'start', words: ['discard', 'discards'],
    short: 'Throw picked cards away so new ones take their place. You get a few per room.',
    long: (c) => `You start each room with ${stats(c).discards} discards. One discard can throw away 1 to 5 cards, so throw several at once. Every ${TUNING.hand.killsPerDiscard} enemies you kill give you 1 back. New cards arrive as you move.`,
    see: ['draw'],
  },
  {
    id: 'scoring', name: 'Scoring cards', group: 'cards', known: 'start', words: ['scoring', 'scores', 'scored'],
    short: 'A card that makes up your poker hand. Only these add [chips], suit and foil.',
    long: 'Play a Pair with three other cards and only the two paired cards score. The other three are used up and add nothing. With High Card only your highest card scores.',
    see: ['chips', 'foil'],
  },
  {
    id: 'remove-card', name: 'Removing cards', group: 'cards', known: 'start', words: ['remove a card', 'burn a card'],
    short: 'Taking a weak card out of your deck for good, so your good cards come more often.',
    long: `Shops and rest rooms offer it. A rest room calls it burning a card. Your deck always keeps at least ${MIN_DECK} cards.`,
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
    short: 'The first number of an attack. Your poker hand gives some; its cards add more.',
    long: 'Chips times [mult] is your damage. Each kind of poker hand starts with its own chips. Each scoring card adds its value: an Ace adds 11; Jack, Queen and King add 10; other cards add their number. The game shows chips in a violet box.',
    see: ['mult', 'damage', 'scoring'],
  },
  {
    id: 'mult', name: 'Mult', group: 'damage', known: 'start', tone: 'mult', words: ['mult'],
    short: 'Multiplies your [chips|chips], so even +1 makes a big difference.',
    long: () => `Short for multiplier: the second number of an attack, shown in a red box. With 32 chips, 2 mult gives 64 damage and 3 mult gives 96. Each kind of poker hand has its own mult. Vices and some foils add to it, and "x2 mult" doubles it. ${example()}`,
    see: ['chips', 'damage'],
  },
  {
    id: 'damage', name: 'Damage', group: 'damage', known: 'start',
    short: 'How much health one hit takes: its part of chips times [mult].',
    long: () => `${example()} Some [vice|vices] raise all damage on top of this.`,
    see: ['each-hit', 'crit'],
  },
  {
    id: 'each-hit', name: 'Each hit', group: 'damage', known: 'start', words: ['each hit'],
    short: 'The part of chips x mult that one hit deals. Each poker hand has its own.',
    long: () => `Hands with many hits usually have a smaller part. A Pair throws 2 cards, and each does ${pct(HAND_SPECS.pair.share)} of chips x mult. The "each hit" number beside your cards is what one hit takes from an enemy. Some enemies are protected and lose less.`,
    see: ['preview'],
  },
  {
    id: 'crit', name: 'Crit', group: 'damage', known: 'start', words: ['crit', 'crits'],
    short: (c) => `A lucky hit that does ${num(stats(c).critMult)} times the damage. Scoring [spades|Spades] make it happen more.`,
    long: (c) => `Short for critical hit. Every hit has a ${pct(S.baseCrit)} chance to be one, and each scoring Spade adds ${pct(S.spadeCrit)}. A crit does ${num(stats(c).critMult)} times the damage.`,
    see: ['spades'],
  },
  {
    id: 'burn', name: 'Burn', group: 'damage', known: 'start', words: ['burn', 'burns'],
    short: 'Fire on an enemy: it keeps losing health for a few seconds. [clubs|Clubs] start it.',
    long: `A burning enemy loses a further ${pct(TUNING.damage.burnFraction)} of the hit over ${TUNING.damage.burnTime} seconds of [game-time|game time]. At a rest room, "Burn a card" means taking a card out of your deck.`,
    see: ['clubs'],
  },
  {
    id: 'preview', name: 'The attack preview', group: 'damage', known: 'start',
    short: 'A line above your cards that shows what the picked cards would do if played.',
    long: 'It reads: chips x mult, then the part each hit does, then the damage of one hit. The attack goes at the nearest enemy unless you aim it. To aim on a touch screen, drag from the Play button and let go. With a mouse, click the table.',
    see: ['chips', 'mult', 'each-hit'],
  },
  {
    id: 'hand-level', name: 'Level of a poker hand', group: 'damage', known: 'start', words: ['hand level'],
    short: 'Each level makes one poker hand, such as Pair, hit harder until the run ends.',
    long: () => `A [trick] adds a level. For a Pair one level adds ${HAND_SPECS.pair.levelChips} chips and ${HAND_SPECS.pair.levelMult} mult. "Lv 2" beside your cards means that hand is at level 2.`,
    see: ['trick'],
  },
  {
    id: 'high-card-repeat', name: 'High Card twice in a row', group: 'damage', known: 'met', words: ['high card again'],
    shroud: 'Something that changes as you climb.', act: 2,
    short: `From act ${S.repeatFromAct}, a second High Card in a row does ${pct(S.repeatHigh)} damage.`,
    long: 'Play any other hand in between and High Card is at full strength again.',
    see: ['high-card'],
  },
];

interface HandText { id: string; type: HandType; does: string; more?: string; /** Its attack is kept until thrown. */ hidden?: boolean }

const HANDS_TEXT: HandText[] = [
  { id: 'high-card', type: 'high', does: 'One card thrown at an enemy. It can pass through that one and hit a second.' },
  { id: 'pair', type: 'pair', does: '2 cards that steer themselves towards enemies.' },
  { id: 'two-pair', type: 'twoPair', does: '4 cards that bounce from one enemy to the next.' },
  { id: 'three-of-a-kind', type: 'three', does: `A wide spray of ${A.three.pellets} small shots. It does most when you are close.` },
  { id: 'straight', type: 'straight', does: 'A long beam across the room. It passes through everything.' },
  { id: 'flush', type: 'flush', does: 'A blast all around you. It also destroys the enemy shots it reaches.' },
  { id: 'full-house', type: 'fullHouse', does: `Puts a small gun on the floor that shoots ${HAND_SPECS.fullHouse.hits} times over ${A.fullHouse.dur} seconds.` },
  { id: 'four-of-a-kind', type: 'four', does: `${A.four.count} big rocks fall where you aim.` },
  { id: 'straight-flush', type: 'straightFlush', does: `A beam that turns ${SWEEPS} full circles around you.`, hidden: true },
  { id: 'royal-flush', type: 'royal', does: 'Hits every enemy at once and destroys their shots.', hidden: true },
  { id: 'five-of-a-kind', type: 'five', does: `A black hole pulls enemies in, hurts them ${HOLE_BITES} times, then explodes.`, more: 'It needs five cards of one rank. From act 2, a rest room can copy a card.' },
];

const KINDS: Entry = {
  id: 'hand-kind', name: 'Kind of hand', group: 'hands', known: 'start', words: ['kind of hand'],
  short: 'The name of your poker hand, such as Pair or Flush. Some powers care about it.',
  long: 'Two Pairs made of different cards are the same kind of hand. A Pair and a Two Pair are different kinds. A level or a power for one kind works only on that kind.',
};

const HANDS: Entry[] = HANDS_TEXT.map(({ id, type, does, more, hidden }): Entry => {
  const spec = HAND_SPECS[type];
  const share = `Each hit does ${pct(spec.share)} of chips x mult.`;
  const unknown = (c: Ctx): boolean => !!hidden && !c.met.has(id);
  return {
    id, name: spec.name, group: 'hands', known: type === 'five' ? 'met' : 'start', words: [spec.name.toLowerCase()],
    short: (c) => (unknown(c) ? 'A very rare poker hand. Play it once to see what its attack does.' : does),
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
    short: `Each scoring Spade adds ${pct(S.spadeCrit)} to your chance of a [crit], a lucky strong hit.`,
    see: ['crit'],
  },
  {
    id: 'hearts', name: 'Hearts', group: 'suits', known: 'start', words: ['hearts'],
    short: `Each scoring Heart adds ${S.heartBlood} [blood|Blood]. A full Blood bar heals you.`,
    long: 'Hearts is one of the four card suits. Your health is also drawn as hearts: those show the hits you can still take.',
    see: ['blood', 'health'],
  },
  {
    id: 'diamonds', name: 'Diamonds', group: 'suits', known: 'start', words: ['diamonds', 'diamond'],
    short: `Each scoring Diamond pays you ${S.diamondGold} gold.`,
    see: ['gold'],
  },
  {
    id: 'clubs', name: 'Clubs', group: 'suits', known: 'start', words: ['clubs'],
    short: 'Scoring Clubs set enemies on fire, push them harder and make your attack wider.',
    long: `Each one adds ${pct(S.clubArea)} to the size of blasts and beams. Their extra damage comes from the fire.`,
    see: ['burn'],
  },
  {
    id: 'foil', name: 'Foil (band on a card)', group: 'suits', known: 'start', words: ['foil'],
    short: 'A coloured band printed on a card. It gives a bonus each time that card scores.',
    long: 'A card can have one band. Rewards, shops and rest rooms offer them.',
    see: ['scoring'],
  },
  {
    id: 'gilded', name: 'Gilded foil (GILD)', group: 'suits', known: 'met', shroud: FOIL_SHROUD, words: ['gilded'],
    short: `A foil band. The card pays you ${S.gildedGold} [gold] each time it scores.`, see: ['foil', 'gold'],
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
    short: 'A foil band. The card counts as all four suits at once.',
    long: 'It helps make a Flush, and a scoring Wild card gives all four suit bonuses.', see: ['foil'],
  },
  {
    id: 'glass', name: 'Glass foil', group: 'suits', known: 'met', words: ['glass'],
    short: `A foil band. It multiplies [mult] by ${S.glassMult} when the card scores, but the card may break.`,
    long: `Each time it scores there is a 1 in ${Math.round(1 / S.glassShatter)} chance the card shatters and leaves your deck for good.`, see: ['foil'],
  },
  {
    id: 'ghost', name: 'Ghost foil', group: 'suits', known: 'met', words: ['ghost'],
    short: `A foil band. The card comes back to your hand ${TUNING.hand.ghostReturn} second after you play it.`, see: ['foil'],
  },
];

const HEALTH: Entry[] = [
  {
    id: 'health', name: 'Health', group: 'health', known: 'start', words: ['health'],
    short: 'The hits you can still take, shown as hearts. At 0 the run is over.',
    long: 'An enemy that touches you, or a shot that hits you, takes 1. Right after a hit, nothing can hurt you for a moment.',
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
    short: 'Money. You spend it in shops during the run.',
    long: 'Enemies drop coins, rooms pay when you clear them, and scoring Diamonds pay too. Gold lasts for one run, so spend it before the run ends.',
    see: ['shop', 'diamonds'],
  },
  {
    id: 'heart-pickup', name: 'Heart on the floor', group: 'health', known: 'met', shroud: 'Something a tough enemy may leave behind.',
    short: `Walk over it to heal ${TUNING.pickup.heartHeal} health. [elite|Elite] enemies sometimes drop one.`,
    see: ['elite'],
  },
];

export const PLAY: readonly Entry[] = [...BASICS, ...CARDS, ...DAMAGE, KINDS, ...HANDS, ...SUITS, ...HEALTH];
