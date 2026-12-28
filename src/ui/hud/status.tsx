import { useRef } from 'preact/hooks';
import { viceById } from '../../run/vices';
import { TUNING } from '../../sim/config';
import { ENEMY_INFO } from '../../sim/enemies';
import { useSignalEffect } from '@preact/signals';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Icon, SuitIcon, ViceIcon } from '../icons';
import { HpPips } from '../widgets';
import { useHud, useHudEffect } from './use-hud';

const PER_HEAL = TUNING.blood.perHeal;

function Health() {
  const key = useHud((w) => `${w.player.hp}/${w.player.maxHp}`, '0/0');
  const [hp, max] = key.value.split('/').map(Number) as [number, number];
  return <HpPips hp={hp} max={max} />;
}

function Blood() {
  const blood = useHud((w) => Math.min(PER_HEAL, Math.floor(w.player.blood)), 0);
  return (
    <div class="blood" role="img" aria-label={`Blood ${blood.value} of ${PER_HEAL}. A full meter heals 1.`}>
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
    <div class="dashes" ref={ref} role="img" aria-label={`Dash ${charges} of ${max}`}>
      <Icon name="dash" />
      {Array.from({ length: max }, (_, i) => <i key={i} class={i < charges ? 'on' : ''}><b /></i>)}
    </div>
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
    <ul class="vice-strip" ref={ref} aria-label="Your vices">
      {vices.map((v) => {
        const def = viceById(v.id);
        if (!def) return null;
        return <li key={v.id} data-vice={v.id} class={`r-${def.rarity}`} aria-label={def.name}><ViceIcon icon={def.icon} rarity={def.rarity} /></li>;
      })}
    </ul>
  );
}

export function Vitals() {
  return (
    <div class="vitals-hud">
      <Health />
      <Blood />
      <Dashes />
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
    <div class="boss">
      <h2><Cut text={name} /></h2>
      <div class="boss-bar" ref={bar} role="progressbar" aria-label={`${name} health`} aria-valuemin={0} aria-valuemax={100}>
        <i ref={fill} />
      </div>
    </div>
  );
}

export function WaveOrBoss() {
  const boss = useHud((w) => w.enemies.find((e) => e.boss && !e.dead)?.kind ?? '', '');
  const wave = useHud((w) => (w.waves > 1 ? `${Math.max(1, w.wave)}/${w.waves}` : ''), '');
  const rule = useHud((w) => (w.rule ? `${w.rule.name}|${w.rule.text}` : ''), '');
  const [ruleName, ruleText] = rule.value.split('|');
  const name = boss.value ? ENEMY_INFO[boss.value as keyof typeof ENEMY_INFO].name : '';

  return (
    <>
      {name ? <BossBar name={name} /> : wave.value && (
        <div class="wave"><span>Wave</span><Cut text={wave.value} /></div>
      )}
      {rule.value && (
        <div class="rule" role="alert">
          <b>House rule: {ruleName}</b>
          <span>{ruleText}</span>
        </div>
      )}
    </>
  );
}

export function Purse() {
  const { game } = useUi();
  const gold = useHud((w) => Math.max(0, w.run.gold + w.goldEarned), 0);
  const discards = useHud((w) => w.hand.discardsLeft, 0);
  return (
    <div class="purse">
      <div class="counter gold-counter" role="img" aria-label={`Gold ${gold.value}`}>
        <Icon name="coin" />
        <Cut text={gold.value} />
      </div>
      <div class="counter" role="img" aria-label={`Discards left ${discards.value}`}>
        <span>Discards</span>
        <Cut text={discards.value} />
      </div>
      <button type="button" class="pause-button" aria-label="Pause (Esc)" onPointerDown={(e) => e.preventDefault()} onClick={() => { game.uiSound('click'); game.setPaused(true); }}>
        <Icon name="pause" />
      </button>
    </div>
  );
}
