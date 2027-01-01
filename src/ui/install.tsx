import { install, offlineReady, promptInstall, updateNow, updateReady } from '../pwa';
import { inUse } from '../run/profiles';
import { CloudRow } from './cloud/gate';
import { CloudPointer, useOffering } from './cloud/invite';
import { anything } from './cloud/rules';
import { useUi } from './context';
import { other, useBoth } from './profiles';
import { Button, Modal } from './widgets';

const canInstall = (): boolean => install.value === 'prompt' || install.value === 'ios' || install.value === 'menu';

/** On the title: a waiting update, or the way to the home screen. Nothing once neither applies. */
export function InstallRow() {
  const { game, open } = useUi();
  // One offer to a visit, and keeping the save safe goes first. Settings still has this one.
  const offering = import.meta.env.VITE_PUTER_APP ? useOffering() : false;
  // An empty profile beside one in use has the longer menu of someone new, with the button under it: no room for this.
  const empty = !anything(game.meta.value, game.hasSavedRun.value) && inUse(other.value);
  if (updateReady.value) {
    return <div class="menu-row"><Button kind="primary" onClick={updateNow}>New version ready. Restart</Button></div>;
  }
  if (offering || empty || !game.touch.value || !canInstall()) return null;
  return <div class="menu-row"><Button onClick={() => open({ id: 'install' })}>Add to home screen</Button></div>;
}

/** The app's rows in Settings. Moving progress replaces it, so only from the title. */
export function AppButtons() {
  const { game, open } = useUi();
  return (
    <>
      {canInstall() && <Button onClick={() => open({ id: 'install' })}>Add to home screen</Button>}
      {game.screen.value.id === 'title' && <Button onClick={() => open({ id: 'transfer' })}>Move progress</Button>}
      {/* What it asks can only be taken in at the title, so that is the only place it is offered. */}
      {import.meta.env.VITE_PUTER_APP && game.screen.value.id === 'title' && <CloudRow />}
    </>
  );
}

export function InstallModal() {
  const { game, open, close } = useUi();
  const how = install.value;
  const meta = game.meta.value;
  const progress = meta.runs > 0 || game.hasSavedRun.value;
  const two = useBoth();
  return (
    <Modal title="Add to home screen" onClose={close} class="install">
      <p>It opens full screen, starts faster and plays without a connection.</p>
      {how === 'prompt' && <Button kind="primary" onClick={() => void promptInstall()}>Install</Button>}
      {how === 'ios' && (
        <ol>
          <li>Open this page in Safari and tap <b>Share</b>.</li>
          <li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
          <li>Open Deadhand from its new icon.</li>
        </ol>
      )}
      {how === 'menu' && <p>Open your browser's menu and tap <b>Install app</b> or <b>Add to Home screen</b>.</p>}
      {how === 'installed' && <p><b>Done.</b> Open Deadhand from its icon.</p>}
      {how === 'ios' && progress && (
        <>
          <p><b>Your progress does not follow by itself:</b> an iPhone keeps the app's saves apart from Safari's. Copy a code here first, then paste it in the app.{two && ' Each profile needs its own code.'}</p>
          {game.screen.value.id === 'title'
            ? <Button onClick={() => { close(); open({ id: 'transfer' }); }}>Move progress</Button>
            : <p>You will find Move progress on the title screen, under Settings.</p>}
        </>
      )}
      {import.meta.env.VITE_PUTER_APP && progress && how !== 'installed' && (
        <CloudPointer>You can also keep a copy of your save online:</CloudPointer>
      )}
      {offlineReady.value && <p class="quiet-note">Ready to play offline.</p>}
    </Modal>
  );
}
