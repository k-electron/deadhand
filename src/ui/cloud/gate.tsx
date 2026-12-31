// The only part of cloud saves in the first load, and only in a build with an app id: everything else is one chunk,
// fetched when the player has cloud saves on, when Puter opened the game, or when its row in Settings shows.
// The game never waits for any of it, and nothing here may stop the game.
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { launched, type Launch } from '../../cloud/launch';
import type { GameController } from '../../game/contracts';
import type { World } from '../../shared/types';
import { useUi } from '../context';
import { Button, Modal } from '../widgets';
import type * as Chunk from './index';

export type CloudGame = GameController & { adopt(): void; readonly world: World | null };
export type CloudSheet = 'cloud' | 'choice' | 'cloud-delete';

const chunk = signal<typeof Chunk | null>(null);
const failed = signal(false);
let loading: Promise<void> | undefined;
let held: { game: CloudGame; storage: Storage; lasts: boolean; launch: Launch } | null = null;

function load(): Promise<void> {
  return (loading ??= (async () => {
    try {
      if (!import.meta.env.VITE_PUTER_APP || !held) return;
      failed.value = false;
      const loaded = await import('./index');
      loaded.begin(held);
      chunk.value = loaded;
    } catch {
      loading = undefined;
      failed.value = true;
    }
  })());
}

/** `lasts` is false when the browser keeps nothing: then there is no save to copy. */
export function initCloud(game: CloudGame, storage: Storage, lasts: boolean): void {
  held = { game, storage, lasts, launch: { state: 'none' } };
  void launched().then((launch) => {
    held!.launch = launch;
    let on = false;
    try {
      on = !!(JSON.parse(storage.getItem('deadhand.sync') ?? 'null') as { on?: unknown } | null)?.on;
    } catch { /* unreadable is off */ }
    const opened = launch.state === 'taken';
    // Already fetched by an early visit to Settings: that could not know how the page was opened.
    if (chunk.peek()) chunk.peek()!.begin(held!);
    else if ((lasts && (on || opened)) || launch.state === 'refused') void load();
  }).catch(() => {});
}

export function CloudSign() {
  const c = chunk.value;
  return c ? <c.TitleSign /> : null;
}

/** In Settings, beside Move progress. */
export function CloudRow() {
  const { open } = useUi();
  useEffect(() => void load(), []);
  return <Button onClick={() => open({ id: 'cloud' })}>Cloud save</Button>;
}

export function CloudOverlay({ which }: { which: CloudSheet }) {
  const { close } = useUi();
  const c = chunk.value;
  if (c) return which === 'cloud' ? <c.CloudModal /> : which === 'choice' ? <c.ChoiceModal /> : <c.DeleteModal />;
  return (
    <Modal title="Cloud save" onClose={close} class="cloud">
      <p role="status">{failed.value ? 'Cloud save could not be loaded. Check your connection, then reload the game.' : 'Loading…'}</p>
      {/* A browser does not ask again for a part that failed to load: only a fresh page does. */}
      {failed.value && <Button kind="primary" onClick={() => location.reload()}>Reload the game</Button>}
    </Modal>
  );
}
