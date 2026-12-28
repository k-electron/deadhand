import { Sprite, Texture } from 'pixi.js';
import { glyphRun } from '../shared/glyphs';
import { C } from './palette';

/** Canvas pixels per world unit. */
const SHARP = 2;
const cache = new Map<string, Texture>();
const ink = `#${C.ink.toString(16).padStart(6, '0')}`;

/**
 * A texture of cut lettering in white (tint it), `cap` units tall. `tracking` is extra space between
 * letters and `outline` an ink edge, both in the same units.
 */
export function letterTexture(text: string, cap: number, tracking = 0, outline = 0): Texture {
  const key = `${text}|${cap}|${tracking}|${outline}`;
  let tex = cache.get(key);
  if (tex) return tex;
  const k = cap / 20;
  // A word space is wider than a letter gap.
  const words = text.split(' ').filter(Boolean).map((w) => glyphRun(w, tracking / k));
  const space = 7 + (tracking / k) * 2;
  const width = words.reduce((sum, w) => sum + w.width, 0) + space * Math.max(0, words.length - 1);
  const pad = outline + 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((width * k + pad * 2) * SHARP);
  // Room under the baseline for the few glyphs with a tail.
  canvas.height = Math.ceil((cap * 1.18 + pad * 2) * SHARP);
  const g = canvas.getContext('2d')!;
  g.scale(SHARP, SHARP);
  g.translate(pad, pad);
  g.scale(k, k);
  g.lineJoin = 'round';
  g.lineWidth = (outline * 2) / k;
  g.strokeStyle = ink;
  g.fillStyle = '#ffffff';
  for (const pass of outline ? ['stroke', 'fill'] as const : ['fill'] as const) {
    let x = 0;
    for (const word of words) {
      for (const part of word.parts) {
        const path = new Path2D(part.d);
        g.save();
        g.translate(x + part.x, 0);
        if (pass === 'stroke') g.stroke(path);
        else g.fill(path, 'evenodd');
        g.restore();
      }
      x += word.width + space;
    }
  }
  tex = Texture.from({ resource: canvas, resolution: SHARP });
  cache.set(key, tex);
  return tex;
}

/** Cut lettering centred on its own middle line. */
export function lettering(text: string, cap: number, color: number, tracking = 0): Sprite {
  const s = new Sprite(letterTexture(text, cap, tracking));
  s.anchor.set(0.5, (2 + cap / 2) / (cap * 1.18 + 4));
  s.tint = color;
  return s;
}
