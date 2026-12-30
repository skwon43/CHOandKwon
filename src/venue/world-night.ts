import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  FogExp2,
  Group,
  Mesh,
  MultiplyBlending,
  PlaneGeometry,
  Points,
  type Scene,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from "three";
import type { StudioQuality } from "../../docs/world-02-a/studio/quality";
import type { ClubLook } from "./world-club";

function ramp(time: number, start: number, end: number) {
  const x = Math.min(1, Math.max(0, (time - start) / (end - start)));
  return x * x * (3 - 2 * x);
}

// Absolute show time, never the instant a browser joins or resumes audio.
export function houseCue(seconds: number, live: boolean, reduced: boolean) {
  if (!live || reduced) return { blackout: 0, key: live ? 0.55 : 0.14, rig: 1 };
  const rig = ramp(seconds, 1.55, 3.4);
  return {
    blackout: ramp(seconds, 0, 0.32) * (1 - ramp(seconds, 0.62, 1.39)),
    key: ramp(seconds, 0.62, 1.32) * (1 - 0.38 * rig),
    rig,
  };
}

// Reuse the existing artist light. Keep the opening blackout and closing credit in charge.
export function artistFocus(
  seconds: number,
  duration: number,
  vocal: boolean,
  encoreAge: number,
) {
  const open = ramp(seconds, 3.4, 4.8);
  const close = duration > 0 ? 1 - ramp(seconds, duration - 6, duration - 4) : 1;
  const wave =
    encoreAge >= 0 && encoreAge < 3.2 ? Math.sin((Math.PI * encoreAge) / 3.2) ** 2 : 0;
  return open * close * Math.min(1, (vocal ? 0.54 : 0) + wave);
}

function particles() {
  const xyz: number[] = [];
  let seed = 1249;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1450; i++)
    xyz.push(13 * rand() - 6.5, 0.4 + 4 * rand(), 17 * rand() - 11.4);
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  return geo;
}

export function createNight(
  room: Scene,
  actors: Scene,
  deck: readonly [number, number, number],
) {
  const originalFog = room.fog;
  const neutral = new Vector3(1, 1, 1);
  const fog = new FogExp2("#171439", 0.042);
  room.fog = actors.fog = fog;
  const group = new Group();
  actors.add(group);
  const time = { value: 0 },
    strength = { value: 0 },
    blackout = { value: 0 },
    rig = { value: 1 };
  const tint = { value: new Vector3(1, 0.5, 0.36) };
  const base = { value: new Color("#ff1511") },
    accent = { value: new Color("#ff7a22") };
  const glow = { transparent: true, depthWrite: false, blending: AdditiveBlending };
  // Grade only the 3D passes. Chat, nameplates and controls remain readable.
  const grade = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: { blackout, tint },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      premultipliedAlpha: true,
      blending: MultiplyBlending,
      vertexShader: `varying vec2 v;void main(){v=position.xy;gl_Position=vec4(v,0.,1.);}`,
      fragmentShader: `uniform float blackout; uniform vec3 tint; varying vec2 v;
    void main(){
      float edge=smoothstep(0.18,1.85,dot(v,v));
      vec3 filterColor=mix(tint,vec3(1.),0.32*(1.-smoothstep(0.02,0.48,dot(v,v))))*(1.-0.63*edge);
      gl_FragColor=vec4(filterColor*(1.-0.992*blackout),1.);
    }`,
    }),
  );
  grade.renderOrder = 10000;
  grade.frustumCulled = false;

  const white = new Color(0xffffff);
  const aim = new Vector3(...deck);
  const lamp = new SpotLight("#dccaff", 0, 7, 0.325, 0.76, 2);
  lamp.position.copy(aim).add(new Vector3(-0.78, 3.85, 3.35));
  lamp.target.position.copy(aim).y += 0.9;
  const axis = aim.clone().sub(lamp.position);
  const length = axis.length();
  const down = new Vector3(0, -1, 0);
  const beam = new Mesh(
    new CylinderGeometry(0.06, 1.46, axis.length(), 36, 1, true),
    new ShaderMaterial({
      ...glow,
      uniforms: { strength, accent, time },
      vertexShader: `varying float axial;varying float face;
    void main(){
      vec4 p=modelViewMatrix*vec4(position,1.);
      face=max(0.,dot(normalize(normalMatrix*normal),normalize(-p.xyz)));
      axial=uv.y;
      gl_Position=projectionMatrix*p;
    }`,
      fragmentShader: `varying float axial;varying float face;uniform float time;uniform float strength;uniform vec3 accent;
    void main(){
      float glow=smoothstep(0.,0.45,axial)*pow(face,2.6)*(0.09+0.46*axial);
      float strata=0.87+0.085*sin(axial*18.+time*0.62+face*3.)+0.055*sin(33.*axial-time);
      glow*=strata;
      gl_FragColor=vec4(mix(accent,vec3(1.),0.72),strength*glow*1.36);
    }`,
    }),
  );
  beam.position.copy(aim).lerp(lamp.position, 0.5);
  beam.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), axis.normalize());

  const dust = new Points(
    particles(),
    new ShaderMaterial({
      ...glow,
      uniforms: { time, strength },
      vertexShader: `uniform float time;uniform float strength;varying float light;
    void main(){
      vec3 p=position;
      float phase=position.x*39.+position.y*17.;
      p.x+=0.28*sin(time*0.26+phase);
      p.y+=0.20*cos(time*0.35+phase);
      vec4 eye=modelViewMatrix*vec4(p,1.);
      float d=-eye.z;
      float shaft=exp(-0.45*abs(p.x)-0.42*abs(p.z+9.));
      light=(0.13+shaft*strength*1.7)*(0.62+0.38*sin(phase+time*0.8))
        *smoothstep(0.55,2.,d)*(1.-smoothstep(9.,18.,d));
      gl_PointSize=clamp((18.+7.*sin(phase))/max(d,1.),1.5,5.);
      gl_Position=projectionMatrix*eye;
    }`,
      fragmentShader: `varying float light;
    void main(){
      float a=1.-smoothstep(0.,0.5,length(gl_PointCoord-0.5));
      gl_FragColor=vec4(0.78,0.8,1.,light*a);
    }`,
    }),
  );

  // Depth-tested mist along the lip of the deck fades as the viewer approaches.
  const mist = new Mesh(
    new PlaneGeometry(14, 2.7),
    new ShaderMaterial({
      ...glow,
      uniforms: { time, rig, base, accent },
      vertexShader: `varying vec2 v;void main(){
      v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
      fragmentShader: `uniform float time;uniform float rig;uniform vec3 base;uniform vec3 accent;varying vec2 v;
      float hash(vec2 p){vec3 q=fract(p.xyx*0.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=v*vec2(6.,3.)-vec2(time*0.09,0.);
        float n=noise(p)*0.65+noise(p*2.8+time*0.13)*0.35;
        float plume=exp(-pow(abs(v.y-0.39+(n-0.5)*0.32)*4.,2.));
        float edge=smoothstep(0.,0.21,min(v.x,1.-v.x))*smoothstep(0.,0.19,v.y);
        vec3 tint=mix(base,accent,v.x*0.56);
        float fade=smoothstep(0.25,1.75,abs(cameraPosition.z+7.64));
        gl_FragColor=vec4(tint,fade*edge*plume*n*n*(0.21+0.38*rig));
      }`,
    }),
  );
  mist.position.set(0, 1.38, -7.64);
  group.add(grade, lamp, lamp.target, beam, dust, mist);
  const layers = [grade, beam, dust, mist];
  return {
    update(
      cue: ReturnType<typeof houseCue>,
      dt: number,
      tier: StudioQuality,
      reduced: boolean,
      spot: boolean,
      look?: ClubLook,
      focus?: Vector3,
      hit = 0,
    ) {
      if (look) {
        base.value.copy(look.base);
        accent.value.copy(look.accent);
        tint.value.copy(look.tint).lerp(neutral, 0.43);
        fog.color.copy(look.base).multiplyScalar(0.047);
        lamp.color.copy(look.accent).lerp(white, 0.78);
      }
      if (focus) {
        aim.lerp(focus, reduced ? 1 : 1 - Math.exp(-dt * 9));
        lamp.target.position.copy(aim).y += 1.1;
        lamp.position.x = aim.x * 0.75 - 0.78;
        axis.subVectors(aim, lamp.position);
        beam.scale.y = axis.length() / length;
        beam.position.copy(aim).lerp(lamp.position, 0.5);
        beam.quaternion.setFromUnitVectors(down, axis.normalize());
      }
      blackout.value = cue.blackout;
      rig.value = cue.rig;
      strength.value = spot ? cue.key * (1 + hit * 0.19) : 0;
      lamp.intensity =
        strength.value *
        Math.min(270, 9.5 * lamp.position.distanceToSquared(lamp.target.position));
      beam.visible = spot && tier !== "low";
      dust.visible = !reduced && tier !== "low";
      dust.geometry.setDrawRange(0, tier === "high" ? 1450 : 620);
      mist.visible = tier !== "low";
      if (!reduced) time.value += dt;
    },
    dispose() {
      room.fog = actors.fog = originalFog;
      group.removeFromParent();
      for (const layer of layers) {
        layer.geometry.dispose();
        layer.material.dispose();
      }
      lamp.dispose();
    },
  };
}
