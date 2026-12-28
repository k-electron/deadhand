// Everything round the fight: upgrades, rooms, enemies, people, what lasts between runs, and what is past the last boss.
import { DRINKS, ROOMS } from '../run/bar';
import { CHARACTERS } from '../run/characters';
import { EXTRA_DECKS, SIDEGRADES } from '../run/decks';
import { LEVEL_XP, SIDEGRADE_LEVEL } from '../run/mastery';
import { REST_HEAL } from '../run/rest';
import { ACES, BOSS_BREATHER, VICE_SLOTS } from '../run/run';
import { REROLL } from '../run/shop';
import { SIDEARMS } from '../run/sidearms';
import { healAfterStake, MAX_STAKE, STAKES } from '../run/stakes';
import { VICE_PRICE, VICES } from '../run/vices';
import { WEEKLY_AFTER } from '../run/weekly';
import type { BossKind, CharacterId, EnemyKind, SidearmId } from '../shared/types';
import { TUNING } from '../sim/config';
import { AI, BOSS, CHARACTER_RULES, DOOR, OBJECTIVES } from '../sim/enemyConfig';
import { ENEMY_INFO } from '../sim/enemies';
import { pct } from './play';
import type { Ctx, Entry } from './types';

const act = (c: Ctx): number => c.run?.act ?? 1;
const rest = (c: Ctx): number => (c.run ? healAfterStake(c.run, REST_HEAL) : REST_HEAL);

const UPGRADES: Entry[] = [
  {
    id: 'vice', name: 'Vice', group: 'vices', known: 'start', words: ['vice', 'vices'],
    short: 'A lasting power. It works by itself for the rest of the run.',
    long: `You win or buy them. You can hold ${VICE_SLOTS}. You can sell one for half its price in a shop, or when a reward comes and your slots are full.`,
    see: ['rarity'],
  },
  {
    id: 'trick', name: 'Trick', group: 'vices', known: 'start', words: ['trick'],
    short: 'Makes one kind of poker hand hit harder for the whole run.',
    long: 'Each Trick raises the [hand-level|level] of one hand: more chips and more mult every time you play it.',
    see: ['hand-level'],
  },
  {
    id: 'rarity', name: 'Common, uncommon and rare', group: 'vices', known: 'start', words: ['uncommon'],
    short: 'How hard a vice is to find. Rarer ones cost more and are usually stronger.',
    long: `In a shop a common vice starts at ${VICE_PRICE.common} gold, an uncommon one at ${VICE_PRICE.uncommon} and a rare one at ${VICE_PRICE.rare}.`,
  },
  {
    id: 'reroll', name: 'Reroll', group: 'vices', known: 'met', shroud: 'Something you can do in a shop.', words: ['reroll'],
    short: 'Pay gold to swap the shop’s goods for new ones.',
    long: `It costs ${REROLL.price} gold the first time and ${REROLL.step} more each time after. Higher stakes can make it dearer.`,
    see: ['shop'],
  },
  ...VICES.map((v): Entry => ({
    id: `vice:${v.id}`, name: v.name, group: 'vices', known: 'met', each: true,
    shroud: 'A vice you have not seen. Vices turn up as rewards and in shops.',
    short: (c) => v.desc.replace('{n}', String(c.run?.vices.find((o) => o.id === v.id)?.n ?? 0)),
    see: ['vice'],
  })),
];

const MAP: Entry[] = [
  {
    id: 'act', name: 'Act', group: 'map', known: 'start',
    short: 'A run has 3 acts. Each is a map of rooms with a boss at the end.',
  },
  {
    id: 'fight', name: 'Fight room', group: 'map', known: 'start',
    short: 'Beat the waves of enemies to win gold and pick one reward.', see: ['wave'],
  },
  {
    id: 'wave', name: 'Wave', group: 'map', known: 'start', words: ['wave', 'waves'],
    short: 'Enemies arrive in groups. The counter shows which group you are on.',
    long: 'Red dashed circles on the floor show where enemies are about to appear.',
  },
  {
    id: 'own-ring', name: 'The ring under your feet', group: 'map', known: 'start',
    short: 'The ring of small lines marks you. It turns gold while nothing can hurt you.',
    long: 'A white ring round you means enemies are very close.',
  },
  {
    id: 'warning', name: 'Red marks on the floor', group: 'map', known: 'start',
    short: 'A red line or ring shows where an attack is about to land. Step off it.',
  },
  {
    id: 'cover', name: 'Stacks of casino chips', group: 'map', known: 'start',
    short: 'Walls on the floor. They stop enemy shots and your gun, and break when shot enough.',
    long: 'Your cards go through them.',
  },
  {
    id: 'elite', name: 'Elite', group: 'map', known: 'met', shroud: 'A kind of enemy you will see on the map.', words: ['elite', 'elites'],
    short: 'A much tougher enemy with a gold rim and a special power. Elite rooms give a [vice].',
    long: 'The small sign over its head shows its power.',
    see: ['swift', 'armoured', 'splitting', 'vampiric', 'volatile'],
  },
  {
    id: 'shop', name: 'Shop', group: 'map', known: 'start',
    short: 'Spend gold on vices, cards and Tricks, heal, or pay to remove a card.', see: ['gold', 'reroll'],
  },
  {
    id: 'rest', name: 'Rest room (candle)', group: 'map', known: 'start',
    short: (c) => `Pick one: heal ${rest(c)} health, remove a card, or add a foil band to a card.`,
    see: ['remove-card', 'foil'],
  },
  {
    id: 'event', name: 'Event', group: 'map', known: 'start',
    short: 'A short story with a choice. It may cost health or gold, and always leaves you alive.',
  },
  {
    id: 'treasure', name: 'Treasure', group: 'map', known: 'start',
    short: 'A room with no fight: some gold and a reward to pick.',
  },
  {
    id: 'boss', name: 'Boss', group: 'map', known: 'start', words: ['boss', 'bosses'],
    short: `A big enemy that ends an act. Beating one heals up to ${BOSS_BREATHER} health.`,
  },
  {
    id: 'marked-door', name: 'Marked door (red A)', group: 'map', known: 'met', shroud: 'Something that can show up on the map.', words: ['marked door'],
    short: 'A harder fight marked with a red A. The prize is an [ace-prize|Ace].',
    long: `It is a second way into a room, and you choose it. ${DOOR.waves} waves, led by elites. Winning pays a vice you pick, ${DOOR.gold} times the gold and this act’s [ace-prize|Ace].`,
    see: ['ace-prize', 'elite'],
  },
  {
    id: 'ace-prize', name: 'Ace (the prize)', group: 'map', known: 'met', shroud: 'A prize from a harder fight.',
    short: 'A prize from a marked door, one in each act.',
    long: `Hold all ${ACES} when the last boss falls and something waits upstairs.`,
    see: ['marked-door'],
  },
  {
    id: 'hold', name: 'Hold the light', group: 'map', known: 'met', shroud: 'Some rooms have a different goal.', words: ['hold the light'],
    short: 'Stand in the gold circle until its ring fills. The circle keeps moving.',
    long: (c) => `You need ${OBJECTIVES.hold.goal[act(c) - 1]} seconds of [game-time|game time] inside it, added up over every visit. Time runs while you stand in it. It moves every ${OBJECTIVES.hold.move} seconds.`,
  },
  {
    id: 'hunt', name: 'Hunt the mark', group: 'map', known: 'met', shroud: 'Some rooms have a different goal.', words: ['hunt the mark'],
    short: 'Kill the croupier under the gold arrow to clear the room.',
    long: `It slips away and turns up elsewhere as you hurt it, so you have to catch it ${OBJECTIVES.hunt.legs} times.`,
  },
  {
    id: 'debt-room', name: 'Debt room (survive the clock)', group: 'map', known: 'met', shroud: 'Some rooms have a different goal.', words: ['debt', 'run out the debt'],
    short: 'Stay alive until the count ends. It only counts down while you move.',
    long: (c) => `The count is ${OBJECTIVES.debt.goal[act(c) - 1]} seconds of [game-time|game time], drawn as a gold ring round you. Staying alive is enough.`,
  },
  {
    id: 'last-orders', name: 'Last orders', group: 'map', known: 'met', shroud: 'Something that happens in very long fights.', words: ['last orders'],
    short: 'In a very long fight your attacks and vices grow stronger, so it can end.',
    long: `After ${BOSS.overtime.from} seconds of [game-time|game time], damage grows by ${pct(BOSS.overtime.perSecond)} for each further second.`,
  },
  {
    id: 'house-rule', name: 'House rule', group: 'map', known: 'met', words: ['house rule'],
    short: 'A rule in force right now, shown in a banner. For example, one suit may not score.',
    long: 'A card of a banned suit can still be played. It adds no chips and no suit bonus, but its foil still works. A banned kind of hand cannot be played at all.',
  },
];

interface Foe { short: string; long?: string; act?: 2 }

const FOES: Record<EnemyKind, Foe> = {
  chip: { short: 'Small and runs at you. Weak alone, dangerous in a crowd.' },
  die: { short: 'A die that stops, aims, then rushes in a straight line. Step to the side.' },
  croupier: { short: 'Keeps its distance and throws slow cards at you.' },
  cherry: { short: 'Runs at you and bursts into a ring of shots. Killing it also sets it off.' },
  bouncer: { short: 'A heavy brute that charges. Make it hit a wall and it is stunned.' },
  cutpurse: { short: 'Steals your gold and runs. Kill it quickly to get back double.' },
  shark: { short: 'Circles you, then lunges.' },
  roulette: { short: 'A wheel that never moves. Walk between the arms of its spiral of shots.' },
  shill: { short: 'Shields the enemies round it. Kill it first.', act: 2, long: 'A [shield|shielded] enemy takes much less damage.' },
  collector: { short: 'Aims a thin line at you, then fires one very fast shot.', act: 2 },
  ante: { short: 'A slow stack that fires rings of shots and breaks into 4 Chips when killed.', act: 2 },
  cooler: { short: 'You draw no new cards while you stand near it.', act: 2 },
};

const BOSS_TEXT: Record<Exclude<BossKind, 'founder'>, { short: string; act?: 2 | 3 }> = {
  dealer: { short: 'Deals fans and rings of cards. Some hang in the air, then come for you.' },
  pilot: { short: 'Sends walls of shots across the room. Go through the gap.' },
  snakeEyes: { short: 'Two big dice. Each face is a different attack.', act: 2 },
  bookmaker: { short: 'Fills every lane but one. Find the free lane, then watch for his charge.', act: 2 },
  house: { short: 'Makes up rules as it goes. Each wall of shots has a doorway.', act: 3 },
};

const AFFIX: Record<string, { name: string; short: string }> = {
  swift: { name: 'Swift', short: `An elite power: it moves ${pct(AI.swift - 1)} faster.` },
  armoured: { name: 'Armoured', short: `An elite power: your gun does ${pct(TUNING.damage.armourGun)} damage to it, your cards ${pct(TUNING.damage.armourOther)}.` },
  splitting: { name: 'Splitting', short: `An elite power: it breaks into ${AI.splitChips} Chips when it dies.` },
  vampiric: { name: 'Vampiric', short: 'An elite power: it heals itself while you stand near it.' },
  volatile: { name: 'Volatile', short: 'An elite power: it explodes a moment after it dies. Get away from the body.' },
};

const ENEMIES: Entry[] = [
  {
    id: 'staff', name: 'Staff', group: 'enemies', known: 'start', words: ['staff'],
    short: 'What the game calls your enemies. They all work for the casino.',
  },
  ...(Object.keys(FOES) as EnemyKind[]).map((kind): Entry => ({
    id: `foe:${kind}`, name: ENEMY_INFO[kind].name, group: 'enemies', known: 'met',
    shroud: FOES[kind].act ? 'Stronger staff who work higher up.' : 'Someone on the casino floor. You will meet them in a fight.',
    ...(FOES[kind].act ? { act: FOES[kind].act } : {}),
    short: FOES[kind].short, long: FOES[kind].long,
  })),
  ...(Object.keys(BOSS_TEXT) as (keyof typeof BOSS_TEXT)[]).map((kind): Entry => ({
    id: `foe:${kind}`, name: ENEMY_INFO[kind].name, group: 'enemies', known: 'met', shroud: 'A boss. Each act ends with one.',
    ...(BOSS_TEXT[kind].act ? { act: BOSS_TEXT[kind].act } : {}),
    short: BOSS_TEXT[kind].short, see: ['boss'],
  })),
  {
    id: 'foe:founder', name: ENEMY_INFO.founder.name, group: 'upstairs', known: 'met',
    short: 'The man who built the casino. The hands of his watch sweep the room.',
    long: 'His gold shot moves even while you stand still.',
  },
  ...Object.entries(AFFIX).map(([id, a]): Entry => ({
    id, name: a.name, group: 'enemies', known: 'met', shroud: 'A power some elite enemies have.', words: [id],
    short: a.short, see: ['elite'],
  })),
  {
    id: 'shield', name: 'Shielded', group: 'enemies', known: 'met', shroud: 'A protection some enemies give.', words: ['shielded'], act: 2,
    short: `A shielded enemy takes only ${pct(TUNING.damage.shielded)} damage. Kill whoever shields it.`,
  },
];

const CHAR: Record<CharacterId, string> = {
  gunslinger: 'A normal deck of 52 cards and 6 health. His gun does 40% more damage.',
  counter: 'No 2s, 3s, 4s or 5s in the deck, one more card in hand, and 5 health.',
  widow: 'Only Hearts and Spades, two of each. Starts with the vice Transfusion.',
  cheat: 'All four 7s are Wild cards. One discard fewer in each room.',
  undertaker: 'Cards come from kills, not from moving. His gun does 60% more damage.',
  heiress: `A hit costs ${CHARACTER_RULES.heiress.price} gold or more instead of health while you can pay. 3 health.`,
};

const GUN: Record<SidearmId, { short: string; long?: string }> = {
  peacemaker: { short: 'Steady single shots. Every 6th shot is a crit, for double damage.' },
  sawedoff: { short: 'Five pellets at once, short reach. A kill right next to you draws a card.' },
  derringer: { short: 'One heavy shot, then a long reload. Playing a hand reloads it at once.' },
  rifle: { short: 'Slow shots that go through 3 enemies, and hit much harder from far away.' },
  twins: { short: 'Two fast weak guns. They reload after 8 shots, or at once when you dash.' },
  letter: { short: 'Throws a random used card. Higher cards hit harder, and their suits work.' },
};

const PEOPLE: Entry[] = [
  ...CHARACTERS.map((who): Entry => ({
    id: `char:${who.id}`, name: who.name, group: 'people', known: who.id === 'gunslinger' ? 'start' : 'met', each: true,
    shroud: 'A character you have not unlocked yet.',
    short: CHAR[who.id],
  })),
  ...SIDEARMS.map((gun): Entry => ({
    id: `gun:${gun.id}`, name: gun.name, group: 'people', known: gun.id === 'peacemaker' || gun.id === 'sawedoff' ? 'start' : 'met',
    shroud: 'A gun you have not unlocked.', words: [gun.name.toLowerCase()],
    short: GUN[gun.id].short, long: GUN[gun.id].long, see: ['sidearm'],
  })),
];

const unlockedStakes = (c: Ctx): number => Math.min(MAX_STAKE, Math.max(c.run?.stake ?? 0, ...Object.values(c.meta.stakes), 0));

const BETWEEN: Entry[] = [
  {
    id: 'markers', name: 'Markers', group: 'between', known: 'met', words: ['markers'],
    short: 'Money you keep after a run ends. Spend it in the [parlour|Parlour].',
    long: 'Every run you play pays some, more the further you get. [contracts|Contracts] and character levels pay too. Spend them in the [parlour|Parlour] between runs.',
    see: ['parlour', 'perks'],
  },
  {
    id: 'parlour', name: 'The Parlour', group: 'between', known: 'met', words: ['parlour'],
    short: 'The place between runs. Spend your markers there.',
  },
  {
    id: 'story-debt', name: 'Your debt (the story)', group: 'between', known: 'met', words: ['bought down'],
    short: 'In the story, you owe the casino. It is part of why you are at the table.',
    long: 'When the game says it can be "bought down", it means: spend markers on upgrades and go further next time.',
    see: ['markers'],
  },
  {
    id: 'contracts', name: 'Contract', group: 'between', known: 'met', words: ['contracts', 'contract'],
    short: 'An optional goal that unlocks something new and pays [markers].',
    long: 'You meet it by playing. Every contract on the board counts, all the time, though some must be done in one run or one fight. Pinning picks which 3 are shown while you play. More are put up as you play more runs.',
    see: ['unlock'],
  },
  {
    id: 'unlock', name: 'Unlocking', group: 'between', known: 'met',
    short: 'Something new can now turn up in your runs, or be chosen before one.',
  },
  {
    id: 'perks', name: 'Perks (the Ledger)', group: 'between', known: 'met', words: ['perks', 'perk', 'ledger'],
    short: 'Small lasting upgrades bought with markers.',
    long: 'They work in every run from then on, but not at the weekly table.',
    see: ['markers'],
  },
  {
    id: 'bar', name: ROOMS.bar.name, group: 'between', known: 'met',
    short: `Restore it for ${ROOMS.bar.cost} markers, then pick a drink that lasts a whole run.`,
    long: `There are ${DRINKS.length} drinks. Each gives something and takes something.`,
    see: ['markers'],
  },
  {
    id: 'gunsmith', name: ROOMS.gunsmith.name, group: 'between', known: 'met', words: ['gunsmith', 'grip'],
    short: `Restore it for ${ROOMS.gunsmith.cost} markers, then pick a grip that changes your gun.`,
    see: ['sidearm'],
  },
  {
    id: 'character-level', name: 'Character level and XP', group: 'between', known: 'met', words: ['xp'],
    short: 'Each character earns XP in every run. New levels open new ways to start.',
    long: `There are ${LEVEL_XP.length} levels. Levels 3 and 7 give a new deck, level ${SIDEGRADE_LEVEL} a [side-grade], the others markers. Losing earns XP too.`,
    see: ['side-grade', 'alt-deck'],
  },
  {
    id: 'side-grade', name: 'Side-grade', group: 'between', known: 'met', words: ['side-grade'],
    short: 'An optional twist for one character: one thing better, another worse.',
    long: (c) => `You switch it on before a run.${c.meta.characters.includes('counter') ? ` "${SIDEGRADES.counter.name}" shows the next 3 cards of your deck.` : ''}`,
  },
  {
    id: 'alt-deck', name: 'Other decks', group: 'between', known: 'met',
    short: 'A different set of starting cards for a character, chosen before a run.',
    long: `Each character has ${EXTRA_DECKS.gunslinger.length} of them, from levels and [contracts].`,
  },
  {
    id: 'stake', name: 'Stake (difficulty)', group: 'between', known: 'met', words: ['stake', 'stakes'],
    short: 'Difficulty. Each higher stake adds one more rule against you.',
    long: (c) => `A stake keeps all the rules below it. Win to open the next one. ${STAKES.slice(1, unlockedStakes(c) + 1).map((s) => `${s.level}, ${s.name}: ${s.text}`).join(' ')}`.trim(),
  },
  {
    id: 'daily', name: 'Daily run', group: 'between', known: 'met', words: ['daily run'],
    short: 'One seed for everyone each day, so players can compare.',
    see: ['seed'],
  },
  {
    id: 'weekly', name: 'Weekly table', group: 'between', known: 'met', words: ['weekly table'],
    short: 'A run that is the same for everyone this week, with one extra rule.',
    long: `It opens after ${WEEKLY_AFTER} runs. It is played at stake 0 with nothing bought, and it ends at the last boss.`,
    see: ['house-law'],
  },
];

const UPSTAIRS: Entry[] = [
  {
    id: 'house-law', name: 'House law', group: 'upstairs', known: 'met', words: ['house law'],
    short: 'A rule change for a whole run. It takes something and gives something back.',
  },
  {
    id: 'stairs', name: 'The stairs', group: 'upstairs', known: 'met', words: ['stairs', 'upstairs'],
    short: `Beat the House holding ${ACES} Aces and you may climb to a fourth floor.`,
    see: ['ace-prize'],
  },
  {
    id: 'endless', name: 'Staying at the table', group: 'upstairs', known: 'met',
    short: 'Floors that go on for as long as you live. Before each you take a new House law.',
    see: ['house-law'],
  },
];

export const WORLD: readonly Entry[] = [...UPGRADES, ...MAP, ...ENEMIES, ...PEOPLE, ...BETWEEN, ...UPSTAIRS];