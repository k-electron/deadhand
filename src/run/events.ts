// Events. Each entry builds its choices from the run; the same builder renders and resolves them,
// so what a choice says and what it does cannot drift apart. Every event needs a free way out.
import { chance, hashSeed, shuffle } from '../shared/rng';
import type { CardPick, EventOutcome, EventView, Foil, HandType, RunState } from '../shared/types';
import { HAND_ORDER, HAND_SPECS } from '../sim/hands';
import { cardName, foilName, foilsFor, rollCard, rollTrick, rollVice, type RarityWeights } from './rewards';
import { MIN_DECK } from './shop';
import { viceById } from './vices';

interface Choice {
  label: string;
  detail: string;
  disabled?: string | undefined;
  resolve(): EventOutcome;
}
interface EventDef {
  id: string;
  title: string;
  text: string;
  choices(run: RunState): Choice[];
}

// ---------- Costs and gains ----------

const needGold = (run: RunState, n: number): string | undefined => (run.gold < n ? `You need ${n} gold.` : undefined);
const needHp = (run: RunState, n: number): string | undefined => (run.hp <= n ? `You would need more than ${n} health.` : undefined);
const needMaxHp = (run: RunState, n: number): string | undefined =>
  (run.maxHp <= n + 1 ? 'You have no health to sign away.' : undefined);
const needSlot = (run: RunState): string | undefined => (run.vices.length >= run.viceSlots ? 'Your vice slots are full.' : undefined);
const needCuts = (run: RunState, n: number): string | undefined =>
  (run.deck.length < MIN_DECK + n ? 'Your deck is too thin to cut.' : undefined);

const gain = (run: RunState, gold: number): void => {
  run.gold += gold;
  run.stats.goldEarned += gold;
};
/** Events never kill. */
const bleed = (run: RunState, n: number): void => { run.hp = Math.max(1, run.hp - n); };
const loseMaxHp = (run: RunState, n: number): void => {
  run.maxHp = Math.max(1, run.maxHp - n);
  run.hp = Math.min(run.hp, run.maxHp);
};
const heal = (run: RunState, n: number): void => { run.hp = Math.min(run.maxHp, run.hp + n); };

function giveVice(run: RunState, weights: RarityWeights): string {
  const id = run.vices.length < run.viceSlots ? rollVice(run, weights, new Set()) : null;
  if (!id) {
    gain(run, 40);
    return '40 gold, since there is nothing left to give you';
  }
  run.vices.push({ id, n: 0 });
  return `[vice:${id}|${viceById(id)!.name}]`;
}
const levelUp = (run: RunState, hand: HandType): string => {
  run.handLevels[hand] += 1;
  return `${HAND_SPECS[hand].name} is now [hand-level|level] ${run.handLevels[hand]}`;
};
/** `foil` once it is unlocked and `until` then, so that a room never offers, or names, what cannot be had yet. */
const openFoil = (run: RunState, foil: Foil, until: Foil): Foil => (foilsFor(run).includes(foil) ? foil : until);
const foilTerm = (f: Foil): string => `[${f}|${foilName(f)} foil]`;
const favourite = (run: RunState): HandType =>
  HAND_ORDER.reduce((best, h) => ((run.stats.handCounts[h] ?? 0) > (run.stats.handCounts[best] ?? 0) ? h : best), 'pair');

const leave = (label: string, text: string): Choice => ({ label, detail: 'Nothing happens.', resolve: () => ({ text }) });
const picking = (text: string, action: CardPick['action'], count: number, foil?: Foil): EventOutcome =>
  ({ text, pick: foil ? { action, count, foil } : { action, count } });

const wager = (run: RunState, label: string, stake: number, odds: number, pot: number): Choice => ({
  label,
  detail: `Pay ${stake} gold. ${Math.round(odds * 100)}%: get ${pot} gold back. ${Math.round((1 - odds) * 100)}%: get nothing.`,
  disabled: needGold(run, stake),
  resolve() {
    run.gold -= stake;
    if (!chance(run, odds)) return { text: 'The coin lands wrong. It was always going to.' };
    gain(run, pot);
    return { text: `It lands your way. You scoop ${pot} gold before he can think.` };
  },
});

const chamber = (run: RunState, label: string, loaded: number, pot: number): Choice => ({
  label,
  detail: `${6 - loaded} in 6: win ${pot} gold. ${loaded} in 6: lose 3 health (never below 1).`,
  disabled: needHp(run, 1),
  resolve() {
    if (chance(run, loaded / 6)) {
      bleed(run, 3);
      return { text: 'Bang. Not fatal, which the House considers poor service.' };
    }
    gain(run, pot);
    return { text: `Click. Someone slides you ${pot} gold without looking up.` };
  },
});

// ---------- The events ----------

export const EVENTS: readonly EventDef[] = [
  {
    id: 'stranger', title: 'A Stranger With a Coin',
    text: 'He has a silver dollar and no shadow. "Call it," he says, already smiling.',
    choices: (run) => [
      wager(run, 'Small bet', 25, 0.5, 50),
      wager(run, 'Long shot', 50, 0.3, 160),
      leave('Keep walking', 'He flips it anyway, to nobody.'),
    ],
  },
  {
    id: 'blood_bank', title: 'The All-Night Blood Bank',
    text: 'The neon says WE BUY. The nurse says nothing, and taps the needle twice.',
    choices: (run) => [
      {
        label: 'Sell a pint', detail: 'Lose 1 health. Gain 45 gold.', disabled: needHp(run, 1),
        resolve() { bleed(run, 1); gain(run, 45); return { text: 'You get a biscuit and 45 gold. The biscuit is stale.' }; },
      },
      {
        label: 'Buy a pint', detail: 'Pay 40 gold. Heal 2 health.',
        disabled: needGold(run, 40) ?? (run.hp >= run.maxHp ? 'Already at full health.' : undefined),
        resolve() { run.gold -= 40; heal(run, 2); return { text: 'Somebody else is in your veins now. They feel fine.' }; },
      },
      leave('Leave', 'The needle waits. It has time.'),
    ],
  },
  {
    id: 'tattooist', title: 'Back-Room Tattooist',
    text: 'She inks cards, not skin. Skin, she says, never holds still.',
    choices: (run) => {
      const ink = openFoil(run, 'glass', 'loaded');
      return [
        {
          label: 'Weight the ink', detail: 'Pay 30 gold. Give one card a [loaded|Loaded foil].', disabled: needGold(run, 30),
          resolve() { run.gold -= 30; return picking('Which card?', 'foil', 1, 'loaded'); },
        },
        {
          label: 'Pay in kind', detail: `Lose 1 health. Give two cards a ${foilTerm(ink)}.`, disabled: needHp(run, 1),
          resolve() { bleed(run, 1); return picking('Which cards?', 'foil', 2, ink); },
        },
        leave('Decline', '"Suit yourself," she says, and picks a suit.'),
      ];
    },
  },
  {
    id: 'notary', title: "The Devil's Notary",
    text: 'A tidy man with a tidy contract. The fine print is moving.',
    choices: (run) => [
      {
        label: 'Sign', detail: 'Lose 1 maximum health. Gain a random rare [vice].',
        disabled: needMaxHp(run, 1) ?? needSlot(run),
        resolve() {
          loseMaxHp(run, 1);
          return { text: `He blots the page. You received: ${giveVice(run, { common: 0, uncommon: 0, rare: 1 })}.` };
        },
      },
      leave('Read it first', 'By the time you finish page one, he has retired.'),
    ],
  },
  {
    id: 'fence', title: 'The Fence',
    text: 'Everything on his table fell off a truck. Some of it is still bouncing.',
    choices: (run) => {
      const first = run.vices[0] && viceById(run.vices[0].id);
      return [
        {
          label: 'Sell at full price',
          detail: first ? `Give up ${first.name}. Gain ${first.price} gold.` : 'Give up your first vice for its full price.',
          disabled: first ? undefined : 'You have nothing to sell.',
          resolve() {
            run.vices.shift();
            gain(run, first!.price);
            return { text: 'He counts it out twice and keeps the difference of opinion.' };
          },
        },
        {
          label: 'Buy from the sack', detail: 'Pay 55 gold. Gain a random uncommon [vice].',
          disabled: needGold(run, 55) ?? needSlot(run),
          resolve() {
            run.gold -= 55;
            return { text: `No receipts. You received: ${giveVice(run, { common: 0, uncommon: 1, rare: 0 })}.` };
          },
        },
        leave('Walk on', 'He is already selling your footprints.'),
      ];
    },
  },
  {
    id: 'furnace', title: 'The Furnace Room',
    text: 'The stoker feeds markers to the fire all night. He will take cards too.',
    choices: (run) => [
      {
        label: 'Reach in deep', detail: 'Lose 1 health. Remove 2 cards from your deck.',
        disabled: needHp(run, 1) ?? needCuts(run, 2),
        resolve() { bleed(run, 1); return picking('Choose two to burn.', 'remove', 2); },
      },
      {
        label: 'Tip the stoker', detail: 'Pay 20 gold. Remove 1 card from your deck.',
        disabled: needGold(run, 20) ?? needCuts(run, 1),
        resolve() { run.gold -= 20; return picking('Choose one to burn.', 'remove', 1); },
      },
      leave('Warm your hands', 'It is the only warm thing down here.'),
    ],
  },
  {
    id: 'loan_shark', title: 'A Friendly Loan',
    text: '"No interest," says the shark, showing all of his. "Just a small piece of you."',
    choices: (run) => [
      {
        label: 'Borrow', detail: 'Gain 90 gold. Lose 1 maximum health.', disabled: needMaxHp(run, 1),
        resolve() { loseMaxHp(run, 1); gain(run, 90); return { text: 'He takes the piece and wraps it for later.' }; },
      },
      {
        label: 'Lift his wallet', detail: '50%: gain 60 gold. 50%: lose 2 health (never below 1).', disabled: needHp(run, 1),
        resolve() {
          if (chance(run, 0.5)) { gain(run, 60); return { text: 'He pats his pocket a minute too late.' }; }
          bleed(run, 2);
          return { text: 'He has very fast hands for a fish.' };
        },
      },
      leave('No thanks', '"You will be back," he says. He says it to everyone.'),
    ],
  },
  {
    id: 'monte', title: 'Three-Card Monte',
    text: 'A crate, three cards, and a crowd that works for him. Find the lady.',
    choices: (run) => [
      {
        label: 'Play', detail: 'Pay 30 gold. 1 in 3: gain a random [vice]. 2 in 3: gain nothing.',
        disabled: needGold(run, 30) ?? needSlot(run),
        resolve() {
          run.gold -= 30;
          if (!chance(run, 1 / 3)) return { text: 'The lady was up his sleeve. The crowd shrugs in unison.' };
          return { text: `He pays up, furious. You received: ${giveVice(run, { common: 45, uncommon: 40, rare: 15 })}.` };
        },
      },
      {
        label: 'Pay for a lesson', detail: 'Pay 20 gold. High Card gains 2 [trick|Trick] levels.', disabled: needGold(run, 20),
        resolve() { run.gold -= 20; levelUp(run, 'high'); return { text: `${levelUp(run, 'high')}. He teaches well for a crook.` }; },
      },
      leave('Watch', 'You watch a tourist lose his hat.'),
    ],
  },
  {
    id: 'widow', title: 'The Woman in Black',
    text: 'She is drinking for two. "He cheated too," she says, and slides over a glass.',
    choices: (run) => [
      {
        label: 'Buy the round', detail: 'Pay 35 gold. Duplicate one card in your deck.', disabled: needGold(run, 35),
        resolve() { run.gold -= 35; return picking('Which card did he teach her to copy?', 'duplicate', 1); },
      },
      {
        label: 'Hear her out', detail: 'Pay 15 gold. Heal 1 health.',
        disabled: needGold(run, 15) ?? (run.hp >= run.maxHp ? 'Already at full health.' : undefined),
        resolve() { run.gold -= 15; heal(run, 1); return { text: 'Misery loves company, and company feels better.' }; },
      },
      leave('Tip your hat', 'She does not look up.'),
    ],
  },
  {
    id: 'revolver', title: 'The Gentleman’s Game',
    text: 'Six chambers, one round, and a room full of people pretending not to bet on you.',
    choices: (run) => [
      chamber(run, 'Pull once', 1, 70),
      chamber(run, 'Pull twice', 2, 160),
      leave('Refuse', 'They call you sensible. Down here that is an insult.'),
    ],
  },
  {
    id: 'tailor', title: 'The Undertaker’s Tailor',
    text: 'He measures you with a practised eye. "Closed casket or open?"',
    choices: (run) => [
      {
        label: 'Buy a lined coat', detail: 'Pay 70 gold. +1 maximum health.', disabled: needGold(run, 70),
        resolve() { run.gold -= 70; run.maxHp += 1; run.hp += 1; return { text: 'It stops more than the cold.' }; },
      },
      {
        label: 'Sell your measurements', detail: 'Lose 1 maximum health. Gain 2 random [trick|Trick] levels.', disabled: needMaxHp(run, 1),
        resolve() {
          loseMaxHp(run, 1);
          return { text: `He pays in secrets: ${levelUp(run, rollTrick(run))}; ${levelUp(run, rollTrick(run))}.` };
        },
      },
      leave('Not today', '"Soon, then," and he notes your size.'),
    ],
  },
  {
    id: 'locker', title: 'Locker 13',
    text: 'The key was in your boot. You do not remember having boots like these.',
    choices: (run) => [
      {
        label: 'Open it', detail: '65%: gain a special card and 25 gold. 35%: lose 1 health (never below 1).',
        disabled: needHp(run, 1),
        resolve() {
          if (!chance(run, 0.65)) { bleed(run, 1); return { text: 'A needle in the latch. Of course.' }; }
          const card = rollCard(run);
          run.deck.push({ ...card, id: run.nextCardId++ });
          gain(run, 25);
          const foil = card.foil ? `${foilName(card.foil)} ` : '';
          return { text: `Inside: 25 gold and a ${foil}${cardName(card)}.` };
        },
      },
      leave('Lose the key', 'Somewhere, a locker stays shut and relieved.'),
    ],
  },
  {
    id: 'confession', title: 'The Confession Booth',
    text: 'The screen slides back. "Bless me," says the priest, "for you have money."',
    choices: (run) => [
      {
        label: 'Confess everything', detail: 'Give all your gold (at least 30). Heal to full health.',
        disabled: needGold(run, 30) ?? (run.hp >= run.maxHp ? 'Already at full health.' : undefined),
        resolve() { run.gold = 0; run.hp = run.maxHp; return { text: 'You leave weightless in both senses.' }; },
      },
      {
        label: 'Rob the plate', detail: 'Gain 50 gold. Lose 1 health.', disabled: needHp(run, 1),
        resolve() { bleed(run, 1); gain(run, 50); return { text: 'Something bites your wrist. You keep the money.' }; },
      },
      leave('Say nothing', 'The silence is billed at the usual rate.'),
    ],
  },
  {
    id: 'bookie', title: 'The Bookie',
    text: '"I have seen you play," he says, licking a pencil. "I know your one good move."',
    choices: (run) => {
      const hand = favourite(run);
      const name = HAND_SPECS[hand].name;
      return [
        {
          label: 'Back yourself', detail: `Pay 55 gold. ${name} gains 2 [trick|Trick] levels.`, disabled: needGold(run, 55),
          resolve() { run.gold -= 55; levelUp(run, hand); return { text: `${levelUp(run, hand)}. Now live up to it.` }; },
        },
        {
          label: 'Sell your tell', detail: `Gain 45 gold. ${name} loses 1 [trick|Trick] level.`,
          disabled: run.handLevels[hand] <= 1 ? `${name} is already level 1.` : undefined,
          resolve() { run.handLevels[hand] -= 1; gain(run, 45); return { text: 'Now everyone knows how you scratch your ear.' }; },
        },
        leave('Walk away', 'He writes something down. It is not flattering.'),
      ];
    },
  },
  {
    id: 'marked_deck', title: 'The Marked Deck',
    text: 'A dead man’s cards, nicked at every corner. His luck may or may not come with them.',
    choices: (run) => {
      const back = openFoil(run, 'ghost', 'wild');
      return [
        {
          label: 'Take his aces', detail: 'Lose 2 health. Give two cards a [wild|Wild foil].', disabled: needHp(run, 2),
          resolve() { bleed(run, 2); return picking('Mark two cards.', 'foil', 2, 'wild'); },
        },
        {
          label: 'Take one back', detail: `Pay 25 gold. Give one card a ${foilTerm(back)}.`, disabled: needGold(run, 25),
          resolve() {
            run.gold -= 25;
            const ask = back === 'ghost' ? 'Choose the card that will not stay down.' : 'Choose the card that answers to any name.';
            return picking(ask, 'foil', 1, back);
          },
        },
        leave('Leave him to it', 'Let the man keep his hobbies.'),
      ];
    },
  },
];

// ---------- Flow ----------

/** A seeded running order, so a run does not repeat an event until it has to. */
function eventFor(run: RunState): EventDef {
  const open = EVENTS.filter((e) => !run.locked.includes(`event:${e.id}`));
  const order = shuffle({ rng: hashSeed(`${run.seed}:events`) }, open);
  const seen = run.visited.filter((id) => run.map.nodes.find((n) => n.id === id)?.kind === 'event').length;
  // Past the House the act stays at three, so the floor moves the order on.
  const before = (run.act - 1) * 4 + (run.beyond ? 4 + run.beyond.floor : 0);
  return order[(before + Math.max(0, seen - 1)) % order.length]!;
}

const viewOf = (def: EventDef, run: RunState): EventView => ({
  id: def.id, title: def.title, text: def.text,
  choices: def.choices(run).map(({ label, detail, disabled }) => (disabled ? { label, detail, disabled } : { label, detail })),
});

export const rollEvent = (run: RunState): EventView => viewOf(eventFor(run), run);

/** The same room as the run stands now: a stored view may be from an older build, or from before an unlock. */
export function refreshEvent(run: RunState, ev: EventView): EventView {
  const def = EVENTS.find((e) => e.id === ev.id);
  return def ? viewOf(def, run) : ev;
}

export function chooseEvent(run: RunState, ev: EventView, i: number): EventOutcome {
  const choice = EVENTS.find((e) => e.id === ev.id)?.choices(run)[i];
  if (!choice) return { text: 'Nothing happens.' };
  if (choice.disabled) return { text: choice.disabled };
  return choice.resolve();
}
