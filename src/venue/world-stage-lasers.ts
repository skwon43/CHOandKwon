import {
  AdditiveBlending,
  DoubleSide,
  InstancedMesh,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import type { createWorldStageDisplay } from "./world-stage-display";

// Floor fans and two overhead banks on the back truss share one draw call.
export function stageLasers(display: ReturnType<typeof createWorldStageDisplay>) {
  const { music, resonance, time, violet, teal, shape, impact } = display.uniforms;
  const material = new ShaderMaterial({
    name: "Deck diffraction fans",
    uniforms: { music, resonance, time, violet, teal, shape, impact },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: `
      uniform vec4 music;
      uniform float time, impact;
      varying float chase;
      uniform vec3 shape;
      varying float roof;
      varying vec2 beam;
      varying float bank;
      void main(){
        bank = gl_InstanceID < 7 ? -1.0 : 1.0;
        float lane = mod(float(gl_InstanceID), 7.0) / 6.0;
        float sweep = 0.5 + 0.5 * sin(time * 0.87);
        float width = 1.46 + music.y * 1.35 + sweep + impact*1.32;
        vec3 origin = vec3(bank * 4.58, 1.075, -8.04);
        vec3 end = vec3(bank * (4.96 - lane * width - 0.61 * music.x), 4.34, -9.68 + lane * 0.68);
        roof=step(14.,float(gl_InstanceID));
        if(roof>0.5){
          float id=float(gl_InstanceID-14);
          bank=id<10.?-1.:1.;
          lane=mod(id,10.)/9.;
          origin=vec3(bank*2.4,4.43,-10.19);
          float spread=(lane-0.5)*(5.4+2.2*music.y+impact*4.1);
          float swing=sin(time*0.49+bank*0.25);
          vec2 red=vec2(-3.1+0.79*spread+swing,2.24+lane*1.72);
          vec2 green=vec2(0.26+1.22*spread,2.62+0.38*swing+0.12*music.x);
          vec2 white=vec2(-1.65+0.45*spread+swing*2.,2.15+1.95*lane);
          vec2 target=red*shape.x+green*shape.y+white*shape.z;
          target.x+=impact*(shape.z*1.95-shape.x*1.25);
          target.y+=impact*(shape.y*(lane-0.5)*1.53+shape.x*0.38);
          end=vec3(bank*target.x,target.y,5.2);
        }
        chase=0.5+0.5*cos(lane*6.28-time*2.3+bank*0.24);
        vec3 axis = normalize(end - origin);
        vec3 across = cross(axis, cameraPosition - origin);
        across /= max(length(across), 0.001);
        beam = vec2(uv.x * 2.0 - 1.0, uv.y);
        vec3 pt = mix(origin, end, uv.y) + across * beam.x * (0.054 + 0.065 * uv.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(pt,1.0);
      }
    `,
    fragmentShader: `
      varying vec2 beam;
      varying float bank;
      uniform vec4 music;
      uniform float resonance, impact;
      varying float chase;
      uniform vec3 violet, teal, shape;
      varying float roof;
      void main(){
        float d = abs(beam.x);
        float trail = smoothstep(0.012, 0.14, beam.y) * (1.0 - smoothstep(0.64,1.0,beam.y));
        float core = 1.0 - smoothstep(0.01, max(fwidth(beam.x),0.125), d);
        vec3 tint = mix(violet,teal,roof>0.5 ? 0.1+0.75*shape.z+0.58*shape.y : 0.51+0.43*bank);
        float gain = (0.22+music.z*0.4+impact*0.52)*(0.44+0.88*chase);
        gain *= mix(0.84,1.25*dot(shape,vec3(1.0)),roof);
        gl_FragColor = vec4(tint + core * 0.032, resonance * trail * gain * (core * 0.86 + 0.22 * exp(-d * 3.8)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  material.forceSinglePass = true;
  const mesh = new InstancedMesh(new PlaneGeometry(), material, 34);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.visible = false;
  return mesh;
}
