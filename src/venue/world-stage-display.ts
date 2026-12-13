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

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float turbulence(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(cell), hash21(cell + vec2(1.0, 0.0)), f.x),
    mix(hash21(cell + vec2(0.0, 1.0)), hash21(cell + 1.0), f.x),
    f.y
  );
}

vec3 energyFlow(vec2 p, float seconds) {
  float drift = seconds * 0.28;
  float wavering = sin(p.x * 2.12 + drift);
  float first = 0.23 * wavering + 0.11 * sin(p.x * 4.10 - drift * 0.76);
  float second = -0.27 * sin(p.x * 1.63 - 0.9 - drift * 0.55)
    + 0.09 * cos(p.x * 5.10 + drift * 0.58);
  float fold = sin(p.x * 9.5 - drift * 0.56 + p.y * 6.0);
  float warp = 0.0;
  if (detail > 0.25) {
    warp = (turbulence(p * vec2(5.3, 12.0) + vec2(-drift * 0.61, drift * 0.24)) - 0.5)
      * (0.048 + 0.041 * detail);
  }
  float channel = p.y + warp;
  vec3 web = abs(vec3(
    channel - first,
    channel - first - 0.068 * fold,
    channel - second + 0.038 * fold
  ));
  vec3 veil = 1.0 - smoothstep(vec3(0.01), vec3(0.14, 0.13, 0.17), web);
  vec3 wire = 1.0 - smoothstep(vec3(0.0018), vec3(0.013, 0.010, 0.015), web);
  float crossLight = wire.x * wire.z + 0.22 * wire.y * wire.z;
  vec3 color = violet * (veil.x * 0.22 + veil.y * 0.15 + wire.x * 0.99 + wire.y * 0.76)
    + teal * (veil.z * 0.29 + wire.z * 1.31);
  color += vec3(0.55, 0.71, 0.93) * crossLight;
  if (detail > 0.25) {
    float filaments = 1.0 - smoothstep(0.001, 0.007, abs(web.x - 0.037 * sin(p.x * 14.8 - 2.1 * drift)));
    filaments *= 0.4 + 0.6 * abs(wavering);
    vec2 cell = p * vec2(43.0, 67.0) + vec2(-0.56, 0.12) * drift;
    float dust = step(0.947, hash21(floor(cell)));
    dust *= 1.0 - smoothstep(0.05, 0.31, length(fract(cell) - 0.5));
    color += mix(teal, violet, 0.48) * detail * (0.38 * filaments + 0.28 * dust);
  }
  return color;
}

vec3 paint(float id, vec2 p, float seconds) {
  float bands;
  float tint;
  if (id < 0.5) {
    return energyFlow(p, seconds);
  } else if (id < 1.5) {
    // Geometric Tunnel
    vec2 skew = vec2(p.x * 0.42, p.y * 1.16);
    float radius = max(abs(skew.x), abs(skew.y)) + 0.30 * min(abs(skew.x), abs(skew.y));
    float ring = abs(fract(radius * 7.0 - seconds * 0.28) - 0.5);
    bands = (1.0 - smoothstep(0.025, 0.20, ring)) * (0.25 + 0.75 * radius);
    tint = smoothstep(-0.6, 0.6, p.x + p.y);
  } else if (id < 2.5) {
    // Particle Flow
    vec2 cells = p * vec2(9.0, 15.0);
    cells.x -= seconds * (0.82 + floor(cells.y) * 0.028);
    cells.x += floor(cells.y) * 0.398;
    vec2 distanceToParticle = (fract(cells) - 0.5) * vec2(0.7, 1.0);
    float size = mix(0.21, 0.14 + 0.13 * fract(floor(cells.x) * 0.618), detail);
    bands = 1.0 - smoothstep(size * 0.34, size, length(distanceToParticle));
    tint = fract(floor(cells.y) * 0.214);
  } else {
    // Spectrum Style uses procedural bars.
    vec2 grid = vec2(panelUv.x * 54.0, abs(p.y) * 24.0);
    float index = floor(grid.x);
    float wave = sin(index * 0.25 - seconds * 0.53);
    float height = 2.8 + 6.0 * wave * wave + 2.0 * sin(index * 0.56 + seconds * 0.62);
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
  float frame = (1.0 - smoothstep(0.90, 1.0, edge.x))
    * (1.0 - smoothstep(0.93, 1.0, edge.y));
  float scanStrength = 0.4 * detail * (1.0 - smoothstep(1.4, 3.0, fwidth(panelUv.y) * 460.0));
  float scan = mix(1.0, 0.86 + 0.14 * sin(panelUv.y * 460.0), scanStrength);
  vec3 panelBlack = vec3(0.003, 0.008, 0.022);
  gl_FragColor = vec4(panelBlack + artwork * (level * scan * frame), 1.0);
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
    violet: { value: new Color("#a06aff") },
    teal: { value: new Color("#24d9ff") },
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

const barFragment = `
uniform float time;
uniform float level;
uniform float side;
uniform vec3 violet;
uniform vec3 teal;
varying vec2 panelUv;

void main() {
  float width = 1.0 - smoothstep(0.19, 0.5, abs(panelUv.x - 0.5));
  float ends = smoothstep(0.0, 0.023, panelUv.y) * (1.0 - smoothstep(0.977, 1.0, panelUv.y));
  float wave = 0.5 + 0.5 * sin(panelUv.y * 4.6 + side * 0.76 - time * 0.32);
  vec3 tube = mix(violet, teal, 0.06 + 0.38 * wave);
  vec3 core = mix(tube, vec3(0.78, 0.81, 1.0), width * 0.43);
  gl_FragColor = vec4(tube * 0.05 + core * width * ends * (0.39 + level * 0.86), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createWorldStageBar(
  display: ReturnType<typeof createWorldStageDisplay>,
  side: -1 | 1,
) {
  const { time, level, violet, teal } = display.uniforms;
  return new ShaderMaterial({
    uniforms: { time, level, violet, teal, side: { value: side } },
    vertexShader,
    fragmentShader: barFragment,
    name: "Sublevel stage LED bars",
  });
}
