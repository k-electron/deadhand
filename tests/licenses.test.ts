// public/licenses.txt is made by scripts/licenses.cjs from a real build. This holds it to the lockfile, so a
// package that is added or moved to another version cannot keep an old notice.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const listed = [...read('public/licenses.txt').matchAll(/^(@?[a-z0-9./-]+) (\d+\.\d+\.\d+\S*) \(.+\)$/gm)].map((m) => ({ name: m[1]!, version: m[2]! }));
const lock = read('pnpm-lock.yaml');

describe('third-party notices', () => {
  it('name the versions that are installed', () => {
    expect(listed.length).toBeGreaterThan(0);
    for (const { name, version } of listed) expect(lock, `${name} ${version}`).toMatch(new RegExp(`^  '?${name}@${version.replaceAll('.', '\\.')}['(:]`, 'm'));
  });
  it('cover the libraries the game is written against', () => {
    const { dependencies } = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
    // Installed, and nothing imports it.
    const unused = ['pixi-filters'];
    expect(listed.map((p) => p.name)).toEqual(expect.arrayContaining(Object.keys(dependencies).filter((d) => !unused.includes(d))));
  });
});
