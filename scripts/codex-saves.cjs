// The saves the Codex is checked on, and the knowledge base that says what each of them may be told.
// Used by codex-check.cjs and layout.cjs.
const path = require('path');

const root = path.join(__dirname, '..');

/** The knowledge base itself, read from the source, decides what each save may be told. */
async function knowledge() {
  const { createServer } = await import(require.resolve('vite', { paths: [root] }));
  const server = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
  const codex = await server.ssrLoadModule('/src/codex/index.ts');
  return { codex, close: () => server.close() };
}

const history = (runs) => Array.from({ length: runs }, (_, i) => ({
  character: 'gunslinger', sidearm: 'peacemaker', killer: null, won: false, rooms: 4 + i, act: 1, seed: `SEED${i}`, how: 'card', bestHit: 90, stake: 0,
}));

function saves(codex) {
  const all = codex.ENTRIES.map((e) => e.id);
  return {
    new: null,
    act1: {
      meta: { version: 3, runs: 1, bestAct: 1, markers: 9, history: history(1) },
      codex: { met: ['foe:chip', 'foe:die', 'foe:croupier', 'vice:knuckles', 'markers', 'story-debt', 'elite', 'swift'], read: [] },
    },
    act2: {
      meta: { version: 3, runs: 4, bestAct: 2, markers: 60, history: history(4), seenVices: ['knuckles', 'getaway', 'body_count'] },
      codex: { met: ['foe:chip', 'foe:shark', 'foe:dealer', 'foe:pilot', 'foe:shill', 'shield', 'loaded', 'glass', 'reroll', 'hunt', 'debt-room', 'last-orders', 'armoured'], read: ['loaded'] },
    },
    complete: {
      meta: { version: 3, runs: 40, wins: 9, bestAct: 4, upstairs: 2, markers: 900, history: history(20) },
      codex: { met: all, read: all },
    },
  };
}

module.exports = { knowledge, saves };
