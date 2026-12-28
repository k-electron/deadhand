// What the three who keep the Parlour say. Lines answer to what has happened; none repeats until
// everything its speaker could say has been said.
import { hashSeed } from '../shared/rng';
import type { CharacterId, MetaState } from '../shared/types';
import { CONTRACTS } from './contracts';
import { levelOf } from './mastery';

export type Speaker = 'clerk' | 'mags' | 'ott';
export const SPEAKERS: Record<Speaker, { name: string; role: string }> = {
  clerk: { name: 'The Clerk', role: 'keeps the accounts' },
  mags: { name: 'Mags', role: 'pours' },
  ott: { name: 'Ott', role: 'mends the guns' },
};

interface Line { id: string; who: Speaker; text: string; when?(m: MetaState): boolean }

const losses = (m: MetaState): number => m.totals.losses ?? 0;
const dealer = (m: MetaState): number => m.totals.dealer ?? 0;
const BOSSES = ['dealer', 'pilot', 'snakeEyes', 'bookmaker', 'house', 'founder'];
/** Has walked out, and has not yet been to the top. */
const downstairs = (m: MetaState): boolean => m.wins >= 1 && m.upstairs === 0;
const killedBy = (m: MetaState, boss: string): number => m.history.filter((r) => !r.won && r.killer === boss).length;
const nemesis = (m: MetaState): boolean => BOSSES.some((b) => killedBy(m, b) >= 3);
const last = (m: MetaState) => m.history[0];
const done = (m: MetaState): number => m.contracts.length;
const played = (m: MetaState, id: CharacterId): boolean => last(m)?.character === id;
const best = (m: MetaState): number => Math.max(0, ...(Object.keys(m.mastery) as CharacterId[]).map((id) => levelOf(m, id)));

const lines = (who: Speaker, rows: readonly (readonly [string, ((m: MetaState) => boolean)?])[]): Line[] =>
  rows.map(([text, when], i) => ({ id: `${who}${i}`, who, text, when }));

// Append only: a line's id is its place, and saves remember which have been heard.
export const LINES: readonly Line[] = [
  ...lines('clerk', [
    ['New marker. Sign anywhere. The House already did it for you.', (m) => m.runs === 0],
    ['First one stays with you. After that they blur.', (m) => losses(m) >= 1],
    ['You walked out the front door. I have never had to file that before.', (m) => m.wins >= 1],
    ['The first table is down. Somebody will be back at it by supper.', (m) => dealer(m) >= 1],
    ['The Dealer, three times. At this rate he should be paying you rent.', (m) => killedBy(m, 'dealer') >= 3],
    ['Snake Eyes has your number. It is two.', (m) => killedBy(m, 'snakeEyes') >= 3],
    ['The House has taken you three times. It is not personal. It is arithmetic.', (m) => killedBy(m, 'house') >= 3],
    ['Act two. Mind the carpet, it was expensive.', (m) => m.bestAct >= 2],
    ['Top floor. Nobody up there will offer you a chair.', (m) => m.bestAct >= 3],
    ['Ten runs. I have opened a second page for you.', (m) => m.runs >= 10],
    ['Twenty-five runs. Staff have started using your first name.', (m) => m.runs >= 25],
    ['Fifty runs. We are thinking of naming the stain after you.', (m) => m.runs >= 50],
    ['Ten contracts honoured. Someone upstairs is frowning.', (m) => done(m) >= 10],
    ['Twenty-five contracts. You read the small print. Unusual.', (m) => done(m) >= 25],
    ['Every contract closed. I have nothing left to offer you. Sit anyway.', (m) => done(m) >= CONTRACTS.length],
    ['You left mid-hand last time. The cards were hurt.', (m) => !!last(m) && !last(m)!.won && last(m)!.how === 'walked'],
    ['Back already. The chair is still warm. So are you, briefly.', (m) => !!last(m) && !last(m)!.won],
    ['Markers buy it down. They never buy it off.'],
    ['I do not keep score. I keep books. It is worse.'],
    ['Time moves when you do. My advice is billed by the minute.'],
    ['Everything here is on the level. The level is crooked.'],
    ['The daily table deals everyone the same. Complain to each other.'],
    ['A higher stake pays better. It also costs better.'],
    ['You may pin three contracts. Ambition beyond that is unfiled.'],
    ['No refunds. No exceptions. No clocks.'],
    ['Sign here. And here. That one is for your next of kin.'],
    ['The ledger balances. You are on the side that makes it balance.'],
    ['The Pilot has put you under three times. Bring a coat.', (m) => killedBy(m, 'pilot') >= 3],
    ['The Bookmaker has taken three of your stakes. He pays out to nobody.', (m) => killedBy(m, 'bookmaker') >= 3],
    ['There is a page I cannot file. Three Aces and a beaten House. It goes upstairs, and so would you.', downstairs],
    ['The ledger balanced. I have started a new one out of habit. There is nothing in it.', (m) => m.upstairs >= 1],
    ['The Undertaker pays in kind. I have stopped asking which kind.', (m) => played(m, 'undertaker')],
    ['Her father asked me to lose her marker. I lose nothing.', (m) => played(m, 'heiress')],
  ]),
  ...lines('mags', [
    ['First drink is not free either. Nothing is. Sit.', (m) => m.runs <= 1],
    ['You look like a man who just lost. Or a woman. Death is not fussy.', (m) => !!last(m) && !last(m)!.won],
    ['Heard you won. I will believe it when you come back to complain.', (m) => m.wins >= 1],
    ['You broke the first table. Somebody there had it coming for thirty years.', (m) => dealer(m) >= 1],
    ['Same fellow killed you three times. Order something stronger.', nemesis],
    ['The Widow tips well. Her husbands did not.', (m) => played(m, 'widow')],
    ['The Counter nurses one glass all night. Counting the drops.', (m) => played(m, 'counter')],
    ['The Cheat paid with a card. I am still looking for it.', (m) => played(m, 'cheat')],
    ['Gunslingers. All hat, one bullet short.', (m) => played(m, 'gunslinger')],
    ['You got far last time. The stairs remember.', (m) => (last(m)?.act ?? 0) >= 2],
    ['That was a big hit you landed. The glasses rattled down here.', (m) => (last(m)?.bestHit ?? 0) >= 500],
    ['Level five in something. There are worse ways to pass eternity.', (m) => best(m) >= 5],
    ['A master at last. Drinks still cost what they cost.', (m) => best(m) >= 10],
    ['One drink a run. House rule. The only one I agree with.'],
    ['Rye keeps you standing. It also keeps you slow.'],
    ['I water nothing down. That would be kind.'],
    ['The piano has been dead longer than the pianist.'],
    ['Everybody here was going to quit after one more hand.'],
    ['I poured for the man who built this place. He still owes.'],
    ['You want advice, see the Clerk. You want to forget it, see me.'],
    ['Glass cards and glass tumblers. I sweep up both.'],
    ['Stand still long enough and the ice stops melting. Handy.'],
    ['The old man never paid. Three Aces gets you up there. You know what he owes.', downstairs],
    ['His tab is closed. First time since I started here. This one is on me. Do not get used to it.', (m) => m.upstairs >= 1],
    ['The Daughter drinks the good bottle and puts it on her father.', (m) => played(m, 'heiress')],
    ['The Undertaker measured me while I poured. Professional habit, he says.', (m) => played(m, 'undertaker')],
  ]),
  ...lines('ott', [
    ['Gun works. You are the part that needs attention.', (m) => m.runs <= 2],
    ['Died with rounds left, did you. Criminal waste.', (m) => !!last(m) && !last(m)!.won],
    ['Came back through the front door with it. Never seen that. Wipe it down.', (m) => m.wins >= 1],
    ['The Sawed-off likes company. Get close or get another gun.', (m) => last(m)?.sidearm === 'sawedoff'],
    ['That Derringer holds one opinion. Make it count.', (m) => last(m)?.sidearm === 'derringer'],
    ['Long Rifle wants room. There is never room. Make some.', (m) => last(m)?.sidearm === 'rifle'],
    ['Two snubs, eight volleys, no patience. Dash to feed them.', (m) => last(m)?.sidearm === 'twins'],
    ['That Letter gun runs on what you throw away. Throw away more.', (m) => last(m)?.sidearm === 'letter'],
    ['Peacemaker again. Nothing wrong with it. Nothing right either.', (m) => last(m)?.sidearm === 'peacemaker'],
    ['Three times the same brute. Change your grip, or your feet.', nemesis],
    ['Heard the first table went over. Was it the gun. Tell me it was the gun.', (m) => dealer(m) >= 1],
    ['Twenty runs on one firing pin. I am proud of it, not you.', (m) => m.runs >= 20],
    ['A grip is a promise. Faster, heavier, lighter. Pick your lie.'],
    ['I do not sell luck. Luck comes back broken.'],
    ['Keep moving. A still gun is fine. A still owner is a target.'],
    ['Every part here came off somebody. None of them minded.'],
    ['Aim is free. Nobody uses it.'],
    ['Cards do the killing, mostly. The gun keeps you honest in between.'],
    ['Oil it, load it, lose it. That is the cycle.'],
    ['You flinch when it fires. You are dead. What is there to flinch about.'],
    // Held back until it can mean something: a player who has walked out knows there is somebody owed.
    ['I fixed the Devil’s watch once. He has not paid.', (m) => m.wins >= 1],
    ['He lives over the shop. Marked doors, three of them, or the stair is just a wall.', downstairs],
    ['I have the watch. It runs when I move. Annoying.', (m) => m.upstairs >= 1],
    ['Shovel man. Keep shooting. Your cards are buried in them.', (m) => played(m, 'undertaker')],
  ]),
];

/**
 * The next thing `who` has to say. News comes before small talk. Once everything they could say has
 * been heard, they start over.
 */
export function nextLine(meta: MetaState, who: Speaker): Line {
  const could = LINES.filter((l) => l.who === who && (l.when?.(meta) ?? true));
  const fresh = could.filter((l) => !meta.heard.includes(l.id));
  const pool = fresh.length ? fresh : could;
  const news = pool.filter((l) => l.when);
  const from = news.length ? news : pool;
  return from[(hashSeed(`${who}:${meta.runs}:${meta.heard.length}`) >>> 0) % from.length]!;
}

/** Books a line as heard, forgetting the speaker's others once they have all been round. */
export function hear(meta: MetaState, id: string): void {
  const line = LINES.find((l) => l.id === id);
  if (!line) return;
  const could = LINES.filter((l) => l.who === line.who && (l.when?.(meta) ?? true));
  if (could.every((l) => meta.heard.includes(l.id))) meta.heard = meta.heard.filter((h) => !could.some((l) => l.id === h));
  if (!meta.heard.includes(id)) meta.heard.push(id);
}
