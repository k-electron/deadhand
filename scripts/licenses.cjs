// Writes public/licenses.txt: the notices of the third-party code that ships in the build, and of nothing else.
// What ships is asked of a real build, module by module, so a package that is installed but left out is not listed.
// Run it after changing dependencies: node scripts/licenses.cjs (or --check, which only says if the file is stale).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const target = path.join(root, 'public/licenses.txt');

/** The package a module id belongs to, as a directory, or null for the game's own code. */
function packageDir(id) {
  // The build's own helpers have no file: they are the bundler's and Vite's code.
  if (id.startsWith('\0')) {
    const tool = /^\0(vite|rolldown)\//.exec(id)?.[1];
    if (tool) return fs.realpathSync(path.join(root, 'node_modules', tool));
  }
  const found = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(id.replace(/^\0/, ''));
  return found ? found[1] : null;
}

async function shipped() {
  const { build } = await import('vite');
  const dirs = new Set();
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'deadhand-licenses-'));
  await build({
    root,
    logLevel: 'error',
    build: { outDir: out, emptyOutDir: true },
    plugins: [{
      name: 'what-ships',
      generateBundle(_, bundle) {
        for (const file of Object.values(bundle)) {
          for (const [id, module] of Object.entries(file.modules ?? {})) {
            const dir = module.renderedLength > 0 && packageDir(id);
            if (dir) dirs.add(dir);
          }
        }
      },
    }],
  });
  fs.rmSync(out, { recursive: true, force: true });
  return dirs;
}

function notice(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const files = fs.readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).sort();
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
  const text = files.length
    // Vite's file goes on to its own build-time dependencies, none of which reach the game.
    ? files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').split('\n# Licenses of bundled dependencies')[0].trim()).join('\n\n')
    : `The package carries no licence file. Its package.json names the licence ${pkg.license}${author ? ` and the author ${author}` : ''}.`;
  return { name: pkg.name, version: pkg.version, text: `${pkg.name} ${pkg.version} (${pkg.license})\n\n${text}` };
}

(async () => {
  const notices = [...(await shipped())].map(notice).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const rule = `\n\n${'-'.repeat(72)}\n\n`;
  const whole = `Deadhand is built with the third-party software below.${rule}${notices.map((n) => n.text).join(rule)}\n`;
  if (process.argv.includes('--check')) {
    if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === whole) return console.log('public/licenses.txt is up to date');
    console.error('public/licenses.txt is stale: run node scripts/licenses.cjs');
    process.exit(1);
  }
  fs.writeFileSync(target, whole);
  console.log(notices.map((n) => `${n.name} ${n.version}`).join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
