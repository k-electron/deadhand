import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes sw.js once the build is complete, listing every file the game needs to run with no network. */
function offlineCopy(): Plugin {
  let out = '';
  return {
    name: 'offline-copy',
    apply: 'build',
    configResolved(c) { out = resolve(c.root, c.build.outDir); },
    closeBundle() {
      if (process.env.OFFLINE === 'off') {
        writeFileSync(join(out, 'sw.js'), readFileSync(new URL('./src/sw-off.js', import.meta.url)));
        return;
      }
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => join(f.parentPath, f.name).slice(out.length).replaceAll('\\', '/'))
        // Shown by the install dialog only; the third-party notices are not needed to play.
        .filter((f) => f !== '/sw.js' && f !== '/licenses.txt' && !f.startsWith('/screenshots/'))
        .sort();
      const template = readFileSync(new URL('./src/sw.template.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      const urls = files.map((f) => (f === '/index.html' ? '/' : f));
      writeFileSync(join(out, 'sw.js'), template
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(urls)));
    },
  };
}

export default defineConfig({
  plugins: [offlineCopy()],
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
