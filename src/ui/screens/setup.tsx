import { useSignal } from '@preact/signals';
import { CHARACTERS, STAKES } from '../../run/run';
import type { CharacterId } from '../../shared/types';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Icon } from '../icons';
import { Button, HpPips, Screen } from '../widgets';

const EMBLEM: Record<CharacterId, string> = { gunslinger: 'bullet', counter: 'eye', widow: 'heart', cheat: 'mask' };

export function Setup() {
  const { game } = useUi();
  const meta = game.meta.value;
  const chosen = useSignal<CharacterId>('gunslinger');
  const stake = useSignal(0);
  const seed = useSignal('');

  const top = meta.stakes[chosen.value] ?? 0;
  const level = Math.min(stake.value, top);
  const start = () => game.startRun({ character: chosen.value, stake: level, seed: seed.value.trim() || undefined });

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
              data-autofocus={on || undefined}
              onClick={() => {
                if (locked) { game.uiSound('deny'); return; }
                game.uiSound('card');
                chosen.value = c.id;
              }}
            >
              <span class="emblem"><Icon name={locked ? 'lock' : EMBLEM[c.id]} /></span>
              <span class="who"><Cut text={c.name.replace(/^The /, '')} /></span>
              {locked ? (
                <span class="unlock"><b>Locked</b>{c.unlock}</span>
              ) : (
                <>
                  <HpPips hp={c.hp} max={c.hp} label={`${c.hp} health`} />
                  <span class="passive">{c.passive}</span>
                  <span class="blurb">{c.blurb}</span>
                </>
              )}
            </button>
          );
        })}
      </div>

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
          <label class="seed">
            <span>Seed (optional)</span>
            <input
              type="text" value={seed.value} maxLength={24} autocomplete="off" spellcheck={false} placeholder="Random"
              onInput={(e) => { seed.value = e.currentTarget.value; }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.repeat) start(); }}
            />
          </label>
          <Button kind="primary" class="big start" onClick={start}><Cut text="Start run" /></Button>
          {game.hasSavedRun.value && <p class="warn">Starting abandons your saved run.</p>}
        </div>
      </div>
    </Screen>
  );
}
