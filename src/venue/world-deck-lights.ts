import {
  AdditiveBlending,
  DoubleSide,
  InstancedMesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import type { createWorldStageDisplay } from "./world-stage-display";

// Two mirrored banks set just behind the downstage edge. Only the thin cross
// section facing the camera is shaded, with the room and performers occluding it.
export function createDeckLights(display: ReturnType<typeof createWorldStageDisplay>) {
  const { time, music, teal, violet } = display.uniforms;
  const material = new ShaderMaterial({
    name: "Downstage footlights",
    uniforms: {
      time,
      music,
      teal,
      violet,
      gain: { value: 0 },
      spread: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: `
    uniform float time, spread;
    varying vec2 local;
    varying float lane, lens, fade;
    void main() {
      float idx = mod(float(gl_InstanceID), 8.);
      lens = step(8.,float(gl_InstanceID));
      float bank = idx < 4. ? -1. : 1.;
      lane = mod(idx,4.) / 3.;
      vec3 from = vec3(bank*(1.48+1.65*lane),0.90,-8.26);
      float fan = 0.27 + 0.1*sin(0.53*time) + spread;
      vec3 to = vec3(bank*(1.48+1.65*lane+3.1*fan*(lane+0.15)),4.45,-9.54);
      vec3 axis = to-from;
      vec3 crossAxis = cross(axis,cameraPosition-from);
      crossAxis /= max(0.001,length(crossAxis));
      float h = uv.y;
      float x = uv.x*2.-1.;
      local = vec2(x,h);
      vec3 p = from + axis*h + crossAxis*x*(0.085+h*0.49);
      vec4 eye = modelViewMatrix * vec4(p,1.);
      if (lens>0.5) {
        local = uv*2.-1.;
        eye = modelViewMatrix * vec4(from,1.);
        eye.xy += local*vec2(0.84,0.57);
      }
      fade = smoothstep(0.32,1.45,distance(cameraPosition,from));
      gl_Position = projectionMatrix * eye;
    }`,
    fragmentShader: `
    uniform float gain;
    uniform vec3 teal, violet;
    uniform vec4 music;
    varying vec2 local;
    varying float lane, lens, fade;
    void main() {
      float d = abs(local.x);
      float y = local.y;
      float center = 1.-smoothstep(0.,0.98,d);
      float core = exp(-12.*d);
      float cone = (center*center + 0.24*core)*(1.-smoothstep(0.06,1.,y));
      float radiance = (0.19+music.x*0.09)*cone;
      vec3 hue = mix(violet,teal,0.28+0.66*lane);
      if (lens>0.5) {
        float r = length(local*vec2(1.4,1.));
        float bulb = 1.-smoothstep(0.046,0.105,r);
        float flare = exp(-6.*r)+0.41*exp(-abs(y)*65.-d*3.);
        hue = mix(hue,vec3(1.,0.93,0.76),bulb);
        radiance = (bulb*1.9+flare*0.55)*(1.-smoothstep(0.75,1.,d));
      }
      gl_FragColor = vec4(hue,fade*gain*radiance);
    }`,
  });
  material.forceSinglePass = true;
  const bank = new InstancedMesh(new PlaneGeometry(), material, 16);
  bank.frustumCulled = false;
  bank.renderOrder = 3;
  bank.visible = false;
  return bank;
}
