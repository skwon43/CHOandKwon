import { Color, ShaderMaterial } from "three";

const vertexShader = `
varying vec2 panelUv;
void main() {
  panelUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = `
uniform float time;
uniform float previousTime;
uniform float pattern;
uniform float previousPattern;
uniform float patternMix;
uniform float level;
uniform float detail;
uniform vec3 violet;
uniform vec3 teal;
varying vec2 panelUv;

vec3 paint(float id, vec2 p, float time) {
  float bands;
  float tint;
  if (id < 0.5) {
    // Energy Flow
    float center = 0.19 * sin(p.x * 2.6 - time * 0.42)
      + 0.07 * sin(p.x * 5.5 + time * 0.28);
    float distanceToRibbon = abs(p.y - center);
    float ribbon = exp(-9.0 * distanceToRibbon);
    float striation = 0.66 + 0.34 * cos(30.0 * distanceToRibbon - 2.0 * p.x);
    bands = ribbon * mix(0.82, striation, detail);
    tint = 0.5 + 0.5 * sin(1.3 * p.x - time * 0.25);
  } else if (id < 1.5) {
    // Geometric Tunnel
    vec2 skew = vec2(p.x * 0.42, p.y * 1.16);
    float radius = max(abs(skew.x), abs(skew.y)) + 0.30 * min(abs(skew.x), abs(skew.y));
    float ring = abs(fract(radius * 7.0 - time * 0.28) - 0.5);
    bands = (1.0 - smoothstep(0.025, 0.20, ring)) * (0.25 + 0.75 * radius);
    tint = smoothstep(-0.6, 0.6, p.x + p.y);
  } else if (id < 2.5) {
    // Particle Flow
    vec2 cells = p * vec2(9.0, 15.0);
    cells.x -= time * (0.82 + floor(cells.y) * 0.028);
    cells.x += floor(cells.y) * 0.398;
    vec2 distanceToParticle = (fract(cells) - 0.5) * vec2(0.7, 1.0);
    float size = mix(0.21, 0.14 + 0.13 * fract(floor(cells.x) * 0.618), detail);
    bands = 1.0 - smoothstep(size * 0.34, size, length(distanceToParticle));
    tint = fract(floor(cells.y) * 0.214);
  } else {
    // Spectrum Style uses procedural bars.
    vec2 grid = vec2(panelUv.x * 54.0, abs(p.y) * 24.0);
    float index = floor(grid.x);
    float height = 2.8 + 6.0 * pow(abs(sin(index * 0.25 - time * 0.53)), 2.0)
      + 2.0 * sin(index * 0.56 + time * 0.62);
    bands = (1.0 - smoothstep(height - 0.8, height + 0.9, floor(grid.y)))
      * smoothstep(0.04, 0.18, 0.5 - abs(fract(grid.x) - 0.5));
    bands *= mix(1.0, smoothstep(0.0, 0.17, fract(grid.y)), detail);
    tint = smoothstep(0.0, 10.0, grid.y);
  }
  return mix(violet, teal, clamp(tint, 0.0, 1.0)) * bands;
}

void main() {
  vec2 p = (panelUv - 0.5) * vec2(3.5, 1.0);
  vec3 artwork = paint(pattern, p, time);
  if (patternMix < 0.999) {
    artwork = mix(paint(previousPattern, p, previousTime), artwork, patternMix);
  }
  vec2 edge = abs(panelUv - 0.5) * 2.0;
  float frame = (1.0 - smoothstep(0.81, 1.0, edge.x))
    * (1.0 - smoothstep(0.87, 1.0, edge.y));
  float scanStrength = detail * (1.0 - smoothstep(1.4, 3.0, fwidth(panelUv.y) * 460.0));
  float scan = mix(1.0, 0.86 + 0.14 * sin(panelUv.y * 460.0), scanStrength);
  gl_FragColor = vec4(vec3(0.009, 0.013, 0.026) + artwork * (level * scan * frame), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createWorldStageDisplay() {
  const uniforms = {
    time: { value: 0 },
    previousTime: { value: 0 },
    pattern: { value: 0 },
    previousPattern: { value: 0 },
    patternMix: { value: 1 },
    level: { value: 0.45 },
    detail: { value: 0 },
    violet: { value: new Color("#a679fa") },
    teal: { value: new Color("#46e6d1") },
  };
  return {
    uniforms,
    material: new ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      name: "Sublevel LED visuals",
    }),
  };
}
