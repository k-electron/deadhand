import { CanvasSource, Container, Rectangle, Texture, type Renderer } from 'pixi.js';
import { Cutter, type Mode } from '../cutter';

export interface ArtDef {
  key: string;
  /** Half extents around the sprite's centre, in world units. */
  hw: number; hh: number;
  draw(c: Cutter): void;
  /** Extra variants to bake as `key:mode`. */
  variants?: readonly Exclude<Mode, 'art'>[];
}

export type Atlas = (key: string) => Texture;

const WIDTH = 1024;
const PAD = 6;

/** Bakes every definition into one texture at 2x so sprites batch together. */
export function bakeAtlas(renderer: Renderer, defs: readonly ArtDef[]): Atlas {
  const items = defs.flatMap((d) => [
    { d, key: d.key, mode: 'art' as Mode },
    ...(d.variants ?? []).map((mode) => ({ d, key: `${d.key}:${mode}`, mode: mode as Mode })),
  ]);
  items.sort((a, b) => b.d.hh - a.d.hh);
  const stage = new Container();
  const frames: { key: string; frame: Rectangle }[] = [];
  let x = PAD, y = PAD, shelf = 0;
  for (const it of items) {
    const w = Math.ceil(it.d.hw * 2), h = Math.ceil(it.d.hh * 2);
    if (x + w + PAD > WIDTH) { x = PAD; y += shelf + PAD; shelf = 0; }
    const c = new Cutter(it.mode, 11 + it.d.key.length * 131 + it.d.key.charCodeAt(it.d.key.length - 1));
    it.d.draw(c);
    c.g.position.set(x + w / 2, y + h / 2);
    stage.addChild(c.g);
    frames.push({ key: it.key, frame: new Rectangle(x, y, w, h) });
    x += w + PAD;
    shelf = Math.max(shelf, h);
  }
  const sheet = renderer.generateTexture({
    target: stage,
    frame: new Rectangle(0, 0, WIDTH, y + shelf + PAD),
    resolution: 2,
    antialias: true,
    textureSourceOptions: { autoGenerateMipmaps: true, scaleMode: 'linear', mipmapFilter: 'linear' },
  });
  stage.destroy({ children: true, context: true });
  // Antialiasing leaves a multisample buffer alive with the render target (tens of MB per sheet), so the
  // sheet is copied to an ordinary texture and the target dropped.
  const source = new CanvasSource({
    resource: renderer.extract.canvas(sheet) as HTMLCanvasElement,
    resolution: 2, autoGenerateMipmaps: true, scaleMode: 'linear', mipmapFilter: 'linear',
  });
  sheet.destroy(true);
  const map = new Map(frames.map((f) => [f.key, new Texture({ source, frame: f.frame })]));
  return (key) => {
    const t = map.get(key);
    if (!t) throw new Error(`missing art: ${key}`);
    return t;
  };
}
