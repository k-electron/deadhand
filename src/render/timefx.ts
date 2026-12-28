import { Filter, GlProgram, defaultFilterVert } from 'pixi.js';

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uAmount;

void main() {
  vec4 c = texture(uTexture, vTextureCoord);
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  float red = smoothstep(0.16, 0.42, c.r - max(c.g, c.b));
  vec3 mono = mix(vec3(0.050, 0.032, 0.035), vec3(0.937, 0.902, 0.824), clamp((lum - 0.025) * 1.12, 0.0, 1.0));
  vec3 kept = vec3(c.r, c.g * 0.62, c.b * 0.62);
  finalColor = vec4(mix(c.rgb, mix(mono, kept, red), uAmount), c.a);
}
`;

/** Drains the scene to bone-and-red as time stalls. WebGL only; other backends keep full colour. */
export function createTimeFilter(): { filter: Filter; set(amount: number): void } {
  const filter = new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: 'time-drain' }),
    resources: { timeUniforms: { uAmount: { value: 0, type: 'f32' } } },
    resolution: 'inherit',
    antialias: 'inherit',
  });
  const uniforms = filter.resources.timeUniforms.uniforms as { uAmount: number };
  return {
    filter,
    set(amount) {
      uniforms.uAmount = amount;
      filter.enabled = amount > 0.01;
    },
  };
}
