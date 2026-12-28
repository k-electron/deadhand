import { Filter, GlProgram, defaultFilterVert } from 'pixi.js';

// One full-screen pass carries the whole print look: a lamp pool while moving, a two-ink print while time
// is held, and the negative "linocut cut". The low-quality path skips the dot screens and, while moving,
// the pass itself.
const FRAGMENT = `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform vec4 uTime;    // drain 0..1, wave 0..1, halftone 0|1, world time
uniform vec4 uFocus;   // player x, y (css px), wave reach, camera zoom
uniform vec4 uView;    // screen position of the camera pivot, then the pivot in world units
uniform vec4 uLamp;    // lamp x, y, radius x, radius y
uniform vec4 uTint;    // act light colour, 1 = the wave is radial (0 = cross-fade, reduced motion)
uniform vec4 uCut;     // amount, dot pitch in world units

const vec3 INK = vec3(0.050, 0.032, 0.035);
const vec3 BONE = vec3(0.937, 0.902, 0.824);

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float redness(vec3 c) { return smoothstep(0.16, 0.42, c.r - max(c.g, c.b)); }

// Round dot screen fixed to the table, so dots never crawl as the camera moves.
float dots(vec2 world, float cover) {
  vec2 p = mat2(0.966, -0.259, 0.259, 0.966) * world / uCut.y;
  float r = sqrt(clamp(cover, 0.0, 1.0) * 0.3183);
  float aa = 0.7 / (uCut.y * uFocus.w);
  return (1.0 - smoothstep(r - aa, r + aa, length(fract(p) - 0.5))) * step(0.004, cover);
}

void main() {
  vec2 px = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
  vec2 world = (px - uView.xy) / uFocus.w + uView.zw;
  vec4 src = texture(uTexture, vTextureCoord);
  vec3 c = src.rgb;
  float lum = luma(c);
  float red = redness(c);
  float halftone = uTime.z;

  vec3 col = c;
  if (halftone > 0.5) {
    // Lamp pool, meant to be felt rather than seen. Danger and bone are left alone.
    float shade = smoothstep(0.55, 1.3, length((px - uLamp.xy) / uLamp.zw));
    float keep = max(red, smoothstep(0.32, 0.55, lum));
    col = c * (1.0 - 0.3 * shade * (1.0 - keep));
    col += uTint.rgb * 0.035 * dots(world, (1.0 - shade) * 0.28) * (1.0 - keep);
    col = mix(col, INK, 0.45 * dots(world, shade * 0.5) * (1.0 - keep));
  }

  // A short stop only takes a little colour out, at the same brightness.
  col = mix(col, vec3(luma(col)), uTime.x * 0.3 * (1.0 - red));

  float wave = uTime.y;
  if (wave > 0.001) {
    float d = distance(px, uFocus.xy);
    float reach = smoothstep(0.0, 1.0, wave) * uFocus.z;
    float frozen = uTint.w > 0.5 ? 1.0 - smoothstep(reach - 2.0, reach + 2.0, d) : wave;
    float near = 1.0 - smoothstep(30.0 * uFocus.w, 42.0 * uFocus.w, d);
    vec3 ramp = mix(INK, BONE, clamp((lum - 0.025) * 1.12, 0.0, 1.0));
    // Only the dim felt and its painted lines take a screen. Near-black (the halos under bullets and
    // their paths) stays clean.
    float field = smoothstep(0.06, 0.085, lum);
    float spot = 1.0 - smoothstep(60.0, 420.0, d);
    float cover = (smoothstep(0.095, 0.4, lum) * 0.26 + spot * spot * 0.055) * field;
    vec3 still = halftone > 0.5 ? mix(INK, BONE * 0.66, dots(world, cover)) : mix(INK, ramp, 0.6);
    // Anything drawn bright, and the player, keeps its full shading.
    still = mix(still, ramp, max(smoothstep(0.27, 0.36, lum), near));
    // A trace of the room's own colour stays in the dim paper, so each act's table is still its own when stopped.
    still = max(still + (c - vec3(lum)) * 0.45 * (1.0 - smoothstep(0.25, 0.4, lum)), 0.0);
    still = mix(still, vec3(c.r, c.g * 0.62, c.b * 0.62), red);
    // Gold is what a room wants (spotlight, mark, debt clock) and keeps its colour, as danger does.
    float gold = smoothstep(0.14, 0.3, c.g - c.b) * smoothstep(0.02, 0.12, c.r - c.g);
    still = mix(still, c, gold);
    still = mix(still, vec3(1.0, 0.975, 0.93), smoothstep(0.86, 0.93, lum) * (1.0 - red));
    // A stopped dial round the player: its ticks only creep as world time does.
    float dial = 74.0 * uFocus.w;
    float a = atan(px.y - uFocus.y, px.x - uFocus.x) / 6.28318 + uTime.w * 0.08;
    float tick = step(0.84, fract(a * 48.0)) * (1.0 - smoothstep(2.5, 3.5, abs(d - dial)));
    float major = step(0.96, fract(a * 12.0)) * (1.0 - smoothstep(6.5, 8.0, abs(d - dial)));
    still = mix(still, BONE, max(tick * 0.3, major * 0.55) * (1.0 - red) * step(0.045, lum));
    col = mix(col, still, frozen);
    // The wave front, visible only while it travels.
    float front = (1.0 - smoothstep(1.0, 4.0, abs(d - reach))) * uTint.w;
    col = mix(col, BONE, front * wave * (1.0 - wave) * 1.6);
  }

  float cut = uCut.x;
  if (cut > 0.001) {
    vec2 q = px - uFocus.xy;
    float a = atan(q.y, q.x) * 26.0;
    float n = fract(sin(floor(a) * 91.7) * 43758.5);
    float ray = step(0.45, n) * step(abs(fract(a) - 0.5), 0.3 * smoothstep(90.0, 620.0, length(q)));
    vec3 neg = lum > 0.3 ? INK : BONE * 0.7;
    neg = mix(neg, INK, ray);
    neg = mix(neg, vec3(0.78, 0.14, 0.11), red);
    col = mix(col, neg, cut);
  }
  finalColor = vec4(col, src.a);
}
`;

export type PrintUniforms = Record<'uTime' | 'uFocus' | 'uView' | 'uLamp' | 'uTint' | 'uCut', Float32Array>;

export function createPrintFilter(): { filter: Filter; uniforms: PrintUniforms } {
  const vec4 = (): { value: Float32Array; type: 'vec4<f32>' } => ({ value: new Float32Array(4), type: 'vec4<f32>' });
  const filter = new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: 'print-pass' }),
    resources: {
      printUniforms: { uTime: vec4(), uFocus: vec4(), uView: vec4(), uLamp: vec4(), uTint: vec4(), uCut: vec4() },
    },
    resolution: 'inherit',
    antialias: 'inherit',
  });
  return { filter, uniforms: filter.resources.printUniforms.uniforms };
}
