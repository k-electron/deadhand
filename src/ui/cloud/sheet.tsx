// The Cloud save sheet, reached from Settings and from the sign on the title.
import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { inUse } from '../../run/profiles';
import { useUi } from '../context';
import { copied, lower, onlyTheOther, other as beside, otherId, showProfiles, useBoth } from '../profiles';
import { Button, Modal } from '../widgets';
import {
  cancelSignIn, changed, deleteCopy, leave, leftSheet, live, pressSignIn, removal, signedIn, signing, stored, syncNow, tried, turnOff, turnOn, wanted,
} from './live';
import { homeScreenApple } from './invite';
import { CloudMark, Steady } from './parts';
import { shortName, stop, TRIED, wordsFor } from './words';

/** Why a deletion that was asked for did not happen. */
function Kept() {
  const two = useBoth();
  const why = removal.value;
  if (why !== 'tab' && why !== 'account' && why !== 'failed') return null;
  const name = shortName(stored().name);
  return (
    <p class="cloud-warn" role="alert">
      {why === 'tab' ? 'Another tab of the game is using cloud save, so nothing was deleted. Try again in a minute.'
        : why === 'account'
          ? <>Nothing was deleted. This copy is in another Puter account than the one you are signed in to. To delete it, sign out, then sign in{name ? <> as <bdi>{name}</bdi></> : ' to that one'}{stop(name)}</>
          : two ? 'The cloud copies were not deleted. Try again later.' : 'The cloud copy was not deleted. Try again later.'}
    </p>
  );
}

/**
 * Sign-in failed in a home-screen app, whose save is its own: Move progress brings one over without it. A window the
 * player closed is not a failure.
 */
const another = (): boolean => !!tried.value && tried.value !== 'closed' && tried.value !== 'pad' && homeScreenApple();

function Tried() {
  const { open } = useUi();
  const how = tried.value;
  if (!how) return null;
  return (
    <>
      <p class="cloud-warn" role="alert">{TRIED[how]}</p>
      {another() && (
        <>
          <p>Move progress works without signing in.</p>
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
        <Button kind="primary" autofocus onClick={() => pressSignIn()}>Show the window</Button>
        <Button onClick={cancelSignIn}>Cancel</Button>
      </div>
    </>
  );
}

/** Signing in from this sheet ends as from the first button: at the picker, where only the other profile holds anything. */
function useArrival(): () => void {
  const ui = useUi();
  return () => {
    // Not over something the player has since gone on to.
    if (!copied(live!.sync.status.peek()) || ui.game.screen.peek().id !== 'title' || ui.overlays.peek().at(-1)?.id !== 'cloud') return;
    if (!onlyTheOther(ui.game)) return;
    ui.closeAll();
    showProfiles(ui);
  };
}

function Off({ token }: { token: boolean }) {
  const { open } = useUi();
  const two = useBoth();
  const arrived = useArrival();
  const gone = removal.value;
  const linked = stored().linked;
  // Once a try has been made this has been read, and what came of it needs the room.
  const again = !!tried.value || !!gone;
  return (
    <>
      {!again && (
        <>
          <p>
            Optional. Cloud save keeps a copy of {two ? 'both profiles' : 'your save'} in your own free Puter account, so you can go on with
            {two ? ' them' : ' it'} on another device.
          </p>
          <p>Puter is a separate company. Signing in means using their account, under their terms.</p>
        </>
      )}
      {gone === 'done' && (
        <p class="cloud-warn" role="status">
          {two ? 'The cloud copies are deleted and cloud save is off. Both profiles are still on this device.'
            : 'The cloud copy is deleted and cloud save is off. Your save is still on this device.'}
        </p>
      )}
      <Kept />
      <Tried />
      <Button kind={another() ? undefined : 'primary'} autofocus={!another()} onClick={token ? () => void turnOn().then(arrived) : () => pressSignIn({ settled: arrived })}>
        {token ? 'Turn on cloud save' : 'Sign in with Puter'}
      </Button>
      <p class="cloud-note">
        {again ? 'Signing in uses Puter, a separate company, under their terms. ' : token ? '' : 'Puter opens in a small window. '}
        You can turn cloud save off at any time, and your save stays on this device.
      </p>
      {token && (
        <div class="cloud-row">
          <Button onClick={leave}>Sign out</Button>
          {linked && <Button onClick={() => open({ id: 'cloud-delete' })}>{two ? 'Delete the cloud copies' : 'Delete the cloud copy'}</Button>}
        </div>
      )}
    </>
  );
}

function On({ token }: { token: boolean }) {
  const { open } = useUi();
  const two = useBoth();
  const arrived = useArrival();
  const sync = live!.sync;
  const status = sync.status.value;
  const other = live!.other.status.value;
  // Also where only the other is in use: "Saved to the cloud" above is then of an empty one.
  const tell = two || (inUse(beside.value) && (otherId() === 2 || other.state !== 'saved'));
  const account = sync.account.value;
  const words = wordsFor(status, live!.store.code());
  const name = shortName(account?.name ?? stored().name);
  const busy = status.state === 'working' || removal.value === 'busy';
  return (
    <>
      <div class={`cloud-status ${words.tone}`} role="status">
        <CloudMark tone={words.tone} />
        <div>
          <p>{removal.value === 'busy' ? 'Deleting the cloud copy…' : words.long}</p>
          {tell && other.state !== 'off' && removal.value !== 'busy' && (
            <p class={`cloud-other ${wordsFor(other).tone}`}>Profile {otherId()}: {lower(wordsFor(other).short)}</p>
          )}
        </div>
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
        <Button kind="primary" autofocus={status.state !== 'ask'} onClick={() => pressSignIn({ settled: arrived })}>Sign in with Puter</Button>
      ) : status.state !== 'ask' && (
        <Button kind="primary" autofocus off={busy} onClick={() => void syncNow()}>
          Sync now
          <small>Sends this device's progress and fetches any newer</small>
        </Button>
      )}
      <div class="cloud-row">
        <Button onClick={turnOff}>Turn cloud save off</Button>
        {token && <Button onClick={leave}>Sign out</Button>}
        {token && <Button onClick={() => open({ id: 'cloud-delete' })}>{two ? 'Delete the cloud copies' : 'Delete the cloud copy'}</Button>}
      </div>
      <p class="cloud-note">
        {two ? 'Cloud save is for both profiles. Turning it off keeps both on this device and leaves the cloud copies in your account.'
          : 'Turning cloud save off keeps your save on this device and leaves the cloud copy in your account.'} Signing out forgets Puter on this
        device only.
      </p>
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
  const two = useBoth();
  return (
    <Modal title={two ? 'Delete both cloud copies?' : 'Delete the cloud copy?'} class="list cloud">
      {two ? (
        <p>
          This removes the copies of both profiles from your Puter account and turns cloud save off. Both profiles stay on this device. Your
          other devices keep theirs too, and one that was using a copy asks before making a new one.
        </p>
      ) : (
        <p>
          This removes the copy from your Puter account and turns cloud save off. The save on this device stays. Your other devices keep their
          saves too, and one that was using the copy asks before making a new one.
        </p>
      )}
      <Button autofocus onClick={close}>{two ? 'Keep the cloud copies' : 'Keep the cloud copy'}</Button>
      <Button kind="primary" onClick={() => { close(); void deleteCopy(); }}>{two ? 'Delete both cloud copies' : 'Delete the cloud copy'}</Button>
    </Modal>
  );
}
