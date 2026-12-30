// The game needs a window wider than it is tall. No browser on an iPhone lets a page turn or lock the screen,
// so in a tall one the fight stops and the player is asked.
import { signal, useSignalEffect } from '@preact/signals';
import { isIos } from '../pwa';
import { useUi } from './context';
import { Cut } from './glyphs';

const query = window.matchMedia('(max-aspect-ratio: 999/1000)');
export const tall = signal(query.matches);
query.addEventListener('change', () => { tall.value = query.matches; });
// Nor may a key play what lies behind the turn screen. Added as this loads, so it hears a key before anything else.
window.addEventListener('keydown', (e) => {
  if (tall.peek() && !e.ctrlKey && !e.metaKey && !e.altKey) e.stopImmediatePropagation();
}, true);

const [ask, how, stuck] = isIos()
  ? ['Turn it sideways', 'turns', 'Not turning? Swipe down from the top right corner and switch off the rotation lock.']
  : /Android|Mobi/.test(navigator.userAgent)
    ? ['Turn it sideways', 'turns', 'Not turning? Swipe down from the top and switch on Auto-rotate.']
    : ['Widen the window', 'widens', ''];

export function Turn() {
  const { game } = useUi();
  // Held paused for as long as it is tall: a key or a pad button must not resume a fight that cannot be seen.
  useSignalEffect(() => { if (tall.value && game.screen.value.id === 'combat' && !game.paused.value) game.setPaused(true); });
  if (!tall.value) return null;
  return (
    <div class="turn" role="alertdialog" aria-modal="true" aria-labelledby="turn-title">
      <i class={how} aria-hidden="true" />
      <h1 id="turn-title"><Cut text={ask!} /></h1>
      <p>Deadhand needs a wide screen.</p>
      {stuck && <small>{stuck}</small>}
    </div>
  );
}
