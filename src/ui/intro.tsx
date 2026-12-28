import { useEffect, useState } from 'preact/hooks';
import { useUi } from './context';
import { INTRO, type Concept } from './disclose';

/**
 * A few plain words about something, the first time it is on screen. It stays for as long as that screen does.
 * It is only text: it never takes a press.
 */
export function Intro({ id }: { id: Concept }) {
  const { game } = useUi();
  const [fresh] = useState(() => !game.learned.peek().has(id));
  // Told as soon as it is up: the next screen is drawn before this one is taken down.
  useEffect(() => { if (fresh) game.learn(id); }, []);
  return fresh ? <p class={`intro intro-${id}`}>{INTRO[id]}</p> : null;
}
