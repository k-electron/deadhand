import { useSignal } from '@preact/signals';
import { served } from '../../run/bar';
import { characterById } from '../../run/characters';
import { contractFor, posted } from '../../run/contracts';
import { deckOf, EXTRA_DECKS, SIDEGRADES, standardDeck, type Deck } from '../../run/decks';
import {
  deckLevel, LEVEL_XP, levelOf, levelPrize, MAX_LEVEL, ownsDeck, ownsSidegrade,
} from '../../run/mastery';
import { CHARACTERS, ownsSidearm, SIDEARMS, sidearmById, STAKES } from '../../run/run';
import type { CharacterId, SidearmId } from '../../shared/types';
import { useColumns } from '../columns';
import { useUi } from '../context';
import { describes, Say } from '../describe';
import { newcomer } from '../disclose';
import { Cut } from '../glyphs';
import { Intro } from '../intro';
import { Icon } from '../icons';
import { Button, HpPips, Screen } from '../widgets';

const EMBLEM: Record<CharacterId, string> = { gunslinger: 'bullet', counter: 'eye', widow: 'heart', cheat: 'mask', undertaker: 'skull', heiress: 'coin' };

export function Setup() {
  const { game } = useUi();
  const meta = game.meta.value;
  const chosen = useSignal<CharacterId>(meta.characters.includes(meta.last.character) ? meta.last.character : 'gunslinger');
  const sidearm = useSignal<SidearmId>(ownsSidearm(meta, meta.last.sidearm) ? meta.last.sidearm : 'peacemaker');
  const decks = useSignal<Partial<Record<CharacterId, string>>>({ [meta.last.character]: meta.last.deckId });
  const sides = useSignal<Partial<Record<CharacterId, boolean>>>({ [meta.last.character]: meta.last.sidegrade });
  const stake = useSignal(0);
  const seed = useSignal('');

  const fresh = newcomer(meta);
  // Before the first run ends there is nothing to choose between locks, so they are not drawn.
  const seats = fresh ? CHARACTERS.filter((c) => meta.characters.includes(c.id)) : CHARACTERS;
  const anyStake = Object.values(meta.stakes).some((n) => n > 0);
  const top = meta.stakes[chosen.value] ?? 0;
  const level = Math.min(stake.value, top);
  const who = chosen.value;
  const picked = decks.value[who] ?? 'standard';
  const deck = ownsDeck(meta, who, picked) ? deckOf(who, picked) : standardDeck(who);
  const side = ownsSidegrade(meta, who) && !!sides.value[who];
  const start = () => game.startRun({
    character: who, sidearm: sidearm.value, deckId: deck.id, sidegrade: side, stake: level, seed: seed.value.trim() || undefined,
  });
  const gun = sidearmById(sidearm.value);
  const { drink, grip } = served(meta);
  // Only the ones whose contract is up: a goal that cannot be met yet would only mislead.
  const up = posted(meta);
  const locked = SIDEARMS.filter((g) => !ownsSidearm(meta, g.id) && up.some((x) => x.reward === `sidearm:${g.id}`));
  const guns = useColumns<HTMLDivElement>();

  return (
    <Screen name={fresh ? 'setup fresh' : 'setup'} title="New run" sub="Pick who sits down." onBack={() => game.goto('title')} foot={(
      <div class="start-bar">
        {game.hasSavedRun.value && <p class="warn">Starting abandons your saved run.</p>}
        <Button kind="primary" class="big start" autofocus onClick={start}><Cut text="Start run" /></Button>
      </div>
    )}>
      <div class="characters" role="group" aria-label="Character">
        {seats.map((c) => {
          const locked = !meta.characters.includes(c.id);
          const on = chosen.value === c.id;
          return (
            <button
              key={c.id}
              type="button"
              class={`sheet character${on ? ' on' : ''}${locked ? ' locked' : ''}`}
              aria-pressed={on}
              aria-disabled={locked || undefined}
              onClick={() => {
                if (locked) { game.uiSound('deny'); return; }
                game.uiSound('card');
                chosen.value = c.id;
              }}
            >
              <span class="emblem"><Icon name={locked ? 'lock' : EMBLEM[c.id]} /></span>
              <span class="who"><Cut text={c.name.replace(/^The /, '')} /></span>
              {locked ? (
                <span class="unlock"><b>Locked</b>{contractFor(`character:${c.id}`)?.goal}</span>
              ) : (
                <>
                  {!fresh && <span class="level">Level {levelOf(meta, c.id)}</span>}
                  <HpPips hp={c.hp} max={c.hp} label={`${c.hp} health`} />
                  <span class="passive"><Say text={c.passive} /></span>
                  <span class="blurb">{c.blurb}</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      {seats.length < CHARACTERS.length && <p class="note more">More take a seat as you play.</p>}

      <fieldset class="loadout">
        <legend>Sidearm</legend>
        <p class="pick-lead">Your gun. It fires by itself.</p>
        <div class="pick-row" ref={guns}>
          {SIDEARMS.filter((g) => !fresh || ownsSidearm(meta, g.id)).map((g) => {
            const locked = !ownsSidearm(meta, g.id);
            const on = sidearm.value === g.id;
            return (
              <button
                key={g.id}
                type="button"
                class={`pick-chip${on ? ' on' : ''}`}
                aria-pressed={on}
                aria-disabled={locked || undefined}
                aria-label={`${g.name}${locked ? ', locked' : ''}`}
                {...describes(
                  <>
                    <strong>{g.name}</strong>
                    {locked && <em>locked</em>}
                    <p><Say text={locked
                      ? (up.some((x) => x.reward === `sidearm:${g.id}`) ? contractFor(`sidearm:${g.id}`)!.marked : 'Its contract goes up on the board as you play.')
                      : `${g.desc} ${g.tip}`} /></p>
                  </>,
                )}
                onClick={() => {
                  if (locked) { game.uiSound('deny'); return; }
                  game.uiSound('card');
                  sidearm.value = g.id;
                }}
              >
                <Icon name={locked ? 'lock' : g.icon} />
                <span>{g.name}</span>
              </button>
            );
          })}
        </div>
        <p class="pick-text" aria-live="polite"><b>{gun.name}.</b> <Say text={gun.desc} /> <em>{gun.tip}</em></p>
        {!fresh && SIDEARMS.some((g) => !ownsSidearm(meta, g.id)) && (
          <ul class="pick-locked">
            {locked.map((g) => <li key={g.id}><b>{g.name}:</b> <Say text={contractFor(`sidearm:${g.id}`)!.marked} /></li>)}
            {locked.length < SIDEARMS.filter((g) => !ownsSidearm(meta, g.id)).length && (
              <li><Say text={`${locked.length ? 'The rest go' : 'Locked ones go'} up on the [contracts|contracts] board as you play.`} /></li>
            )}
          </ul>
        )}
      </fieldset>

      {!fresh && <Loadout
        who={who}
        deck={deck.id}
        side={side}
        onDeck={(id) => { decks.value = { ...decks.peek(), [who]: id }; }}
        onSide={(on) => { sides.value = { ...sides.peek(), [who]: on }; }}
      />}

      <div class="setup-foot">
        {anyStake && <fieldset class="stakes">
          <legend><Say text="[stake|Stake]" /></legend>
          <Intro id="stake" />
          <div class="stake-row">
            {STAKES.map((s) => (
              <button
                key={s.level}
                type="button"
                class={`chip${level === s.level ? ' on' : ''}`}
                aria-pressed={level === s.level}
                aria-disabled={s.level > top || undefined}
                aria-label={`Stake ${s.level}, ${s.name}${s.level > top ? ', locked' : ''}`}
                onClick={() => {
                  if (s.level > top) { game.uiSound('deny'); return; }
                  game.uiSound('click');
                  stake.value = s.level;
                }}
              >
                {s.level > top ? <Icon name="lock" /> : <Cut text={s.level} />}
              </button>
            ))}
          </div>
          <p class="stake-text" aria-live="polite">
            <b>{STAKES[level]!.name}.</b> {STAKES[level]!.text}
            {level > 1 && ' Every lower stake applies too.'}
            {top < STAKES.length - 1 && <em> Win at stake {top} to unlock the next.</em>}
          </p>
        </fieldset>}

        <div class="deal">
          {(drink || grip) && (
            <p class="served"><Say text={[drink && `[bar|Drink]: ${drink.name}.`, grip && `[gunsmith|Grip]: ${grip.name}.`].filter(Boolean).join(' ')} /></p>
          )}
          <label class="seed">
            <span><Say text="[seed|Seed] (optional)" /></span>
            <input
              type="text" value={seed.value} maxLength={24} autocomplete="off" spellcheck={false} placeholder="Random" enterkeyhint="go"
              onInput={(e) => { seed.value = e.currentTarget.value; }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat) start(); }}
            />
          </label>
        </div>
      </div>
    </Screen>
  );
}

/** The character's level, and what it has opened: another deck, and a side-grade to take or leave. */
function Loadout(p: {
  who: CharacterId; deck: string; side: boolean; onDeck(id: string): void; onSide(on: boolean): void;
}) {
  const { game } = useUi();
  const meta = game.meta.value;
  const level = levelOf(meta, p.who);
  const xp = meta.mastery[p.who] ?? 0;
  const all = [standardDeck(p.who), ...EXTRA_DECKS[p.who]];
  const shown = deckOf(p.who, p.deck);
  const row = useColumns<HTMLDivElement>();
  const up = posted(meta);
  /** How to get a locked deck, or null when nothing yet points at it. */
  const how = (d: Deck): string | null => {
    const need = deckLevel(p.who, d);
    if (need) return `Reach level ${need}.`;
    const x = contractFor(`deck:${d.id}`);
    return x && up.includes(x) ? x.marked : null;
  };
  const side = SIDEGRADES[p.who];
  const sideOpen = ownsSidegrade(meta, p.who);
  const locked = all.filter((d) => !ownsDeck(meta, p.who, d.id) && how(d));
  // With one deck and no side-grade there is nothing to pick, only a level to watch.
  const choice = sideOpen || all.some((d) => d.id !== 'standard' && ownsDeck(meta, p.who, d.id));

  return (
    <fieldset class="loadout">
      <legend><Say text={`[character-level|Level] ${level}: ${characterById(p.who).name}`} /></legend>
      <p class="mastery-line">
        {level < MAX_LEVEL
          ? <Say text={`${xp} of ${LEVEL_XP[level]} [character-level|XP]. Level ${level + 1} gives ${levelPrize(p.who, level + 1)}.`} />
          : 'Mastered.'}
      </p>
      {sideOpen && <Intro id="sidegrade" />}
      {choice && <><div class="pick-row" ref={row}>
        {all.filter((d) => ownsDeck(meta, p.who, d.id) || how(d)).map((d) => {
          const shut = !ownsDeck(meta, p.who, d.id);
          return (
            <button
              key={d.id}
              type="button"
              class={`pick-chip${p.deck === d.id ? ' on' : ''}`}
              aria-pressed={p.deck === d.id}
              aria-disabled={shut || undefined}
              aria-label={`${d.name}${shut ? ', locked' : ''}`}
              {...describes(<><strong>{d.name}</strong>{shut && <em>locked</em>}<p><Say text={shut ? how(d)! : d.desc} /></p></>)}
              onClick={() => {
                if (shut) { game.uiSound('deny'); return; }
                game.uiSound('card');
                p.onDeck(d.id);
              }}
            >
              <Icon name={shut ? 'lock' : 'card'} />
              <span>{d.name}</span>
            </button>
          );
        })}
        {sideOpen && <button
          type="button"
          class={`pick-chip side${p.side ? ' on' : ''}`}
          aria-pressed={p.side}
          aria-label={`Side-grade ${side.name}`}
          {...describes(<><strong>{side.name}</strong><em>side-grade</em><p><Say text={side.desc} /></p></>)}
          onClick={() => {
            game.uiSound('card');
            p.onSide(!p.side);
          }}
        >
          <Icon name="star" />
          <span>{side.name}</span>
        </button>}
      </div>
      <p class="pick-text" aria-live="polite">
        <b>{shown.name}.</b> <Say text={shown.desc} />
        {sideOpen && <em> <Say text={`[side-grade|Side-grade] ${p.side ? 'on' : 'off'}: ${side.desc}`} /></em>}
      </p>
      {locked.length > 0 && (
        <ul class="pick-locked">
          {locked.map((d) => <li key={d.id}><b>{d.name}:</b> <Say text={how(d)!} /></li>)}
        </ul>
      )}</>}
    </fieldset>
  );
}
