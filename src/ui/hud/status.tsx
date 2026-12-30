import { useRef } from 'preact/hooks';
import { entry } from '../../codex';
import { sidearmById } from '../../run/sidearms';
import { viceById } from '../../run/vices';
import { TUNING } from '../../sim/config';
import { hitPrice } from '../../sim/enemyConfig';
import { ENEMY_INFO } from '../../sim/enemies';
import { gunStatus } from '../../sim/player';
import type { Rank, Suit } from '../../shared/types';
import { useSignalEffect } from '@preact/signals';
import { useUi } from '../context';
import { worthShowing } from '../disclose';
import { Cut } from '../glyphs';
import { Icon, SuitIcon, ViceIcon } from '../icons';
import { columns } from '../place';
import { HpPips } from '../widgets';
import { device } from '../../game/input';
import { prompt } from '../prompts';
import { useHud, useHudEffect } from './use-hud';

const PER_HEAL = TUNING.blood.perHeal;

function Health() {
  const key = useHud((w) => `${w.player.hp}/${w.player.maxHp}`, '0/0');
  const [hp, max] = key.value.split('/').map(Number) as [number, number];
  return <HpPips hp={hp} max={max} term="health" />;
}

/** The Dealer's Daughter: how many more hits her gold will cover before her hearts are next. */
function GoldSkin() {
  const covers = useHud((w) => {
    const price = hitPrice(w.run) * (w.run.laws.includes('double') ? 2 : 1);
    return price ? Math.floor(Math.max(0, w.run.gold + w.goldEarned) / price) : -1;
  }, -1);
  const n = covers.value;
  if (n < 0) return null;
  return (
    <div class={`gold-skin${n ? '' : ' bare'}`} data-term="gold">
      <Icon name="coin" />
      <span>{n === 0 ? 'Next hit costs health' : `Gold covers ${n} hit${n === 1 ? '' : 's'}`}</span>
    </div>
  );
}

function Blood() {
  const { game } = useUi();
  const blood = useHud((w) => Math.min(PER_HEAL, Math.floor(w.player.blood)), 0);
  if (!worthShowing(game.meta.value, game.learned.value, 'blood', blood.value > 0)) return null;
  return (
    <div class="blood" data-term="blood" role="img" aria-label={`Blood ${blood.value} of ${PER_HEAL}. A full meter heals 1.`}>
      <SuitIcon suit="H" />
      <span class="segments">
        {Array.from({ length: PER_HEAL }, (_, i) => <i key={i} class={i < blood.value ? 'on' : ''} />)}
      </span>
    </div>
  );
}

function Dashes() {
  const key = useHud((w) => `${w.player.dashCharges}/${w.player.stats.dashCharges}`, '0/0');
  const [charges, max] = key.value.split('/').map(Number) as [number, number];
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef('');

  useHudEffect((w) => {
    const p = w.player;
    const step = p.dashCharges < p.stats.dashCharges ? Math.round((p.dashTimer / p.stats.dashRecharge) * 24) : 0;
    const next = `${p.dashCharges}:${step}`;
    if (next === shown.current || !ref.current) return;
    shown.current = next;
    ref.current.querySelectorAll<HTMLElement>('b').forEach((fill, i) => {
      fill.style.transform = `scaleX(${i < p.dashCharges ? 1 : i === p.dashCharges ? step / 24 : 0})`;
    });
  });

  return (
    <div class="dashes" data-term="dash" ref={ref} role="img" aria-label={`Dash ${charges} of ${max}`}>
      <Icon name="dash" />
      {Array.from({ length: max }, (_, i) => <i key={i} class={i < charges ? 'on' : ''}><b /></i>)}
    </div>
  );
}

/** The sidearm: how close the next shot is, or how many volleys are left in the snubs. */
function Sidearm() {
  const { game } = useUi();
  void game.rev.value;
  const id = game.run.value?.sidearm ?? 'peacemaker';
  const gun = sidearmById(id);
  const fill = useRef<HTMLElement>(null);
  const rounds = useHud((w) => { const g = gunStatus(w); return g.ready < 1 && g.rounds <= 0 ? -1 : g.rounds; }, 0);

  useHudEffect((w) => {
    if (fill.current) fill.current.style.transform = `scaleX(${Math.round(gunStatus(w).ready * 20) / 20})`;
  });

  return (
    <div class="sidearm-hud" data-term="sidearm" role="img" aria-label={`Sidearm: ${gun.name}${gun.mag ? `, ${Math.max(0, rounds.value)} of ${gun.mag} volleys` : ''}`}>
      <Icon name={gun.icon} />
      {gun.mag && rounds.value >= 0 ? (
        <span class="rounds">{Array.from({ length: gun.mag }, (_, i) => <i key={i} class={i < rounds.value ? 'on' : ''} />)}</span>
      ) : (
        <span class="reload"><b ref={fill} /></span>
      )}
      <small>{gun.name}</small>
    </div>
  );
}

const RANKS: Partial<Record<Rank, string>> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const SUITS: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };

/** The Card Counter's side-grade: the top of the deck, next draw first. */
function NextCards() {
  const { game } = useUi();
  void game.rev.value;
  const run = game.run.value;
  const next = useHud((w) => w.hand.draw.slice(-3).reverse().map((c) => `${c.rank}${c.suit}`).join(' '), '');
  if (!run?.sidegrade || run.character !== 'counter' || !next.value) return null;
  const cards = next.value.split(' ').map((c) => ({ rank: Number(c.slice(0, -1)) as Rank, suit: c.slice(-1) as Suit }));
  return (
    <p class="next-cards" data-term="deck" aria-label={`Next cards: ${cards.map((c) => `${RANKS[c.rank] ?? c.rank} of ${SUITS[c.suit]}`).join(', ')}`}>
      <small>Next</small>
      {cards.map((c, i) => <span key={i} aria-hidden="true">{RANKS[c.rank] ?? c.rank}<SuitIcon suit={c.suit} /></span>)}
    </p>
  );
}

function ViceStrip() {
  const { game } = useUi();
  void game.rev.value;
  const vices = game.run.value?.vices ?? [];
  const ref = useRef<HTMLUListElement>(null);

  useSignalEffect(() => {
    for (const e of game.events.value) {
      if (e.t !== 'viceTriggered' || game.settings.peek().reducedMotion) continue;
      ref.current?.querySelector(`[data-vice="${e.viceId}"]`)?.animate(
        [{ transform: 'scale(1.5)', background: 'var(--gold)' }, { transform: 'scale(1)' }],
        { duration: 320, easing: 'ease-out' },
      );
    }
  });

  return (
    <ul class={vices.length > 6 ? 'vice-strip tight' : 'vice-strip'} ref={ref} aria-label="Your vices" style={{ '--strip': columns(vices.length, 7) }}>
      {vices.map((v) => {
        const def = viceById(v.id);
        if (!def) return null;
        return <li key={v.id} data-vice={v.id} data-term={`vice:${v.id}`} class={`r-${def.rarity}`} aria-label={def.name}><ViceIcon icon={def.icon} rarity={def.rarity} /></li>;
      })}
    </ul>
  );
}

export function Vitals() {
  return (
    <div class="vitals-hud">
      <Health />
      <GoldSkin />
      <Blood />
      <Dashes />
      <Sidearm />
      <NextCards />
      <ViceStrip />
    </div>
  );
}

function BossBar({ name }: { name: string }) {
  const fill = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const peak = useRef(0);
  const shown = useRef(-1);

  useHudEffect((w) => {
    let hp = 0;
    let max = 0;
    for (const e of w.enemies) {
      if (!e.boss || e.dead) continue;
      hp += Math.max(0, e.hp);
      max += e.maxHp;
    }
    // Snake Eyes is two bodies: keep the full total after one of them falls.
    peak.current = Math.max(peak.current, max);
    const step = peak.current ? Math.round((hp / peak.current) * 200) : 0;
    if (step === shown.current || !fill.current) return;
    shown.current = step;
    fill.current.style.transform = `scaleX(${step / 200})`;
    bar.current?.setAttribute('aria-valuenow', String(Math.ceil(step / 2)));
  });

  return (
    <div class="boss" data-term="boss">
      <h2><Cut text={name} /></h2>
      <div class="boss-bar" ref={bar} role="progressbar" aria-label={`${name} health`} aria-valuemin={0} aria-valuemax={100}>
        <i ref={fill} />
      </div>
    </div>
  );
}

/** What a banner is explained as, by the rule it announces. */
const RULE_TERM: Record<string, string> = { 'obj:hold': 'hold', 'obj:hunt': 'hunt', 'obj:debt': 'debt-room', 'obj:lastorders': 'last-orders' };

/** The names of the powers the elites in the room carry: the signs over their heads say nothing by themselves. */
function Powers() {
  const key = useHud((w) => [...new Set(w.enemies.flatMap((e) => (e.dead || e.boss ? [] : e.affixes)))].sort().join(' '), '');
  if (!key.value) return null;
  return (
    <p class="powers">
      <span>Elite:</span>
      {key.value.split(' ').map((id) => <b key={id} class="term" data-term={id}>{entry(id)?.name ?? id}</b>)}
    </p>
  );
}

/** Real seconds a banner stands in full before it gives the table back. */
const BANNER_S = 6;

export function WaveOrBoss() {
  const boss = useHud((w) => w.enemies.find((e) => e.boss && !e.dead)?.kind ?? '', '');
  const wave = useHud((w) => (w.waves > 1 ? `${Math.max(1, w.wave)}/${w.waves}` : ''), '');
  const rule = useHud((w) => (w.rule ? `${w.rule.id}|${w.rule.name}|${w.rule.text}` : ''), '');
  const [ruleId = '', ruleName, ruleText = ''] = rule.value.split('|');
  const objective = ruleId.startsWith('obj:');
  // The marked door's own line is the small tag under the wave, which no other banner can push out.
  // Only while the room is undecided: once it is cleared the Ace is held, whether or not it was before.
  const marked = useHud((w) => (w.marked && w.status === 'fighting' ? (w.run.aces.includes(w.run.act) ? 'held' : 'open') : ''), '');
  const banner = rule.value && ruleId !== 'obj:door';
  // Read once, it shrinks to its name and count: a tall banner hides enemies and shots. A new rule stands in full again.
  const up = useRef({ world: null as object | null, key: '', at: 0 });
  const short = useHud((w) => {
    const key = w.rule ? `${w.rule.id}|${w.rule.name}` : '';
    if (up.current.world !== w || up.current.key !== key) up.current = { world: w, key, at: w.realTime };
    return w.realTime - up.current.at > BANNER_S;
  }, false);
  // The count at the end of an objective must never break across two lines.
  const [, lead = ruleText, count = ''] = /^(.*?)\s*(\d+s to go\.)$/.exec(ruleText) ?? [];
  const name = boss.value ? ENEMY_INFO[boss.value as keyof typeof ENEMY_INFO].name : '';

  return (
    <>
      {name ? <BossBar name={name} /> : wave.value && (
        <div class="wave" data-term="wave"><span>Wave</span><Cut text={wave.value} /></div>
      )}
      {marked.value && (
        <p class="ace-room" data-term="marked-door" role="status"><i aria-hidden="true">A</i> {marked.value === 'held' ? 'Ace room: you hold this Ace already' : 'Ace room: clear it to win the Ace'}</p>
      )}
      <Powers />
      {banner && (
        <div class={`rule${objective ? ' objective' : ''}${count ? ' counted' : ''}${short.value ? ' short' : ''}`} data-term={RULE_TERM[ruleId] ?? 'house-rule'} role={objective ? 'status' : 'alert'}>
          <b>{objective ? 'Objective' : 'House rule'}: {ruleName}</b>
          <span><span class="lead">{lead}</span>{count && <> <em>{count}</em></>}</span>
        </div>
      )}
    </>
  );
}

export function Purse() {
  const { game } = useUi();
  const gold = useHud((w) => Math.max(0, w.run.gold + w.goldEarned), 0);
  const discards = useHud((w) => w.hand.discardsLeft, 0);
  // What thieves still on the table are holding: killing one gives it back.
  const stolen = useHud<number>((w) => w.enemies.reduce((n, e) => n + (e.dead ? 0 : e.data.stolen ?? 0), 0), 0);
  const finger = useRef(false);
  const pause = (): void => { game.uiSound('click'); game.setPaused(true); };
  return (
    <div class="purse">
      <div class={`counter gold-counter${stolen.value ? ' robbed' : ''}`} data-term="gold" role="img" aria-label={`Gold ${gold.value}`}>
        <Icon name="coin" />
        <Cut text={gold.value} />
        {stolen.value > 0 && <span class="stolen" role="status">Thief took {stolen.value} gold. Kill it.</span>}
      </div>
      <div class="counter discard-counter" data-term="discard" data-full role="img" aria-label={`Discards left ${discards.value}`}>
        <span>Discards</span>
        <Cut text={discards.value} />
      </div>
      <button
        type="button" class="pause-button" aria-label={`Pause (${device.value === 'pad' ? prompt('pause') : 'Esc'})`}
        // A second finger never gets a click, so a finger pauses on the press; a mouse on the click, as ever.
        onPointerDown={(e) => { e.preventDefault(); finger.current = e.pointerType === 'touch'; if (finger.current) pause(); }}
        onClick={(e) => { if (!finger.current || e.detail === 0) pause(); }}
      >
        <Icon name="pause" />
      </button>
    </div>
  );
}
