// Prototype: one full-screen "print" pass = spot-lamp halftone while moving, two-ink print while time is stopped,
// and a one-off linocut negative for big hands. Would replace src/render/timefx.ts plus the vignette sprite.
import { Filter, GlProgram, defaultFilterVert } from 'pixi.js';

const FRAGMENT = `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform vec4 uState;   // stall 0..1, hand cut 0..1, quality 0|1, world time
uniform vec4 uFocus;   // player x, y (css px), wave reach, zoom
uniform vec4 uLamp;    // lamp x, y, radius x, radius y
uniform vec4 uTint;    // act light colour

const vec3 INK = vec3(0.050, 0.032, 0.035);
const vec3 BONE = vec3(0.937, 0.902, 0.824);

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float redness(vec3 c) { return smoothstep(0.16, 0.42, c.r - max(c.g, c.b)); }

// Round dot screen; cover is the fraction of the cell that takes ink.
float dots(vec2 px, float cover, float period) {
  vec2 p = mat2(0.966, -0.259, 0.259, 0.966) * px / period;
  float r = sqrt(clamp(cover, 0.0, 1.0) * 0.3183);
  float aa = 0.6 / period;
  return (1.0 - smoothstep(r - aa, r + aa, length(fract(p) - 0.5))) * step(0.004, cover);
}

void main() {
  vec2 px = vTextureCoord * uInputSize.xy + uOutputFrame.xy;
  vec4 src = texture(uTexture, vTextureCoord);
  vec3 c = src.rgb;
  float lum = luma(c);
  float red = redness(c);
  float hi = uState.z;

  // Moving: a lamp pool. Light prints as sparse tinted dots, shade as ink dots; danger and bone are left alone.
  float shade = smoothstep(0.55, 1.25, length((px - uLamp.xy) / uLamp.zw));
  float keep = max(red, smoothstep(0.35, 0.6, lum));
  vec3 live = c * mix(1.0 - 0.34 * shade, 1.0, keep);
  if (hi > 0.5) {
    live += uTint.rgb * 0.085 * dots(px, (1.0 - shade) * 0.34, 6.0) * (1.0 - keep);
    live = mix(live, INK, dots(px, shade * 0.6, 6.0) * (1.0 - keep));
  }

  vec3 col = live;
  float stall = uState.x;
  if (stall > 0.001) {
    float d = distance(px, uFocus.xy);
    float reach = stall * uFocus.z;
    float frozen = 1.0 - smoothstep(reach - 1.5, reach + 1.5, d);
    // Stopped: the moment becomes a two-ink print. Felt goes to a dot screen that thickens around the player.
    float tone = smoothstep(0.035, 0.72, lum);
    float spot = 1.0 - smoothstep(60.0, 420.0, d);
    vec3 still;
    if (hi > 0.5) {
      // felt stays almost bare ink; only the spot round the player and real midtones take a screen
      float cover = smoothstep(0.095, 0.55, lum) * 0.62 + spot * spot * 0.11;
      still = mix(INK, BONE * 0.9, max(dots(px, cover, 6.5), smoothstep(0.46, 0.56, lum)));
      // red plate slipped off register
      float ghost = redness(texture(uTexture, vTextureCoord - vec2(3.0, 2.0) * uInputSize.zw).rgb);
      still = mix(still, vec3(0.62, 0.12, 0.10), ghost * (1.0 - red));
    } else {
      still = mix(INK, BONE, clamp((lum - 0.025) * 1.12, 0.0, 1.0));
    }
    still = mix(still, vec3(c.r, c.g * 0.62, c.b * 0.62), red);
    // A stopped dial around the player: ticks only creep as world time does.
    float dial = 74.0 * uFocus.w;
    float a = atan(px.y - uFocus.y, px.x - uFocus.x) / 6.28318 + uState.w * 0.08;
    float tick = step(0.82, fract(a * 48.0)) * (1.0 - smoothstep(3.0, 4.5, abs(d - dial)));
    float major = step(0.955, fract(a * 12.0)) * (1.0 - smoothstep(8.0, 9.5, abs(d - dial)));
    still = mix(still, BONE, max(tick * 0.55, major * 0.85) * (1.0 - red) * stall);
    col = mix(live, still, frozen);
    // the wave front, visible only while it travels
    float front = 1.0 - smoothstep(2.0, 6.0, abs(d - reach));
    col = mix(col, BONE, front * stall * (1.0 - stall) * 3.0);
  }

  float cut = uState.y;
  if (cut > 0.001) {
    vec2 q = px - uFocus.xy;
    float a = atan(q.y, q.x) * 26.0;
    float n = fract(sin(floor(a) * 91.7) * 43758.5);
    float ray = step(0.45, n) * step(abs(fract(a) - 0.5), 0.3 * smoothstep(90.0, 620.0, length(q)));
    vec3 neg = lum > 0.3 ? INK : BONE * 0.84;
    neg = mix(neg, INK, ray);
    neg = mix(neg, vec3(0.80, 0.14, 0.11), red);
    col = mix(col, neg, cut);
  }
  finalColor = vec4(col, src.a);
}
`;

export function createPrintFilter(): { filter: Filter; uniforms: Record<'uState' | 'uFocus' | 'uLamp' | 'uTint', Float32Array> } {
  const filter = new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: 'print-pass' }),
    resources: {
      printUniforms: {
        uState: { value: new Float32Array(4), type: 'vec4<f32>' },
        uFocus: { value: new Float32Array(4), type: 'vec4<f32>' },
        uLamp: { value: new Float32Array(4), type: 'vec4<f32>' },
        uTint: { value: new Float32Array(4), type: 'vec4<f32>' },
      },
    },
    resolution: 'inherit',
    antialias: 'inherit',
  });
  return { filter, uniforms: filter.resources.printUniforms.uniforms };
}
