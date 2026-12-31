// The Cloud save sheet, reached from Settings and from the sign on the title.
import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { isIos } from '../../pwa';
import { useUi } from '../context';
import { Button, Modal } from '../widgets';
import {
  cancelSignIn, changed, deleteCopy, leave, leftSheet, live, pressSignIn, removal, signedIn, signing, stored, syncNow, tried, turnOff, turnOn, wanted,
} from './live';
import { CloudMark, Steady } from './parts';
import { shortName, stop, wordsFor } from './words';

const homeScreenApple = (): boolean =>
  isIos() && ((navigator as { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches);

const TRIED = {
  closed: 'The Puter window closed before sign-in finished. Nothing has changed.',
  blocked: 'Your browser stopped the Puter window from opening. Allow pop-ups for this page, then try again.',
  pad: 'Your browser opens that window only for a click, a tap or a key press, not for a controller. Press the button again one of those ways.',
  'timed-out': 'Sign-in took too long, so it was stopped. Nothing has changed.',
  unavailable: 'Sign-in cannot start here. Check that you are online and your browser is up to date.',
};

/** Why a deletion that was asked for did not happen. */
function Kept() {
  const why = removal.value;
  if (why !== 'tab' && why !== 'account' && why !== 'failed') return null;
  const name = shortName(stored().name);
  return (
    <p class="cloud-warn" role="alert">
      {why === 'tab' ? 'Another tab of the game is using cloud save, so nothing was deleted. Try again in a minute.'
        : why === 'account'
          ? <>Nothing was deleted. This copy is in another Puter account than the one you are signed in to. To delete it, sign out, then sign in{name ? <> as <bdi>{name}</bdi></> : ' to that one'}{stop(name)}</>
          : 'The cloud copy was not deleted. Try again later.'}
    </p>
  );
}

/** The window could not answer here, and Move progress does the job without it. */
const another = (): boolean => (tried.value === 'closed' || tried.value === 'timed-out') && homeScreenApple();

function Tried() {
  const { open } = useUi();
  const how = tried.value;
  if (!how) return null;
  return (
    <>
      <p class="cloud-warn" role="alert">{TRIED[how]}</p>
      {another() && (
        <>
          <p>In the app on your home screen, Puter's window may not be able to answer. Move progress works without signing in.</p>
          <Button kind="primary" onClick={() => open({ id: 'transfer' })}>Move progress</Button>
        </>
      )}
    </>
  );
}

function Signing() {
  return (
    <>
      <p role="status"><b>Signing in.</b> Finish in the Puter window.</p>
      <div class="cloud-row">
        <Button kind="primary" autofocus onClick={pressSignIn}>Show the window</Button>
        <Button onClick={cancelSignIn}>Cancel</Button>
      </div>
    </>
  );
}

function Off({ token }: { token: boolean }) {
  const { open } = useUi();
  const gone = removal.value;
  const linked = stored().linked;
  // Once a try has been made this has been read, and what came of it needs the room.
  const again = !!tried.value || !!gone;
  return (
    <>
      {!again && (
        <>
          <p>Optional. Cloud save keeps a copy of your save in your own free Puter account, so you can go on with it on another device.</p>
          <p>Puter is a separate company. Signing in means using their account, under their terms.</p>
        </>
      )}
      {gone === 'done' && <p class="cloud-warn" role="status">The cloud copy is deleted and cloud save is off. Your save is still on this device.</p>}
      <Kept />
      <Tried />
      <Button kind={another() ? undefined : 'primary'} autofocus={!another()} onClick={token ? () => void turnOn() : pressSignIn}>
        {token ? 'Turn on cloud save' : 'Sign in with Puter'}
      </Button>
      <p class="cloud-note">
        {again ? 'Signing in uses Puter, a separate company, under their terms. ' : token ? '' : 'Puter opens in a small window. '}
        You can turn cloud save off at any time, and your save stays on this device.
      </p>
      {token && (
        <div class="cloud-row">
          <Button onClick={leave}>Sign out</Button>
          {linked && <Button onClick={() => open({ id: 'cloud-delete' })}>Delete the cloud copy</Button>}
        </div>
      )}
    </>
  );
}

function On({ token }: { token: boolean }) {
  const { open } = useUi();
  const sync = live!.sync;
  const status = sync.status.value;
  const account = sync.account.value;
  const words = wordsFor(status, live!.store.code());
  const name = shortName(account?.name ?? stored().name);
  const busy = status.state === 'working' || removal.value === 'busy';
  return (
    <>
      <div class={`cloud-status ${words.tone}`} role="status">
        <CloudMark tone={words.tone} />
        <p>{removal.value === 'busy' ? 'Deleting the cloud copy…' : words.long}</p>
      </div>
      {token && name && <p>Signed in to Puter as <b><bdi>{name}</bdi></b>{stop(name)}</p>}
      {token && account?.guest && (
        <p class="cloud-warn" role="alert">
          You are a guest at Puter. This cloud copy is lost when your guest visit ends. To keep it, finish making a full account at puter.com.
        </p>
      )}
      <Kept />
      <Tried />
      {status.state === 'ask' && (
        <Button kind="primary" autofocus onClick={() => open({ id: 'choice' })}>Choose which save to keep</Button>
      )}
      {!token ? (
        <Button kind="primary" autofocus={status.state !== 'ask'} onClick={pressSignIn}>Sign in with Puter</Button>
      ) : status.state !== 'ask' && (
        <Button kind="primary" autofocus off={busy} onClick={() => void syncNow()}>
          Sync now
          <small>Sends this device's progress and fetches any newer</small>
        </Button>
      )}
      <div class="cloud-row">
        <Button onClick={turnOff}>Turn cloud save off</Button>
        {token && <Button onClick={leave}>Sign out</Button>}
        {token && <Button onClick={() => open({ id: 'cloud-delete' })}>Delete the cloud copy</Button>}
      </div>
      <p class="cloud-note">Turning cloud save off keeps your save on this device and leaves the cloud copy in your account. Signing out forgets Puter on this device only.</p>
    </>
  );
}

export function CloudModal() {
  const { open, close } = useUi();
  void changed.value;
  // So that "2 minutes ago" moves on.
  const tick = useSignal(0);
  useEffect(() => {
    const timer = setInterval(() => { tick.value++; }, 20_000);
    return () => { clearInterval(timer); leftSheet(); };
  }, []);
  void tick.value;

  const state = live!.sync.status.value.state;
  const busy = signing.value;
  // A question that comes of the player's own sign-in or sync is put straight up.
  useEffect(() => {
    if (!wanted.value) return;
    wanted.value = false;
    if (state === 'ask') open({ id: 'choice' });
  }, [wanted.value]);

  const token = signedIn();
  const on = stored().on;
  const view = !live!.lasts ? 'memory' : busy ? 'signing' : !on ? `off ${token}` : `on ${token} ${state === 'ask'}`;
  return (
    <Modal title="Cloud save" onClose={close} class="cloud">
      <Steady view={view}>
        {!live!.lasts ? <p>This browser is not saving anything right now, so there is nothing for cloud save to copy.</p>
          : busy ? <Signing /> : on ? <On token={token} /> : <Off token={token} />}
      </Steady>
    </Modal>
  );
}

export function DeleteModal() {
  const { close } = useUi();
  return (
    <Modal title="Delete the cloud copy?" class="list cloud">
      <p>
        This removes the copy from your Puter account and turns cloud save off. The save on this device stays. Your other devices keep their
        saves too, and one that was using the copy asks before making a new one.
      </p>
      <Button autofocus onClick={close}>Keep the cloud copy</Button>
      <Button kind="primary" onClick={() => { close(); void deleteCopy(); }}>Delete the cloud copy</Button>
    </Modal>
  );
}
