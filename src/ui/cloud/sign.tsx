// The quiet sign on the title: whether the save is copied, and if not, why.
import { useUi } from '../context';
import { Button } from '../widgets';
import { live, refused, signing, stored } from './live';
import { CloudMark } from './parts';
import { wordsFor } from './words';

const REFUSED = {
  elsewhere: 'A link tried to sign this game in to a Puter account. It was ignored, and your save has not changed.',
  'other-app': 'Puter opened the game as a different app, so it was not signed in. Your save has not changed.',
};

export function TitleSign() {
  const { open } = useUi();
  const status = live?.sync.status.value;
  const guest = live?.sync.account.value?.guest;
  const why = refused.value;
  const waiting = signing.value;
  const on = !!status && live!.lasts && stored().on;
  if (!why && !on && !waiting) return null;

  let sign = null;
  if (waiting || on) {
    if (status?.state === 'ask') {
      sign = <Button kind="primary" class="cloud-sign ask" onClick={() => open({ id: 'choice' })}>Cloud save: choose which save to keep</Button>;
    } else {
      const words = waiting ? { short: 'Signing in', tone: 'busy' as const } : wordsFor(status!, live!.store.code());
      // A guest's copy does not last, so "Saved" alone would promise too much.
      const short = guest && words.tone === 'good' ? 'Saved for this guest visit only' : words.short;
      const tone = guest && words.tone === 'good' ? 'bad' : words.tone;
      sign = (
        <Button kind="quiet" class={`cloud-sign ${tone}`} onClick={() => open({ id: 'cloud' })}>
          <CloudMark tone={tone} />
          <span>Cloud save: {short.charAt(0).toLowerCase() + short.slice(1)}</span>
        </Button>
      );
    }
  }
  return (
    <div class="cloud-title">
      {why && (
        <div class="cloud-refused">
          <p role="alert">{REFUSED[why]}</p>
          <Button onClick={() => { refused.value = null; }}>Got it</Button>
        </div>
      )}
      {sign}
    </div>
  );
}
