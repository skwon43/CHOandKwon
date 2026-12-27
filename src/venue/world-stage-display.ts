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
uniform float response, squeeze;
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


// Each live cue uses only its own shader except during a two-way fade.
// Keep transitions continuous in shared track time. Only the displacement,
// aperture and local highlights ride the measured transient.
uniform float tear;
uniform float impact;
uniform float build;

float filament(float distanceToLine, float thickness) {
  float aa = max(fwidth(distanceToLine), 0.001);
  return 1.0 - smoothstep(thickness, thickness + aa, abs(distanceToLine));
}

// Redline: a black core bending a rotating, incandescent disc of debris.
vec3 redline(vec2 p) {
  vec2 q = vec2(p.x * 0.81, p.y - 0.026);
  float tilt = 0.11*sin(time*0.52) + 0.08*music.y;
  q = mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*q;
  float radius = length(q);
  float angle = atan(q.y, q.x + 0.00001);
  float core = 0.182 + 0.052*music.x + 0.064*impact - 0.022*build;
  float d = radius - core;
  float theta = angle*3.0 - time*1.4;
  float streak = sin(theta + d*18.0 + sin(angle*7.0 + time*1.14));
  float flare = 0.5+0.5*cos(theta*2.0-3.2*d+streak);
  float warp = 0.019*streak + 0.014*sin(5.0*angle+time*2.0);
  float turbulenceBand = turbulence(vec2(d*12.0+sin(theta),cos(angle)*6.0+sin(angle)*2.0-time*0.59));
  float ring = d + warp*smoothstep(0.0,0.18,d)*(1.0+music.y);
  float spin = 0.5+0.5*sin(ring*120.0+theta*2.0+8.0*turbulenceBand);
  vec3 hot = vec3(1.0,0.72,0.48);
  vec3 fire = mix(violet,teal,flare*0.58);
  float fringe = exp(-abs(d)*11.0);
  vec3 c = fire*fringe*(0.44+1.6*spin*spin+flare);
  c += hot*(filament(d,0.0035+0.004*impact)*2.7 + 0.6*exp(-abs(d)*92.0));
  c += violet*filament(ring-0.058-0.034*music.x,0.002)*1.5;
  c += fire*exp(-abs(ring-0.112-impact*0.19)*43.0)*impact*1.6;
  c *= smoothstep(-0.013,0.0,d);
  // Split the belt into lensed arcs above and below the central shadow.
  float x = abs(q.x);
  float bend = (core+0.052)*exp(-q.x*q.x*6.7);
  float y = q.y - 0.037*sin(q.x*4.0+time*0.6);
  float belt = abs(y) - (y>0.0 ? 1.0 : 0.83)*bend;
  float flow = 0.5+0.5*cos(x*17.0+time*3.1+sin(q.x*8.2+time)+belt*41.0);
  float stream = belt+0.013*sin(x*10.0-time*1.1+flow*2.0);
  float grain = 0.5+0.5*sin(stream*235.0 + flow*3.6);
  c += (1.0-smoothstep(1.04,1.52,x)) * (
     violet*exp(-abs(belt)*8.8)*(0.44+flow*0.58)
    +fire*exp(-abs(stream)*31.0)*(1.0+grain*1.88)
    +hot*filament(stream,0.002)*(0.42+flow*1.6+music.z));
  return c;
}

// Acid: one vanishing point, rails, segmented corners and travelling gates.
vec3 acid(vec2 p) {
  vec2 q = p - vec2(0.115*sin(time*0.71),0.034*cos(time*0.56));
  float tilt = 0.048*sin(time*0.46) + 0.04*music.y;
  q = mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*q;
  vec2 wall = abs(q)*vec2(0.405,1.0);
  float r = max(0.016,max(wall.x,wall.y));
  float side = min(wall.x,wall.y)/r;
  float depth = log(r)*2.25-time*0.93-impact*0.38+build*0.31;
  float gate = fract(depth)-0.5;
  float lane = floor(depth);
  float chase = 0.5+0.5*cos(lane*2.0944+time*1.51);
  float depthFade = smoothstep(0.028,0.23,r);
  float corner = smoothstep(0.57,0.98,side);
  float bars = smoothstep(0.10,0.13,abs(fract(side*5.0)-0.5));
  float rail = abs(fract(side*3.0)-0.5);
  vec3 mint = vec3(0.62,1.0,0.78);
  vec3 chrome = mix(violet,teal,0.12+0.58*chase);
  float strip = filament(gate,0.017+0.032*chase+0.028*impact);
  float edge = filament(gate-0.105,0.006)*bars;
  float inset = smoothstep(0.31,0.36,side)*filament(gate+0.13,0.009);
  vec3 c = chrome*((0.27+chase*1.7+corner*1.9)*strip+edge*(0.3+music.z)+inset);
  c += violet*exp(-abs(gate)*9.0)*(0.24+chase*0.56);
  c += mint*(corner*strip*1.72+filament(side-0.974,0.004)*(0.46+impact));
  c += violet*filament(rail,0.006)*(0.16+0.36*impact)*smoothstep(0.0,0.32,abs(gate));
  c += (mint+violet)*exp(-abs(r-0.12-0.45*(1.0-impact))*33.0)*impact*bars;
  return c*depthFade;
}

// Halogen: two banks of moving vertical mirrors split a continuous wave
// into staggered ribbons. Narrow specular edges catch the high frequencies.
vec3 halogen(vec2 p) {
  float x = abs(p.x);
  float column = floor(x*13.0);
  float panel = fract(x*13.0)-0.5;
  float a = column*0.42-time*1.75;
  float phase = x*4.25-time*1.05+0.11*sin(a);
  float fan = 0.06+0.32*impact+0.15*music.x;
  float hinge = 0.13*sin(phase) + 0.048*cos(a*2.0) + 0.024;
  float aperture = 0.036 + 0.25*pow(0.5+0.5*sin(a),2.0) + fan*(0.25+x*0.49);
  float y = p.y-hinge;
  float tilt = 0.1+0.28*sin(a*0.62);
  float edge = abs(panel) - (0.24+0.17*cos(a+time*0.82));
  float pane = 1.0-smoothstep(-0.048,0.04,edge);
  float ends = 1.0-smoothstep(aperture-0.02,aperture+0.02,abs(y+panel*tilt*0.16));
  float sweep = y+panel*tilt*0.31+0.092*sin(phase*1.54);
  float shine = exp(-abs(sweep)*14.0);
  vec3 ivory = vec3(1.0,0.94,0.78);
  vec3 c = mix(violet,teal,shine) * pane * ends * (0.2+1.45*shine+0.54*panel);
  c += ivory*filament(edge,0.012)*ends*(0.44+shine*1.56+music.z);
  c += teal*exp(-abs(y)*9.0)*0.22;
  float fold = 0.24*sin(x*3.5-time*0.88)+0.065*sin(x*7.0+time*0.5);
  float ribbon = p.y - fold - 0.11*panel*tilt;
  c += ivory*(filament(ribbon,0.003+0.003*impact)*2.1 + 0.48*exp(-abs(ribbon)*37.0));
  c += violet*filament(abs(ribbon)-0.034-0.07*music.y,0.002)*1.35;
  c += ivory*exp(-abs(x-(1.0-impact)*1.83)*9.0)*impact*ends;
  return c*smoothstep(0.014,0.21,x);
}

void main() {
  vec2 p = (panelUv - 0.5) * vec2(3.5, 1.0);
  if(tear>0.0){
    float row=floor((p.y+0.5)*29.0-time*4.);
    float delta=fract(sin(row*32.716)*4273.)-.5;
    p.x+=tear*delta*step(.29,abs(delta))*.45;
  }
  vec2 original=p;
  p*=1.+squeeze*vec2(1.65,.45);
  vec3 artwork=vec3(0.0);
  if (shape.x>0.001) artwork += redline(p)*shape.x;
  if (shape.y>0.001) artwork += acid(p)*shape.y;
  if (shape.z>0.001) artwork += halogen(p)*shape.z;
  if (dot(shape,vec3(1.0)) < 0.001) {
    artwork = paint(pattern,p,time);
    if (patternMix < 0.999) artwork = mix(paint(previousPattern,p,previousTime),artwork,patternMix);
  }
  artwork*=1.-smoothstep(1.72,1.85,abs(p.x))*squeeze;
  p=original;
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
    vec3 poster = artwork*mix(0.09,0.69,smoothstep(0.48,1.23,abs(p.x))) + violet*(0.13*halo + 0.025);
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
    squeeze: { value: 0 },
    time: { value: 0 },
    previousTime: { value: 0 },
    pattern: { value: 0 },
    previousPattern: { value: 0 },
    patternMix: { value: 1 },
    level: { value: 0.45 },
    detail: { value: 0 },
    music: { value: new Vector4() },
    resonance: { value: 0 },
    tear: { value: 0 },
    impact: { value: 0 },
    build: { value: 0 },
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
  float wave = 0.5 + 0.5 * sin(panelUv.y * 5.6 + side * 0.76 - time * 1.2);
  float chase = exp(-abs(panelUv.y - (1.0-music.w))*9.0);
  float segments = smoothstep(0.0,0.1,fract(panelUv.y*19.0));
  vec3 tube = mix(violet, teal, 0.06 + 0.38 * wave);
  vec3 core = mix(tube, vec3(0.78, 0.81, 1.0), width * 0.43);
  float sweep = 1.0 - smoothstep(0.015, 0.16, abs(panelUv.y - (music.y + 0.15 * side)));
  core += vec3(0.86, 0.96, 1.0) * (music.z * sweep * 1.9 + music.w * 0.5);
  core += mix(teal, vec3(1.0), 0.45) * chase * music.w * 3.6;
  gl_FragColor = vec4(tube * 0.02 + core * width * ends * segments * level * (0.45 + 0.76*wave), 1.0);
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
