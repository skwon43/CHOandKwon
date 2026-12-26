import { CanvasTexture, ShaderMaterial, SRGBColorSpace, Vector4 } from "three";
import { createClubLook } from "./world-club";
import { createStageBill } from "./world-stage-bill";

const vertexShader = `
varying vec2 panelUv;
void main() {
  panelUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = `
uniform float time;
uniform sampler2D sleeve;
uniform sampler2D bill;
uniform float lettering;
uniform float showSleeve;
uniform float response;
uniform float previousTime;
uniform float pattern;
uniform float previousPattern;
uniform float patternMix;
uniform float level;
uniform float detail;
uniform vec4 music;
uniform float resonance;
uniform vec3 shape;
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
  float bands=0.;
  float tint=0.;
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

// Backlit disc behind the performer, with rippling diffraction fringes.
vec3 eclipse(vec2 p) {
  vec2 q = vec2(p.x * 0.81, p.y - 0.062);
  float radius = length(q);
  float angle = atan(q.y, q.x + 0.00001);
  float orbit = time * 0.48;
  float arc = sin(angle * 3.0 - orbit) * 0.55 + sin(angle * 7.0 + orbit * 2.0) * 0.25;
  float rim = radius - (0.225 + music.x * 0.048 + music.w * 0.035);
  float wave = rim + arc * (0.009 + music.y * 0.02);
  float hue = smoothstep(-0.38, 0.38, q.x + q.y * 0.44 + arc * 0.14);
  vec3 light = mix(violet,teal,hue);
  float halo = exp(-abs(wave) * 13.0);
  float core = exp(-abs(wave) * 130.0);
  float rays = 0.5 + 0.5 * sin(angle * 91.0 + arc * 7.0 + orbit);
  float corona = exp(-abs(wave) * (23.0 - 12.0 * music.z)) * rays;
  float flank = abs(p.x);
  float curve = p.y - 0.03 - 0.17 * sin(flank * 3.8 - orbit + music.y * 0.6);
  float ripples = curve + (0.11 + 0.08 * music.x) * sin(5.0 * flank + curve * 4.5 + orbit);
  float ribbons = pow(0.5 + 0.5 * cos(ripples * 91.0 + time), 7.0)
    * exp(-abs(curve) * 6.0) * smoothstep(0.26,0.64,flank);
  float streak = exp(-abs(q.y) * 110.0) * exp(-abs(q.x) * 1.2);
  float mask = smoothstep(-0.028, 0.012, wave);
  vec3 plasma = light * (halo * 1.3 + corona * detail + ribbons * (0.6 + music.y));
  plasma += (light + vec3(0.65)) * (core * 1.6 + streak * 0.58);
  return plasma * mask + light * 0.12 * exp(-abs(wave) * 16.0);
}

void main() {
  vec2 p = (panelUv - 0.5) * vec2(3.5, 1.0);
  vec3 artwork = paint(pattern, p, time);
  if (patternMix < 0.999) {
    artwork = mix(paint(previousPattern, p, previousTime), artwork, patternMix);
  }
  if (resonance > 0.001) {
    float blend = 0.78 * resonance;
    vec3 corona = eclipse(p);
    float slot = mix(previousPattern, pattern, patternMix);
    float reveal = smoothstep(0.0, 1.0, slot);
    artwork = artwork * (1.0 - blend + 0.44 * reveal * resonance)
      + corona * resonance * (1.0 - 0.58 * reveal);
  }
  // A cut-out solar disc, receding frames and a bank of tungsten slats.
  float weight = dot(shape,vec3(1.));
  if(weight>0.001){
    vec2 q=vec2(p.x*0.82,p.y-0.02);
    float radius=length(q);
    float sun=0.327+music.x*0.055+music.w*0.036;
    float mask=1.-smoothstep(sun-0.006,sun,radius);
    float slice=smoothstep(0.1,0.23,fract((q.y+0.48)*16.-time*0.09));
    vec3 solar=mix(violet,teal,smoothstep(-0.13,0.42,q.y))*mask*(0.46+0.95*slice);
    solar+=violet*(exp(-abs(radius-sun)*7.)*0.75+0.18*exp(-abs(q.y)*6.));
    float tunnel=max(abs(q.x)*0.52,abs(q.y));
    float line=abs(fract(log(max(0.03,tunnel))*2.75-time*0.57-music.x*0.18)-0.5);
    float edgeWidth=clamp(fwidth(tunnel)*6./max(0.1,tunnel),0.035,0.25);
    vec3 grid=mix(teal,violet,tunnel*2.)*smoothstep(0.04,0.29,tunnel)
      *(1.-smoothstep(0.,edgeWidth,line)+0.25*exp(-line*7.));
    float x=abs(p.x)*6.;
    float slit=abs(fract(x)-0.5);
    float envelope=0.5+0.5*cos(floor(x)*1.36-time*2.1);
    vec3 shutters=mix(violet,teal,envelope*envelope)*(0.3+envelope)
       *(1.-smoothstep(0.02,0.115+0.18*music.y,slit)+0.24*exp(-slit*4.))
       * smoothstep(0.1,0.4,abs(p.x));
    artwork=artwork*(1.-0.965*weight)+solar*shape.x+grid*shape.y+shutters*shape.z;
  }
  if(showSleeve>0.){
    vec2 artUV=p/0.86+0.5;
    float border=max(abs(artUV.x-0.5),abs(artUV.y-0.5));
    artwork=mix(artwork,texture2D(sleeve,artUV).rgb*2.8,showSleeve*(1.-smoothstep(.485,.5,border)));
  }
  if(lettering > 0.001 && showSleeve < 0.5) {
    float typeMask = texture2D(bill, panelUv).a;
    float ring = length(vec2(p.x*0.62, p.y-0.05));
    float halo = exp(-abs(ring - 0.62 - 0.025*music.x)*9.);
    vec3 ink = mix(teal, vec3(1.,0.93,0.83),0.79);
    vec3 poster = artwork*0.20 + violet*(0.19*halo + 0.055);
    poster += ink*typeMask*(3.65 + 0.42*music.w);
    artwork = mix(artwork,poster,lettering);
  }
  float wave=abs(abs(p.x)-(1.-response)*1.94);
  artwork+=teal*exp(-wave*11.)*response*.88;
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

export function createWorldStageDisplay(look = createClubLook()) {
  const bill = createStageBill();
  const uniforms = {
    bill: { value: null as CanvasTexture | null },
    lettering: { value: 0 },
    sleeve: { value: null as CanvasTexture | null },
    showSleeve: { value: 0 },
    response: { value: 0 },
    time: { value: 0 },
    previousTime: { value: 0 },
    pattern: { value: 0 },
    previousPattern: { value: 0 },
    patternMix: { value: 1 },
    level: { value: 0.45 },
    detail: { value: 0 },
    music: { value: new Vector4() },
    resonance: { value: 0 },
    shape: { value: look.shape },
    violet: { value: look.base },
    teal: { value: look.accent },
  };
  return {
    uniforms,
    bill(name: string, song: string) {
      uniforms.bill.value = bill.write(name, song);
    },
    disposeBill: bill.dispose,
    setImage(image: HTMLCanvasElement | null) {
      uniforms.sleeve.value?.dispose();
      const tex = image ? new CanvasTexture(image) : null;
      if (tex) {
        tex.flipY = false;
        tex.colorSpace = SRGBColorSpace;
      }
      uniforms.sleeve.value = tex;
    },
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
uniform vec4 music;
uniform vec3 violet;
uniform vec3 teal;
varying vec2 panelUv;

void main() {
  float width = 1.0 - smoothstep(0.19, 0.5, abs(panelUv.x - 0.5));
  float ends = smoothstep(0.0, 0.023, panelUv.y) * (1.0 - smoothstep(0.977, 1.0, panelUv.y));
  float wave = 0.5 + 0.5 * sin(panelUv.y * 4.6 + side * 0.76 - time * 0.32);
  vec3 tube = mix(violet, teal, 0.06 + 0.38 * wave);
  vec3 core = mix(tube, vec3(0.78, 0.81, 1.0), width * 0.43);
  float sweep = 1.0 - smoothstep(0.015, 0.16, abs(panelUv.y - (music.y + 0.15 * side)));
  core += vec3(0.86, 0.96, 1.0) * (music.z * sweep * 1.9 + music.w * 0.5);
  gl_FragColor = vec4(tube * 0.05 + core * width * ends * (0.39 + level * 0.86), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createWorldStageBar(
  display: ReturnType<typeof createWorldStageDisplay>,
  side: -1 | 1,
) {
  const { time, level, violet, teal, music } = display.uniforms;
  return new ShaderMaterial({
    uniforms: { time, level, violet, teal, music, side: { value: side } },
    vertexShader,
    fragmentShader: barFragment,
    name: "Sublevel stage LED bars",
  });
}
