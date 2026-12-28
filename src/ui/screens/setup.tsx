import { useSignal } from '@preact/signals';
import { served } from '../../run/bar';
import { characterById } from '../../run/characters';
import { contractFor, posted } from '../../run/contracts';
import { deckOf, EXTRA_DECKS, SIDEGRADES, standardDeck, type Deck } from '../../run/decks';
import {
  deckLevel, LEVEL_XP, levelOf, levelPrize, MAX_LEVEL, ownsDeck, ownsSidegrade, SIDEGRADE_LEVEL,
} from '../../run/mastery';
import { CHARACTERS, ownsSidearm, SIDEARMS, sidearmById, STAKES } from '../../run/run';
import type { CharacterId, SidearmId } from '../../shared/types';
import { useUi } from '../context';
import { Cut } from '../glyphs';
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

  return (
    <Screen name="setup" title="New run" sub="Pick who sits down." onBack={() => game.goto('title')}>
      <div class="characters" role="group" aria-label="Character">
        {CHARACTERS.map((c) => {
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
                  <span class="level">Level {levelOf(meta, c.id)}</span>
                  <HpPips hp={c.hp} max={c.hp} label={`${c.hp} health`} />
                  <span class="passive">{c.passive}</span>
                  <span class="blurb">{c.blurb}</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      <fieldset class="loadout">
        <legend>Sidearm</legend>
        <div class="pick-row">
          {SIDEARMS.map((g) => {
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
        <p class="pick-text" aria-live="polite"><b>{gun.name}.</b> {gun.desc} <em>{gun.tip}</em></p>
        {SIDEARMS.some((g) => !ownsSidearm(meta, g.id)) && (
          <ul class="pick-locked">
            {locked.map((g) => <li key={g.id}><b>{g.name}:</b> {contractFor(`sidearm:${g.id}`)?.goal}</li>)}
            {locked.length < SIDEARMS.filter((g) => !ownsSidearm(meta, g.id)).length && (
              <li>{locked.length ? 'The rest go' : 'Locked ones go'} up on the contracts board as you play.</li>
            )}
          </ul>
        )}
      </fieldset>

      <Loadout
        who={who}
        deck={deck.id}
        side={side}
        onDeck={(id) => { decks.value = { ...decks.peek(), [who]: id }; }}
        onSide={(on) => { sides.value = { ...sides.peek(), [who]: on }; }}
      />

      <div class="setup-foot">
        <fieldset class="stakes">
          <legend>Stake</legend>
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
        </fieldset>

        <div class="deal">
          {(drink || grip) && (
            <p class="served">{[drink && `Drink: ${drink.name}.`, grip && `Grip: ${grip.name}.`].filter(Boolean).join(' ')}</p>
          )}
          <label class="seed">
            <span>Seed (optional)</span>
            <input
              type="text" value={seed.value} maxLength={24} autocomplete="off" spellcheck={false} placeholder="Random"
              onInput={(e) => { seed.value = e.currentTarget.value; }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat) start(); }}
            />
          </label>
        </div>
      </div>
      <div class="start-bar">
        {game.hasSavedRun.value && <p class="warn">Starting abandons your saved run.</p>}
        <Button kind="primary" class="big start" autofocus onClick={start}><Cut text="Start run" /></Button>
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
  const up = posted(meta);
  /** How to get a locked deck, or null when nothing yet points at it. */
  const how = (d: Deck): string | null => {
    const need = deckLevel(p.who, d);
    if (need) return `Reach level ${need}.`;
    const x = contractFor(`deck:${d.id}`);
    return x && up.includes(x) ? x.goal : null;
  };
  const side = SIDEGRADES[p.who];
  const sideOpen = ownsSidegrade(meta, p.who);
  const locked = all.filter((d) => !ownsDeck(meta, p.who, d.id) && how(d));

  return (
    <fieldset class="loadout">
      <legend>Level {level}: {characterById(p.who).name}</legend>
      <p class="mastery-line">
        {level < MAX_LEVEL
          ? `${xp} of ${LEVEL_XP[level]} XP. Level ${level + 1} gives ${levelPrize(p.who, level + 1)}.`
          : 'Mastered.'}
      </p>
      <div class="pick-row">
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
        <button
          type="button"
          class={`pick-chip side${p.side ? ' on' : ''}`}
          aria-pressed={p.side}
          aria-disabled={!sideOpen || undefined}
          aria-label={`Side-grade ${side.name}${sideOpen ? '' : ', locked'}`}
          onClick={() => {
            if (!sideOpen) { game.uiSound('deny'); return; }
            game.uiSound('card');
            p.onSide(!p.side);
          }}
        >
          <Icon name={sideOpen ? 'star' : 'lock'} />
          <span>{side.name}</span>
        </button>
      </div>
      <p class="pick-text" aria-live="polite">
        <b>{shown.name}.</b> {shown.desc}
        <em> Side-grade {p.side ? 'on' : 'off'}: {side.desc}</em>
      </p>
      {(locked.length > 0 || !sideOpen) && (
        <ul class="pick-locked">
          {locked.map((d) => <li key={d.id}><b>{d.name}:</b> {how(d)}</li>)}
          {!sideOpen && <li><b>{side.name}:</b> Reach level {SIDEGRADE_LEVEL}.</li>}
        </ul>
      )}
    </fieldset>
  );
}
