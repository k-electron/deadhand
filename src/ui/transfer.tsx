import { useEffect, useState } from 'preact/hooks';
import { activeProfile } from '../run/profiles';
import { applyBundle, canUndo, exportCode, progressBefore, progressIn, readCode, undoMove, type Progress } from '../run/transfer';
import { CloudPointer } from './cloud/invite';
import { useUi } from './context';
import { useBoth } from './profiles';
import { Button, Modal } from './widgets';

let store: Storage | null = null;
let lasting = true;
/** `lasts` is false when the browser refuses to store anything and the game runs from memory. */
export function initTransfer(storage: Storage, lasts: boolean): void { store = storage; lasting = lasts; }

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
const describe = (p: Progress): string =>
  `${count(p.runs, 'run')}, ${count(p.wins, 'win')}, ${count(p.markers, 'marker')}${p.inRun ? ', and a run in progress' : ''}`;

/** Copy progress out as a code, or replace what is here with one. */
export function TransferModal() {
  const { close, open } = useUi();
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const [wrong, setWrong] = useState('');
  const two = useBoth();
  useEffect(() => {
    // Made ahead of the tap: iPhones refuse a copy that had to wait for anything.
    if (store) exportCode(store).then(setCode, () => setWrong('This browser is too old to make a code.'));
  }, []);
  if (!store) return null;
  const storage = store;
  const here = progressIn(storage);
  // A code is of one profile, so these words say which when both are in use, or it is Profile 2.
  const n = activeProfile();
  const rest = 3 - n;
  const say = two || n === 2;

  const copy = (): void => {
    navigator.clipboard.writeText(code).then(
      () => setSaid('Copied. Paste it where you want to play.'),
      () => setSaid('Copying was refused. Press and hold the code to copy it.'),
    );
  };
  const replace = (change: () => void): void => {
    try {
      change();
      location.reload();
    } catch (err) {
      setWrong((err as Error).message);
    }
  };
  const undo = (): void => open({
    id: 'confirm', title: 'Undo the last move', yes: 'Swap back', onYes: () => replace(() => undoMove(storage)),
    text: `${say ? `Profile ${n} now` : 'Here now'}: ${describe(here)}. From before the move: ${describe(progressBefore(storage))}. They swap places, so you can swap again.`,
  });
  const load = async (): Promise<void> => {
    setWrong('');
    if (!lasting) { setWrong('This browser is not saving anything right now, so a code cannot be kept here.'); return; }
    try {
      const { bundle, progress } = await readCode(text);
      open({
        id: 'confirm', title: 'Replace progress', yes: 'Replace',
        text: `${say ? `Profile ${n} holds` : 'Here now'}: ${describe(here)}. The code holds: ${describe(progress)}. ` +
          `It replaces everything ${say ? `in Profile ${n}. Profile ${rest} is not touched` : 'here'}. You can undo that from this same place.`,
        onYes: () => replace(() => applyBundle(storage, bundle)),
      });
    } catch (err) {
      setWrong((err as Error).message);
    }
  };

  return (
    <Modal title="Move progress" onClose={close} class="transfer">
      <p>{say ? `Profile ${n} holds ` : 'Here now: '}{describe(here)}.</p>
      <Button kind="primary" off={!code} onClick={copy}>Copy my code</Button>
      <input class="code" readOnly value={code} aria-label="Your code" onFocus={(e) => e.currentTarget.select()} />
      {two && <p class="quiet-note">A code holds one profile. To copy Profile {rest}, play it first.</p>}
      {said && <p role="status">{said}</p>}
      <label>
        <span>Or paste a code from another device</span>
        <textarea
          class="code" rows={3} value={text} autocomplete="off" autocapitalize="off" spellcheck={false}
          onInput={(e) => { setText(e.currentTarget.value); setWrong(''); }}
        />
      </label>
      {wrong && <p class="wrong" role="alert">{wrong}</p>}
      <Button off={!text.trim()} onClick={() => void load()}>Use this code</Button>
      {canUndo(storage) && <Button onClick={undo}>Undo the last move</Button>}
      {import.meta.env.VITE_PUTER_APP && <CloudPointer>To move without a code, sign in with</CloudPointer>}
    </Modal>
  );
}
