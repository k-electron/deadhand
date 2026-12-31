// The question: two saves, or one that is gone or broken, and the player says which stays. One design for all six.
// Nothing is chosen for them, and "Decide later" is where the ring starts.
import { useEffect, useRef, useState } from 'preact/hooks';
import { factsHere, factsIn, type Facts } from '../../cloud/peek';
import { little, sideOf, type Summary } from '../../cloud/side';
import type { Choice, Question } from '../../cloud/sync';
import { characterById } from '../../run/characters';
import { BEFORE, gather } from '../../run/transfer';
import { useUi } from '../context';
import { Button, Modal } from '../widgets';
import { declined, live } from './live';
import { Steady } from './parts';
import { shortName, stop, when, wordsFor } from './words';

interface Pick { choice: Choice; label: string; then: string }
interface Page { title: string; lead: string; also?: string; here?: Pick; cloud?: Pick; none?: string }

/** The engine keeps one copy: of what the last choice or move replaced. */
const UNDO = 'Move progress can bring it back ("Undo the last move") until a later choice or move takes its place.';

/** `keeps`: whether what is here would be kept. One with next to nothing in it does not push out an earlier copy. */
function page(q: Question, keeps: boolean): Page {
  const now = shortName(q.now ?? '') || 'another account';
  const was = shortName(q.was ?? '') || 'another account';
  const aside = (what: string): string =>
    keeps ? `${what} is set aside. ${UNDO}` : 'This device has no finished run or purchase yet, so no copy of it is kept.';
  switch (q.kind) {
    case 'first': return {
      title: 'Which save do you want?',
      lead: 'This device and your Puter account hold different progress. Nothing changes until you choose.',
      also: 'Characters, unlocks and things you have read about are kept from both. Markers, purchases, runs and wins come from the save you keep.',
      here: { choice: 'here', label: "Keep this device's save", then: `The cloud save is set aside on this device. ${UNDO}` },
      cloud: { choice: 'cloud', label: 'Keep the cloud save', then: aside("This device's save") },
    };
    case 'runs': return {
      title: 'Which run do you finish?',
      lead: 'This device and the cloud have different runs in progress, and only one can go on. Nothing changes until you choose.',
      also: 'Everything else from both is put together.',
      here: {
        choice: 'here', label: 'Finish this run',
        then: `The cloud run ends as if you had walked away from it, and pays what it earned. The cloud save as it is now is set aside on this device. ${UNDO}`,
      },
      cloud: {
        choice: 'cloud', label: 'Finish the cloud run',
        then: `This device's run ends as if you had walked away from it, and pays what it earned. ${aside("This device's save as it is now")}`,
      },
    };
    case 'account': return {
      title: 'A different Puter account',
      lead: `Nothing changes until you choose. Last time you were signed in to Puter as ${was}. You are now signed in as ${now}${stop(now)}`,
      here: {
        choice: 'bring', label: 'Copy this save to that account',
        then: q.cloud ? 'The save already in that account is replaced, and the game cannot bring it back.' : 'That account has no save yet, so nothing is replaced.',
      },
      ...(q.choices.includes('theirs') ? { cloud: { choice: 'theirs' as const, label: "Use that account's save", then: aside("This device's save") } } : { none: 'No save yet.' }),
    };
    case 'moved': return {
      title: 'Which save stays?',
      lead: "This device's save was replaced since it was last copied, for example with Move progress. Nothing changes until you choose.",
      here: {
        choice: 'replace', label: 'Keep the save that is here',
        then: q.cloud ? 'The cloud copy is replaced with it, and the game cannot bring the old copy back.' : 'A new cloud copy is made from it.',
      },
      ...(q.choices.includes('cloud') ? { cloud: { choice: 'cloud' as const, label: 'Go back to the cloud save', then: aside('The save that is here now') } } : { none: 'Nothing there.' }),
    };
    case 'gone': return {
      title: 'The cloud copy is gone',
      lead: 'It is no longer in your Puter account. It may have been deleted from another device. Your save here is fine.',
      here: { choice: 'upload', label: 'Make a new cloud copy', then: 'Nothing is replaced: there is no copy there now.' },
      none: 'Nothing there.',
    };
    case 'damaged': return {
      title: 'The cloud copy is broken',
      lead: 'The copy in your Puter account cannot be read. Your save here is fine.',
      here: { choice: 'replace', label: 'Replace it with this save', then: 'The broken copy is replaced. The game could not read it and cannot bring it back.' },
      none: 'Cannot be read.',
    };
  }
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const who = (id: Facts['characters'][number]): string => characterById(id).name.replace(/^The /, '');

function Card({ name, summary, facts, pick, none, busy, choose }: {
  name: string; summary: Summary | null; facts: Facts | null; pick: Pick | undefined; none: string | undefined; busy: boolean; choose(c: Choice): void;
}) {
  return (
    <section class="cloud-card" aria-label={name}>
      <h3>{name}</h3>
      {summary ? (
        <dl>
          <div><dd><b>{count(summary.runs, 'run')}</b> · <b>{count(summary.wins, 'win')}</b> · <b>{count(summary.markers, 'marker')}</b></dd></div>
          {facts && <div><dt>Characters</dt><dd>{facts.characters.map(who).join(', ')}</dd></div>}
          <div>
            <dt>Run in progress</dt>
            <dd>{facts?.run ? `${who(facts.run.character)}, ${facts.run.where}, ${count(facts.run.rooms, 'room')} cleared`
              : summary.run ? `${who(summary.run.character as Facts['characters'][number])}, act ${summary.run.act}, ${count(summary.run.rooms, 'room')} cleared` : 'None'}</dd>
          </div>
          {facts && <div><dt>Last run ended</dt><dd>{facts.lastRun ? when(facts.lastRun) : 'No run finished yet'}</dd></div>}
        </dl>
      ) : <p class="cloud-none">{none}</p>}
      {pick && <Button off={busy} onClick={() => choose(pick.choice)}>{pick.label}</Button>}
      {pick && <p class="then">{pick.then}</p>}
    </section>
  );
}

export function ChoiceModal() {
  const { close } = useUi();
  const sync = live!.sync;
  const status = sync.status.value;
  // The question stays up while the cloud is looked at again.
  const last = useRef<Question | null>(null);
  if (status.state === 'ask') last.current = status.question;
  const q = last.current;
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<Question | null>(null);
  const [again, setAgain] = useState(false);
  const [theirs, setTheirs] = useState<{ q: Question; facts: Facts | null } | null>(null);

  useEffect(() => {
    if (!q) return;
    let gone = false;
    void factsIn(live!.store.raw()).then((facts) => { if (!gone) setTheirs({ q, facts }); }, () => {});
    return () => { gone = true; };
  }, [q]);

  // Settled somewhere else, such as by another tab or because both now match: nothing left to ask.
  const settled = !q || (!busy && !asked && status.state !== 'ask' && status.state !== 'working');
  useEffect(() => { if (settled) close(); }, [settled]);
  if (!q || settled) return null;

  const choose = (choice: Choice): void => {
    setBusy(true);
    setAgain(false);
    if (choice === 'stop') declined();
    void q.answer(choice).then(() => {
      setBusy(false);
      const after = sync.status.peek();
      if (after.state === 'ask') { setAgain(true); return; }
      if (after.state === 'saved' || after.state === 'off') close();
      else setAsked(q);
    });
  };

  if (asked && !busy && status.state !== 'ask') {
    return (
      <Modal title="Cloud save" class="list cloud">
        <Steady view="after">
          <p role="status"><b>Your choice could not be finished.</b> If you are asked again, choose again.</p>
          <p>{wordsFor(status, live!.store.code()).long}</p>
          <Button kind="primary" autofocus onClick={close}>Close</Button>
        </Steady>
      </Modal>
    );
  }

  const keeps = !little(sideOf(gather(live!.storage), 0)) || live!.storage.getItem(BEFORE) === null;
  const p = page(q, keeps);
  const also = [p.also, 'Turning cloud save off changes neither save.'].filter(Boolean).join(' ');
  const here = factsHere(live!.storage);
  return (
    <Modal title={p.title} class="cloud choice">
      <Steady view={`${q.kind} ${busy}`}>
        <p class="cloud-lead">{p.lead}</p>
        {again && <p class="cloud-warn" role="alert">Something changed while you were choosing. Please look again.</p>}
        {busy && <p role="status"><b>Working…</b></p>}
        <div class="cloud-cards">
          <Card name="On this device" summary={q.here} facts={here} pick={p.here} none={undefined} busy={busy} choose={choose} />
          <Card name="In the cloud" summary={q.cloud} facts={theirs?.q === q ? theirs.facts : null} pick={p.cloud} none={p.none} busy={busy} choose={choose} />
        </div>
        <p class="cloud-note">{also}</p>
        <div class="cloud-row foot">
          <Button kind="primary" autofocus onClick={close}>Decide later</Button>
          <Button off={busy} onClick={() => choose('stop')}>Turn cloud save off</Button>
        </div>
      </Steady>
    </Modal>
  );
}
