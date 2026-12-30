import type { GameAudio } from '../game/contracts';
import type { BossKind, EnemyKind, GameEvent, Settings, SidearmId, World } from '../shared/types';
import { FILTER_OPEN, FILTER_SHUT, applyVolumes, createGraph } from './graph';
import { Music } from './music';
import { SfxPlayer, type PlayOptions, type SfxName } from './sfx';

type UiSound = Parameters<GameAudio['ui']>[0];

const UI_SOUNDS: Record<UiSound, SfxName> = {
  hover: 'hover', click: 'click', deny: 'denied', buy: 'buy', reward: 'reward', card: 'select',
  victory: 'victory', defeat: 'defeat',
};
const GUN_SOUNDS: Record<SidearmId, SfxName> = {
  peacemaker: 'shoot', sawedoff: 'shootSawed', derringer: 'shootDerringer', rifle: 'shootRifle', twins: 'shootTwins', letter: 'shootLetter',
};
const INTROS: Partial<Record<BossKind, SfxName>> = { pilot: 'pilotIntro', bookmaker: 'bookmakerIntro' };
/** Enemies whose warning means something is about to be thrown rather than to arrive: a third higher. */
const RANGED: ReadonlySet<string> = new Set(['croupier', 'roulette', 'ante', 'shill', 'cooler', 'usher', 'pitboss']);
/** Boss warnings with a voice of their own, so the dangerous one is heard coming. */
const WARNINGS: Record<string, SfxName> = { 'pilot:current': 'foghorn', 'bookmaker:heats': 'offBell' };
const SMALL_KINDS: ReadonlySet<EnemyKind | BossKind> = new Set(['chip', 'die', 'cherry', 'ante', 'cutpurse', 'croupier']);
const LOOKAHEAD = 0.2;
const TICK_MS = 30;
/** Music gain and seconds held while something important plays over it. */
const DUCK: Partial<Record<SfxName, [number, number]>> = {
  playerHit: [0.3, 0.35], playerDied: [0.15, 2.5], bossIntro: [0.35, 1.8], phase: [0.45, 1.2], stamp: [0.6, 0.4],
  four: [0.6, 0.6], straightFlush: [0.5, 1.6], royal: [0.3, 1.8], five: [0.35, 1.8], killBoss: [0.35, 1.5],
  pilotIntro: [0.35, 1.8], bookmakerIntro: [0.35, 1.8], cleared: [0.55, 1], victory: [0.3, 2.2], defeat: [0.3, 2.2],
  foghorn: [0.45, 0.6], offBell: [0.45, 0.5],
};
/** Rare warnings also push the other effects back. The everyday one does not, or the guns would pump all fight. */
const CLEARS_THE_BED: Partial<Record<SfxName, number>> = { foghorn: 0.55, offBell: 0.55, phase: 1, stamp: 0.4 };

/** The whole mix on a given context: live in the game, offline in the audio check. */
export function createEngine(ctx: BaseAudioContext, settings: Settings, phone = false) {
  const graph = createGraph(ctx, phone);
  const shut = phone ? FILTER_SHUT.phone : FILTER_SHUT.room;
  applyVolumes(graph, settings);
  const sfx = new SfxPlayer(graph);
  const music = new Music(graph);
  let duckLevel = 1;
  let duckUntil = 0;
  let lastTs = 1;

  return {
    graph,
    sfx,
    music,
    play(name: SfxName, t: number, o?: PlayOptions): void {
      if (!sfx.play(name, t, o)) return;
      const clear = CLEARS_THE_BED[name];
      if (clear) {
        const b = graph.bedDuck.gain;
        b.cancelScheduledValues(t);
        b.setTargetAtTime(0.35, t, 0.02);
        b.setTargetAtTime(1, t + clear, 0.2);
      }
      const duck = DUCK[name];
      if (!duck) return;
      const [level, hold] = duck;
      // A weaker duck never lifts a stronger one that is still running.
      duckLevel = t < duckUntil ? Math.min(level, duckLevel) : level;
      duckUntil = Math.max(duckUntil, t + hold);
      const p = graph.duck.gain;
      p.cancelScheduledValues(t);
      p.setTargetAtTime(duckLevel, t, 0.025);
      p.setTargetAtTime(1, duckUntil, 0.25);
    },
    /** timeScale 0..1: muffles, slows and flattens the music, like a held record. */
    setTime(ts: number, t: number): void {
      const x = Math.min(1, Math.max(0, ts));
      if (Math.abs(x - lastTs) < 0.01 && !(x === 1 && lastTs !== 1)) return;
      lastTs = x;
      // 0.05s time constant: 95% of the way there in 0.15s.
      graph.musicFilter.frequency.setTargetAtTime(shut * (FILTER_OPEN / shut) ** x, t, 0.05);
      graph.tape.offset.setTargetAtTime(-90 * (1 - x), t, 0.05);
      music.rate = 0.86 + 0.14 * x;
    },
  };
}

/** iOS treats web sound as background noise and mutes it with the silent switch, unless the page says it is media. */
function claimSpeaker(s: Settings): void {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  // As media it also stops the player's own music, so a game turned right down gives that up.
  if (session) session.type = s.master > 0 && (s.music > 0 || s.sfx > 0) ? 'playback' : 'ambient';
}

/** `phone`: played through a phone's speaker, and paused by a phone's system. */
export function createAudio(settings: Settings, phone = false): GameAudio {
  let current = settings;
  let ctx: AudioContext | null = null;
  let engine: ReturnType<typeof createEngine> | null = null;
  let scene: Parameters<GameAudio['setScene']>[0] = 'menu';
  /** Kept here because a phone's engine is made again on every return to the app. */
  let act = 1;
  let timeScale = 1;
  let combo = 0;
  let comboAt = 0;
  let coins = 0;
  let coinAt = 0;
  let ticking = false;
  /** When a gesture first asked a context that is still not running to start. */
  let askedAt = 0;

  const live = (): boolean => ctx !== null && engine !== null && ctx.state === 'running';

  function tick(): void {
    if (live()) engine!.music.schedule(ctx!.currentTime + LOOKAHEAD);
  }

  function drop(): void {
    void ctx?.close().catch(() => {});
    ctx = null;
    engine = null;
  }

  function onVisibility(): void {
    if (!ctx || ctx.state === 'closed') return;
    // iOS can hand a context back that says it is running and plays nothing. The next touch makes a new one.
    if (phone) {
      if (document.hidden) drop();
      return;
    }
    void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {});
  }

  function start(): void {
    const Ctor = typeof AudioContext === 'function' ? AudioContext : null;
    if (!Ctor) return;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
      engine = createEngine(ctx, current, phone);
    } catch {
      // Audio is optional: a blocked or exhausted device must not stop the game.
      drop();
      return;
    }
    askedAt = 0;
    engine.music.setScene(scene);
    engine.music.setAct(act);
    if (ticking) return;
    ticking = true;
    setInterval(tick, TICK_MS);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
  }

  function handle(e: GameEvent, w: World | null, now: number): void {
    const en = engine!;
    // World sounds drop in pitch while time crawls; cards and UI do not.
    const slow = 0.8 + 0.2 * timeScale;
    const pan = (x: number): number => (w ? Math.max(-0.6, Math.min(0.6, (x - w.player.x) / 800)) : 0);
    const t = now + 0.005;
    switch (e.t) {
      case 'shoot': en.play(GUN_SOUNDS[w?.run?.sidearm ?? 'peacemaker'], t, { rate: slow * (0.96 + Math.random() * 0.08), pan: pan(e.x) }); break;
      // A played hand forces full speed, so it is never pitched down.
      case 'handPlayed': en.play(e.score.type, t, { pan: pan(e.x) * 0.5 }); break;
      case 'handDenied': en.play('denied', t); break;
      case 'draw': en.play('draw', t); break;
      case 'reshuffle': en.play('reshuffle', t); break;
      case 'discard': en.play('discard', t, { k: e.count }); break;
      case 'select': en.play('select', t, { rate: e.on ? 1.12 : 0.85 }); break;
      case 'hit': {
        combo = now - comboAt < 0.6 ? combo + 1 : 0;
        comboAt = now;
        const rate = slow * (1 + Math.min(combo, 24) * 0.025);
        en.play('hit', t, { rate, pan: pan(e.x) });
        if (e.crit) en.play('crit', t, { rate: slow, pan: pan(e.x) });
        break;
      }
      case 'kill': {
        const name: SfxName = e.boss ? 'killBoss' : e.elite || e.kind === 'bouncer' || e.kind === 'pitboss' ? 'killBig' : SMALL_KINDS.has(e.kind) ? 'killSmall' : 'killMid';
        en.play(name, t, { rate: slow * (0.93 + Math.random() * 0.14), pan: pan(e.x) });
        break;
      }
      case 'spawn': en.play('spawn', t, { rate: slow, pan: pan(e.x) }); break;
      case 'telegraph': {
        // Crowded rooms repeat this one most, so no two are quite the same.
        const pitch = (RANGED.has(e.kind) ? 1.19 : 1) * (0.975 + Math.random() * 0.05);
        en.play(WARNINGS[e.kind] ?? 'telegraph', t, { rate: slow * pitch, pan: pan(e.x) });
        break;
      }
      case 'enemyShoot': en.play('enemyShoot', t, { rate: slow * (0.92 + Math.random() * 0.16), pan: pan(e.x) }); break;
      case 'explosion': en.play('explosion', t, { rate: slow, pan: pan(e.x), k: Math.min(1, Math.max(0, e.r / 220)) }); break;
      case 'playerHit': en.play('playerHit', t); combo = 0; break;
      case 'playerDied': en.play('playerDied', t); break;
      case 'dash': en.play('dash', t, { pan: pan(e.x) }); break;
      case 'heal': en.play('heal', t); break;
      case 'gold': {
        coins = now - coinAt < 0.8 ? coins + 1 : 0;
        coinAt = now;
        en.play('gold', t, { rate: 1 + Math.min(coins, 16) * 0.035, pan: pan(e.x) });
        break;
      }
      case 'goldStolen': en.play('goldStolen', t); break;
      case 'bulletCleared': en.play('bulletCleared', t, { rate: 0.9 + Math.random() * 0.2, pan: pan(e.x) }); break;
      case 'shatter': en.play('shatter', t); break;
      case 'viceTriggered': en.play('vice', t); break;
      case 'wave': en.play('wave', t); break;
      case 'bossIntro': en.play(INTROS[e.kind] ?? 'bossIntro', t); break;
      case 'bossPhase': en.play('phase', t); break;
      case 'rule': if (e.rule) en.play('stamp', t); break;
      case 'cleared': en.play('cleared', t); break;
    }
  }

  return {
    unlock() {
      if (phone && askedAt && ctx?.state !== 'running' && performance.now() - askedAt > 1500) drop();
      if (!ctx) {
        claimSpeaker(current);
        start();
      }
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'running') askedAt = 0;
      else {
        askedAt ||= performance.now();
        void ctx.resume().catch(() => {});
      }
    },
    frame(w, events, _realDt) {
      if (!live()) return;
      const now = ctx!.currentTime;
      const fighting = w !== null && w.status === 'fighting';
      timeScale = fighting ? w.timeScale : 1;
      engine!.setTime(timeScale, now);
      let alive = 0;
      if (fighting) for (const e of w.enemies) if (!e.dead) alive++;
      const intensity = alive >= 13 ? 3 : alive >= 8 ? 2 : alive >= 4 ? 1 : 0;
      engine!.music.setIntensity(intensity, fighting && w.player.hp <= 2);
      if (w) engine!.music.setAct(act = w.run?.act ?? 1);
      for (const e of events) handle(e, w, now);
      tick();
    },
    ui(sound) {
      if (!live()) return;
      engine!.play(UI_SOUNDS[sound], ctx!.currentTime + 0.005);
    },
    setScene(next, of) {
      scene = next;
      // The front of the house always sounds like the first act.
      act = next === 'menu' ? 1 : of ?? act;
      engine?.music.setScene(next);
      engine?.music.setAct(act);
    },
    applySettings(s) {
      current = s;
      if (ctx) claimSpeaker(s);
      if (engine) applyVolumes(engine.graph, s);
    },
  };
}
