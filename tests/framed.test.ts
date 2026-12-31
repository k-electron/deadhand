// Inside another site's frame (puter.com shows the game this way) there is nothing to add to a home screen.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initPwa, install } from '../src/pwa';

/** An iPhone, at the top of its tab or inside someone else's page. */
function phone(framed: boolean): void {
  const window = { matchMedia: (q: string) => ({ matches: q === '(pointer: coarse)' }), addEventListener: () => {}, self: {}, top: {} };
  window.top = framed ? {} : window.self;
  vi.stubGlobal('window', window);
  vi.stubGlobal('navigator', { userAgent: 'iPhone', maxTouchPoints: 5 });
}

afterEach(() => {
  vi.unstubAllGlobals();
  install.value = 'none';
});

describe('the home screen offer', () => {
  it('is made on a phone that opens the game itself', () => {
    phone(false);
    initPwa();
    expect(install.value).toBe('ios');
  });
  it('is not made inside a frame', () => {
    phone(true);
    initPwa();
    expect(install.value).toBe('none');
  });
});
