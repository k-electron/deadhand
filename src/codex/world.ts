// Everything round the fight: upgrades, rooms, enemies, people, what lasts between runs, and what is past the last boss.
import { DRINKS, ROOMS } from '../run/bar';
import { CHARACTERS } from '../run/characters';
import { EXTRA_DECKS, SIDEGRADES } from '../run/decks';
import { LEVEL_XP, SIDEGRADE_LEVEL } from '../run/mastery';
import { COPY_FROM_ACT, REST_HEAL } from '../run/rest';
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
import { num, pct, stats } from './play';
import type { Ctx, Entry, Text } from './types';

const act = (c: Ctx): number => c.run?.act ?? 1;
const rest = (c: Ctx): number => (c.run ? healAfterStake(c.run, REST_HEAL) : REST_HEAL);

const UPGRADES: Entry[] = [
  {
    id: 'vice', name: 'Vice', group: 'vices', known: 'start', words: ['vice', 'vices'],
    short: 'A useful power you keep until the run ends. It works by itself.',
    long: `In this game a vice is a good thing. You win vices as rewards or buy them in shops, and you can hold ${VICE_SLOTS}. Beating the act 2 [boss] makes room for one more. You can sell one for half its price in a shop, or when a reward comes and all your places are full.`,
    see: ['rarity'],
  },
  {
    id: 'trick', name: 'Trick', group: 'vices', known: 'start', words: ['trick'],
    short: 'An upgrade that makes one poker hand hit harder until the run ends.',
    long: 'Each Trick raises the [hand-level|level] of its hand by 1: more chips and more mult every time you play that hand.',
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
    id: `vice:${v.id}`, name: v.name, group: 'vices', known: 'met',
    shroud: 'Vices you have not seen yet. They turn up as rewards and in shops.',
    short: (c) => v.desc.replace('{n}', String(c.run?.vices.find((o) => o.id === v.id)?.n ?? 0)),
    see: ['vice'],
  })),
];

const MAP: Entry[] = [
  {
    id: 'act', name: 'Act', group: 'map', known: 'start',
    short: 'One of the 3 parts of a run. Each is a map of rooms with a boss at the end.',
  },
  {
    id: 'fight', name: 'Fight room', group: 'map', known: 'start',
    short: 'A room with enemies. Beat them all to get gold and pick one reward.', see: ['wave'],
  },
  {
    id: 'wave', name: 'Wave', group: 'floor', known: 'start', words: ['wave', 'waves'],
    short: 'Enemies arrive in groups, called waves. A counter shows which one you are in.',
    long: 'A red dashed circle on the floor shows where an enemy is about to appear.',
  },
  {
    id: 'own-ring', name: 'The ring under your feet', group: 'floor', known: 'start',
    short: 'A ring of small lines marks you. It turns gold while nothing can hurt you.',
    long: 'A white glow around you means several enemies are very close.',
  },
  {
    id: 'time-circle', name: 'The wide circle around you', group: 'floor', known: 'start',
    short: 'It spreads from you when time stops or starts. Colour drains where time stands still.',
    see: ['time'],
  },
  {
    id: 'warning', name: 'Red marks on the floor', group: 'floor', known: 'start',
    short: 'A red line or ring shows where an attack is about to land. Step out of it.',
  },
  {
    id: 'cover', name: 'Stacks of casino chips', group: 'floor', known: 'start',
    short: 'Walls on the floor. They stop enemy shots and your gun, until you break them.',
    long: 'Your gun can break them if it hits them enough. Your played cards fly straight through.',
  },
  {
    id: 'elite', name: 'Elite', group: 'map', known: 'met', shroud: 'A tougher kind of enemy, with a room of its own on the map.', words: ['elite', 'elites'],
    short: 'A much tougher enemy with a gold outline and a special power.',
    long: 'On the map, a horned skull marks its room, and winning there gives a [vice]. A small round sign over its head shows the power.',
    see: ['swift', 'armoured', 'splitting', 'vampiric', 'volatile'],
  },
  {
    id: 'shop', name: 'Shop', group: 'map', known: 'start',
    short: 'Spend [gold] on vices, cards, Tricks and healing, or pay to remove a card.', see: ['gold', 'reroll'],
  },
  {
    id: 'rest', name: 'Rest room (candle)', group: 'map', known: 'start',
    short: (c) => (act(c) >= COPY_FROM_ACT
      ? `A candle room. Pick one: heal ${rest(c)} health, or remove, copy or foil a card.`
      : `A candle room. Pick one: heal ${rest(c)} health, remove a card, or add a foil band.`),
    long: `From act ${COPY_FROM_ACT} you can copy a card instead: a second one, foil and all, goes into your deck.`,
    see: ['remove-card', 'foil'],
  },
  {
    id: 'event', name: 'Event', group: 'map', known: 'start',
    short: 'A short story with a choice. It may cost health or gold, and you always survive.',
  },
  {
    id: 'treasure', name: 'Treasure', group: 'map', known: 'start',
    short: 'A room with no enemies: you get some gold and pick a reward.',
  },
  {
    id: 'boss', name: 'Boss', group: 'map', known: 'start', words: ['boss', 'bosses'],
    short: `A very strong enemy at the end of an act. Beating it heals up to ${BOSS_BREATHER} health.`,
    long: 'The first boss goes easy on you until you have beaten it once. As its health drops, a boss gets quicker and calls in more [staff]. Later it also flicks a small fan of shots over its other attacks. Those aim lines turn pale once they stop following you.',
  },
  {
    id: 'marked-door', name: 'Marked door (red A)', group: 'map', known: 'met', shroud: 'Something that can show up on the map.', words: ['marked door'],
    short: 'A second, harder way into a room (red A). Prize: an [ace-prize|Ace].',
    long: `The game asks which fight you want, and the ordinary one is still there. Behind the red A are ${DOOR.waves} waves led by elites. Winning gives a vice you pick, ${DOOR.gold} times the gold and this act’s [ace-prize|Ace]. An act’s Ace is won once: a second door pays the rest.`,
    see: ['ace-prize', 'elite'],
  },
  {
    id: 'ace-prize', name: 'Ace (the prize)', group: 'map', known: 'met', shroud: 'A prize from a harder fight.',
    short: 'A prize you win at a marked door. Each act has one.',
    long: `Hold all ${ACES} when the last boss falls and something waits upstairs. Never at the weekly table, which ends at the last boss.`,
    see: ['marked-door'],
  },
  {
    id: 'hold', name: 'Hold the light', group: 'floor', known: 'met', shroud: 'Some rooms have a different goal.', words: ['hold the light'],
    short: 'A goal: stand in the light until its ring is full. Time does not stop there: keep dodging.',
    long: (c) => `You need ${OBJECTIVES.hold.goal[act(c) - 1]} seconds of [game-time|game time] in the light, added up over every visit. The light moves every ${OBJECTIVES.hold.move} seconds.`,
  },
  {
    id: 'hunt', name: 'Hunt the mark', group: 'floor', known: 'met', shroud: 'Some rooms have a different goal.', words: ['hunt the mark'],
    short: 'A goal: kill the croupier under the gold arrow to clear the room.',
    long: `It slips away and turns up elsewhere as you hurt it, so you have to catch it ${OBJECTIVES.hunt.legs} times.`,
  },
  {
    id: 'debt-room', name: 'Survive the count', group: 'floor', known: 'met', shroud: 'Some rooms have a different goal.', words: ['survive', 'survive the count'],
    short: 'A goal: stay alive until the count ends. It only counts down while you move.',
    long: (c) => `The count is ${OBJECTIVES.debt.goal[act(c) - 1]} seconds of [game-time|game time], drawn as a gold ring round you. Staying alive is enough.`,
  },
  {
    id: 'last-orders', name: 'Last orders', group: 'floor', known: 'met', shroud: 'Something that happens in very long fights.', words: ['last orders'],
    short: 'In a very long fight your hands and vices grow stronger, so it can end.',
    long: `It starts after ${BOSS.overtime.from} seconds of [game-time|game time]. Then their damage grows by ${pct(BOSS.overtime.perSecond)} for each further second. A bar calls “last orders” just before it closes.`,
  },
  {
    id: 'house-rule', name: 'House rule', group: 'floor', known: 'met', words: ['house rule'],
    short: 'A rule for one fight, shown in a banner. For example, one suit may stop scoring.',
    long: 'A card of a banned suit can still be played. It adds no chips and no suit bonus, but its foil still works. A banned kind of hand cannot be played at all.',
  },
];

interface Foe { short: string; long?: string; act?: 2 | 3 }

const FOES: Record<EnemyKind, Foe> = {
  chip: { short: 'A walking casino chip that runs at you. Weak alone, dangerous in a crowd.' },
  die: { short: 'A walking die. It stops, aims, then rushes in a straight line. Step aside.' },
  croupier: { short: 'A card dealer. It stays away from you and throws slow cards.' },
  cherry: { short: 'Runs at you and bursts into a ring of shots. Killing it also sets it off.' },
  bouncer: { short: 'Big and heavy. It charges at you, and stops, dizzy, if it hits a wall.' },
  cutpurse: { short: 'A thief. It takes your gold and runs. Kill it fast to get back double.' },
  shark: { short: 'Circles around you, then suddenly jumps at you.' },
  roulette: { short: 'A wheel that stays in place and shoots in a spiral. Walk in the gaps.' },
  shill: { short: 'Protects the enemies near it. Kill it first.', act: 2, long: 'The protected ones are [shield|shielded].' },
  collector: { short: 'Points a thin line at you, then fires one very fast shot along it.', act: 2 },
  ante: { short: 'A slow stack that shoots in rings and breaks into 4 Chips when it dies.', act: 2 },
  cooler: { short: 'You get no new cards while you stand near it.', act: 2 },
  usher: {
    short: 'Its torch light keeps time running, even while you stand still.', act: 3,
    long: 'New cards still arrive while you stand there, so a short stay can pay.',
  },
  pitboss: {
    short: 'While it lives, the same [hand-kind|kind of hand] twice running does half damage.', act: 3,
    long: 'It also marks the spot where you stand. A moment later a heavy chip lands there.',
  },
};

const BOSS_TEXT: Record<Exclude<BossKind, 'founder'>, { short: string; act?: 2 | 3 }> = {
  dealer: { short: 'Throws cards in fans and rings. Some wait in the air, then fly at you.' },
  pilot: { short: 'Sends walls of shots across the room. Walk through the gap.' },
  snakeEyes: { short: 'Two big dice. The number each one shows decides its attack.', act: 2 },
  bookmaker: { short: 'Attacks every lane but one. Stand in the free lane, then dodge his charge.', act: 2 },
  house: { short: 'The casino itself. It makes new rules mid-fight. Each wall of shots has a gap.', act: 3 },
};

const AFFIX: Record<string, { name: string; short: string }> = {
  swift: { name: 'Swift', short: `An elite power: it moves ${pct(AI.swift - 1)} faster.` },
  armoured: { name: 'Armoured', short: `An elite power: it takes ${pct(TUNING.damage.armourGun)} damage from your gun and ${pct(TUNING.damage.armourOther)} from your cards.` },
  splitting: { name: 'Splitting', short: `An elite power: it breaks into ${AI.splitChips} Chips when it dies.` },
  vampiric: { name: 'Vampiric', short: 'An elite power: it gets health back while you stand near it.' },
  volatile: { name: 'Volatile', short: 'An elite power: it explodes a moment after it dies. Move away from it.' },
};

const ENEMIES: Entry[] = [
  {
    id: 'staff', name: 'Staff', group: 'enemies', known: 'start', words: ['staff'],
    short: 'The casino’s word for your enemies. They all work there.',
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
    id, name: a.name, group: 'enemies', known: 'met', shroud: 'A power some of the toughest enemies have.', words: [id],
    short: a.short, see: ['elite'],
  })),
  {
    id: 'shield', name: 'Shielded', group: 'enemies', known: 'met', shroud: 'A protection some enemies give.', words: ['shielded'], act: 2,
    short: `A protected enemy takes only ${pct(TUNING.damage.shielded)} damage. Kill the one protecting it.`,
    long: 'It wears a gold ring, with a chain to the enemy protecting it.',
  },
];

const CHAR: Record<CharacterId, string> = {
  gunslinger: 'A normal deck of 52 cards and 6 health. His gun does 40% more damage.',
  counter: 'No 2s, 3s, 4s or 5s in the deck, one more card in hand, and 5 health.',
  widow: 'Only Hearts and Spades, two of each. Starts with the vice Transfusion.',
  cheat: 'All four 7s are Wild cards. One discard fewer at the start of each room.',
  undertaker: 'Cards come from kills, not from moving. His gun does 60% more damage.',
  heiress: `A hit costs ${CHARACTER_RULES.heiress.price} gold or more instead of health while you can pay. 3 health.`,
};

const GUN: Record<SidearmId, { short: Text; long?: string }> = {
  peacemaker: { short: (c) => `Steady single shots. Every 6th is a [crit], doing ${num(stats(c).critMult)} times the damage.` },
  sawedoff: { short: 'Five pellets at once, short reach. A kill right next to you draws a card.' },
  derringer: { short: 'One heavy shot, then a long reload. Playing a hand reloads it at once.' },
  rifle: { short: 'Slow shots that go through 3 enemies, and hit much harder from far away.' },
  twins: { short: 'Two fast weak guns. They reload after 8 shots, or at once when you dash.' },
  letter: { short: 'Throws a random used card. Higher cards hit harder, and their suits work.' },
};

const PEOPLE: Entry[] = [
  ...CHARACTERS.map((who): Entry => ({
    id: `char:${who.id}`, name: who.name, group: 'people', known: who.id === 'gunslinger' ? 'start' : 'met',
    shroud: 'Characters you have not unlocked yet.',
    short: CHAR[who.id],
  })),
  ...SIDEARMS.map((gun): Entry => ({
    id: `gun:${gun.id}`, name: gun.name, group: 'people', known: gun.id === 'peacemaker' || gun.id === 'sawedoff' ? 'start' : 'met',
    shroud: 'Guns you have not unlocked yet.', words: [gun.name.toLowerCase()],
    short: GUN[gun.id].short, long: GUN[gun.id].long, see: ['sidearm'],
  })),
];

const unlockedStakes = (c: Ctx): number => Math.min(MAX_STAKE, Math.max(c.run?.stake ?? 0, ...Object.values(c.meta.stakes), 0));

const BETWEEN: Entry[] = [
  {
    id: 'markers', name: 'Markers', group: 'between', known: 'met', words: ['markers'],
    short: 'Money you keep after a run ends. It buys lasting upgrades in the [parlour|Parlour].',
    long: 'Every run pays some, more the further you get. Contracts and character levels pay too. You spend them between runs.',
    see: ['parlour', 'perks'],
  },
  {
    id: 'parlour', name: 'The Parlour', group: 'between', known: 'met', words: ['parlour'],
    short: 'The room you visit between runs, to buy lasting upgrades with your markers.',
  },
  {
    id: 'story-debt', name: 'Your debt (the story)', group: 'between', known: 'met', words: ['bought down'],
    short: 'The story: you owe the casino money, and that keeps you at its table.',
    long: 'When a run ends, the game may say the debt “can be bought down”. It means: spend [markers] on upgrades, and your next run can go further.',
    see: ['markers'],
  },
  {
    id: 'contracts', name: 'Contract', group: 'between', known: 'met', words: ['contracts', 'contract'],
    short: 'An optional goal you meet by playing. It unlocks something new and pays [markers].',
    long: 'Every contract on the board counts, all the time, though some must be done within one run or one fight. The 3 pinned ones are shown while you play. More are put up as you play more runs.',
    see: ['unlock'],
  },
  {
    id: 'unlock', name: 'Unlocking', group: 'between', known: 'met',
    short: 'Opening something new for good: it can now turn up in runs, or be picked.',
  },
  {
    id: 'perks', name: 'Perks (the Ledger)', group: 'between', known: 'met', words: ['perks', 'perk', 'ledger'],
    short: 'Small upgrades you buy with markers. They stay for good.',
    long: (c) => `They work in every run from then on${c.met.has('weekly') ? ', but not at the weekly table' : ''}.`,
    see: ['markers'],
  },
  {
    id: 'bar', name: ROOMS.bar.name, group: 'between', known: 'met',
    short: `Restore it for ${ROOMS.bar.cost} markers. Then pick a drink that changes your runs.`,
    long: `There are ${DRINKS.length} drinks. Each gives something and takes something. The one you pick is poured at the start of every run until you change it.`,
    see: ['markers'],
  },
  {
    id: 'gunsmith', name: ROOMS.gunsmith.name, group: 'between', known: 'met', words: ['gunsmith', 'grip'],
    short: `Restore it for ${ROOMS.gunsmith.cost} markers. Then pick a grip, a part that changes your gun.`,
    see: ['sidearm'],
  },
  {
    id: 'character-level', name: 'Character level and XP', group: 'between', known: 'met', words: ['xp'],
    short: 'Each character earns XP (experience points) by playing, and grows in level.',
    long: `There are ${LEVEL_XP.length} levels. Levels 3 and 7 give a new deck, level ${SIDEGRADE_LEVEL} a [side-grade], and the others give markers. A lost run earns XP too.`,
    see: ['side-grade', 'alt-deck'],
  },
  {
    id: 'side-grade', name: 'Side-grade', group: 'between', known: 'met', words: ['side-grade'],
    short: 'An optional change to one character: one thing gets better, another worse.',
    long: (c) => `You switch it on before a run.${c.meta.characters.includes('counter') ? ` "${SIDEGRADES.counter.name}" shows the next 3 cards of your deck.` : ''}`,
  },
  {
    id: 'alt-deck', name: 'Other decks', group: 'between', known: 'met',
    short: 'Another set of starting cards for a character. You choose it before a run.',
    long: `Each character has ${EXTRA_DECKS.gunslinger.length} of them, from levels and [contracts].`,
  },
  {
    id: 'stake', name: 'Stake (difficulty)', group: 'between', known: 'met', words: ['stake', 'stakes'],
    short: 'How hard a run is. Each higher stake adds one more rule against you.',
    long: (c) => `A stake keeps all the rules below it. Win to open the next one. ${STAKES.slice(1, unlockedStakes(c) + 1).map((s) => `${s.level}, ${s.name}: ${s.text}`).join(' ')}`.trim(),
  },
  {
    id: 'daily', name: 'Daily run', group: 'between', known: 'met', words: ['daily run'],
    short: 'A run with the same luck for everyone that day, so players can compare.',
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
    short: 'A rule for a whole run. It takes something away and gives something back.',
  },
  {
    id: 'stairs', name: 'The stairs', group: 'upstairs', known: 'met', words: ['stairs', 'upstairs'],
    short: `Beat the House while holding ${ACES} Aces and you may climb to a fourth floor.`,
    see: ['ace-prize'],
  },
  {
    id: 'endless', name: 'Staying at the table', group: 'upstairs', known: 'met',
    short: 'Playing on after the last boss: floor after floor, as long as you live.',
    see: ['house-law'],
  },
];

export const WORLD: readonly Entry[] = [...UPGRADES, ...MAP, ...ENEMIES, ...PEOPLE, ...BETWEEN, ...UPSTAIRS];