// The room between runs: a place to go for each thing you can do, and someone with a word about it.
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { unread } from '../../codex';
import { isOpen, ROOMS, served, type RoomId } from '../../run/bar';
import { CONTRACTS } from '../../run/contracts';
import { nextLine, SPEAKERS, type Speaker } from '../../run/story';
import { openCodex } from '../codex/door';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Button, Screen, Stat } from '../widgets';
import { Art, Bust } from './parlour-art';

/** One line per visit: it is marked heard as it is shown, and stays put while you are here. */
export function Says({ who }: { who: Speaker }) {
  const { game } = useUi();
  const [line] = useState(() => nextLine(game.meta.peek(), who));
  useEffect(() => game.hear(line.id), [line.id]);
  return (
    <figure class="says">
      <Bust who={who} />
      <div>
        <blockquote>{line.text}</blockquote>
        <figcaption>{SPEAKERS[who].name}, {SPEAKERS[who].role}</figcaption>
      </div>
    </figure>
  );
}

export function Parlour() {
  const ui = useUi();
  const { game } = ui;
  const meta = game.meta.value;
  const fresh = unread(meta).length;
  // The count at the top explains itself to a finger or a mouse, so it has to have been met.
  useEffect(() => game.meet(['markers', 'parlour']), []);
  const { drink, grip } = served(meta);
  // Whoever is at the door changes with the runs; a shut room has nobody in it.
  const [host] = useState<Speaker>(() => {
    const m = game.meta.peek();
    const home: Speaker[] = ['clerk'];
    if (isOpen(m, 'bar')) home.push('mags');
    if (isOpen(m, 'gunsmith')) home.push('ott');
    return home[m.runs % home.length]!;
  });

  // Restoring a room removes the button that was focused; focus follows to the room it opened.
  const [opened, setOpened] = useState<RoomId | null>(null);
  useLayoutEffect(() => {
    if (opened) document.querySelector<HTMLElement>(`[data-place="${opened}"]`)?.focus();
  }, [opened]);

  const place = (id: 'board' | 'perks' | RoomId, name: string, note: string, first = false) => (
    <li class="place">
      <button type="button" data-place={id} data-autofocus={first || undefined} onClick={() => { game.uiSound('click'); game.goto(id); }}>
        <Art kind={id} />
        <span class="plaque"><Cut text={name} /></span>
        <small>{note}</small>
      </button>
    </li>
  );
  const shut = (id: RoomId) => {
    const room = ROOMS[id];
    const short = meta.markers < room.cost;
    return (
      <li class="place shut">
        <div>
          <Art kind={id} shut />
          <span class="plaque"><Cut text={room.name} /></span>
          <small>{room.opens}</small>
          <Button
            off={short}
            onClick={() => { game.restoreRoom(id); setOpened(id); }}
            label={`Restore ${room.name} for ${room.cost} markers${short ? ', not enough markers' : ''}`}
          >
            {short ? 'Needs' : 'Restore:'} <span class="nowrap">{room.cost} markers</span>
          </Button>
        </div>
      </li>
    );
  };

  return (
    <Screen
      name="parlour"
      title="The Parlour"
      onBack={() => game.goto('title')}
      aside={<span data-term="markers"><Stat icon="token" value={meta.markers} label="markers" /></span>}
    >
      <Says who={host} />
      <ul class="parlour-room" aria-label="Places">
        {place('board', 'Contracts', `${meta.contracts.length} of ${CONTRACTS.length} done`, true)}
        {isOpen(meta, 'bar') ? place('bar', 'The Bar', drink ? `Pouring: ${drink.name}` : 'Nothing poured') : shut('bar')}
        {isOpen(meta, 'gunsmith') ? place('gunsmith', 'Gunsmith', grip ? `Fitted: ${grip.name}` : 'Stock grip') : shut('gunsmith')}
        <li class="place">
          <button type="button" data-place="codex" aria-label={fresh ? `Codex, ${fresh} new` : undefined} onClick={() => openCodex(ui)}>
            <Art kind="codex" />
            <span class="plaque"><Cut text="Codex" /></span>
            <small>What things mean{fresh > 0 && <> <em class="codex-new">{fresh} new</em></>}</small>
          </button>
        </li>
        {place('perks', 'Ledger', 'Spend markers on perks')}
      </ul>
    </Screen>
  );
}
