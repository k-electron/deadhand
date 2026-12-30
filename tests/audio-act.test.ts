// The music's act, which a phone has to be told again each time its engine is made anew.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudio } from '../src/audio';
import type { Settings } from '../src/shared/types';

const heard = vi.hoisted(() => ({ act: 0 }));
vi.mock('../src/audio/music', () => ({
  Music: class {
    setScene(): void {}
    setAct(act: number): void { heard.act = act; }
    schedule(): void {}
  },
}));
vi.mock('../src/audio/graph', () => ({ createGraph: () => ({}), applyVolumes: () => {}, FILTER_OPEN: 1, FILTER_SHUT: {} }));
vi.mock('../src/audio/sfx', () => ({ SfxPlayer: class {} }));

afterEach(() => vi.unstubAllGlobals());

describe('the music', () => {
  it('comes back in the act it left in, outside a fight too', () => {
    const page = { hidden: false, shown: (): void => {}, addEventListener(_: string, f: () => void) { this.shown = f; } };
    vi.stubGlobal('document', page);
    vi.stubGlobal('AudioContext', class { state = 'running'; currentTime = 0; close = () => Promise.resolve(); });
    vi.stubGlobal('setInterval', () => 0);
    const audio = createAudio({ master: 1, music: 1, sfx: 1 } as Settings, true);
    audio.setScene('map', 3);
    audio.unlock();
    expect(heard.act).toBe(3);
    page.hidden = true;
    page.shown();
    heard.act = 0;
    audio.unlock();
    expect(heard.act).toBe(3);
    audio.setScene('menu', 3);
    expect(heard.act).toBe(1);
  });
});
