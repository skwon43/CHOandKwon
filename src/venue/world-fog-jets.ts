import { Color, DoubleSide, InstancedMesh, PlaneGeometry, ShaderMaterial } from "three";

const lifetime = 10;

export function jetAge(elapsed: number, live: boolean) {
  if (!live || elapsed < 3.4) return -1;
  const age = (elapsed - 3.4) % 16;
  return age < lifetime ? age : -1;
}

// One draw. Thin sheets slide along the floor under slower banks of curled mist.
// Derive every position from track time so seeking and late entry work.
export function createFogJets() {
  const age = { value: -1 },
    lightBudget = { value: false },
    light = { value: new Color() };
  const material = new ShaderMaterial({
    uniforms: { age, light, lightBudget, illumination: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: `
   uniform float age;
   varying vec2 v;
   varying float alpha;
   varying float seed;
   varying float sheet;
   varying float floorHeight;
   varying float drift;
   varying vec2 driftSeed;
   void main(){
     v=uv*2.-1.;
     float i=float(gl_InstanceID);
     float bank=mod(i,2.)*2.-1.;
     float k=floor(i/2.);
     // Interleave all layers so reducing the instance count keeps the deck,
     // floor and moving banks represented equally in both halves of the room.
     sheet=step(4.0,mod(k,6.0));
     bool deck=mod(k,6.0)==0.0;
     float front=mod(k,4.);
     seed=bank*2.89+k*17.23;
     drift=age*(0.33+0.085*cos(seed));
     driftSeed=vec2(mod(seed,49.),seed*.46-age*.72);
     float t=max(0.,age-0.11-front*0.39-0.11*sin(seed));
     // Reject a whole inactive wisp before it produces any fragments.
     if(t<=0. || t>=8.1) {
       alpha=0.; floorHeight=0.; gl_Position=vec4(2.,2.,2.,1.); return;
     }
     float angle=k*2.39996+bank*0.6+0.13*sin(seed+t*0.68);
     if(front==2.) angle=-bank*0.39+0.47*sin(seed*7.9+t*0.27);
     float surge=1.-exp(-t*(0.47+sheet*0.28));
     float spread=surge*(0.66+0.24*cos(seed*3.2)+0.045*front);
     float travel=spread*(5.7+2.5*cos(angle))+t*0.16;
     vec3 origin=vec3(bank*2.38,0.12,-7.05);
     origin.x+=sin(angle)*travel+surge*0.36*sin(seed+t*0.83);
     origin.z+=travel*(0.60+0.83*cos(angle));
     float eddy=sin(seed*1.9+t*1.2);
     origin.y+=surge*(0.095+0.068*eddy);
     // Low clouds spill over the front lip of the 0.75 m platform.
     if(deck){
       float roll = 1.0-exp(-t*0.67);
       origin.x=bank*(2.78+roll*2.32*sin(seed*3.2)+t*0.075*cos(seed));
       origin.z=-8.56+roll*(0.63+0.74*cos(seed*1.7))+0.16*t;
       origin.y=0.87-0.71*smoothstep(-7.52,-6.87,origin.z)+0.046*eddy;
     }
     float width=0.32+surge*(1.25+0.43*sin(seed))+t*0.11;
     vec4 pos;
     if(sheet>0.){
       // Stretched wisps lie in world space, down to shoe level.
       origin.y=0.028+0.019*cos(seed);
       origin.xz+=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*
         (v*vec2(0.87,1.48)*width);
       floorHeight=origin.y;
       pos=viewMatrix*vec4(origin,1.);
     } else {
       pos=viewMatrix*vec4(origin,1.);
       float tilt=abs(viewMatrix[1].z);
       float h=deck ? 0.11+surge*(0.18+0.07*eddy) : 0.13+surge*(0.28+0.095*eddy);
       vec2 offset=v*vec2(width,mix(h,width,tilt*tilt));
       pos.xy+=offset;
       floorHeight=origin.y+dot(viewMatrix[1].xy,offset);
       if(deck) floorHeight-=max(0.0,origin.y-0.13);
     }
     alpha=smoothstep(0.,0.36,t)*(1.-smoothstep(3.15,8.1,t))*
       mix(0.72-0.17*surge,0.44,sheet)*smoothstep(0.48,2.0,-pos.z);
     gl_Position=projectionMatrix*pos;
   }`,
    fragmentShader: `
   uniform float illumination;
   uniform vec3 light;
   uniform bool lightBudget;
   uniform float age;
   varying vec2 v;
   varying float alpha;
   varying float seed;
   varying float sheet;
   varying float floorHeight;
   varying float drift;
   varying vec2 driftSeed;
   float hash(vec2 p){vec3 q=fract(p.xyx*0.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
   float noise(vec2 p){
     vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
     return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
   }
   void main(){
     float radius=length(v);
     if(radius>1. || alpha<=0. || floorHeight<=0.)discard;
     // Curl and stretch the wisps with a slowly advecting noise field.
     vec2 p=v*mix(vec2(3.65,2.1),vec2(3.9,3.5),sheet)+driftSeed.x;
     if(lightBudget){
       float n=noise(p+vec2(drift,0.))*0.71+noise(p*2.32-age*0.19)*0.29;
       float edge=(1.-smoothstep(0.,1.,radius))*smoothstep(0.2,0.76,n);
       float fade=mix(smoothstep(0.,0.105,floorHeight),1.,sheet);
       gl_FragColor=vec4(mix(vec3(0.54),light,0.32)*illumination,min(0.74,alpha*edge*fade*1.95));
       return;
     }
     vec2 flow=vec2(noise(p*0.89-vec2(drift,0.)),noise(p*0.74+vec2(0.,drift)));
     p+=1.52*(flow-0.5)+vec2(drift,0.);
     float n=noise(p)*0.51+noise(p*2.32-age*0.19)*0.29+noise(p*5.22)*0.15
             +noise(p*11.2+drift)*0.05;
     float w=(1.-smoothstep(0.05,1.,radius))*smoothstep(0.22,0.78,n);
     float fade=smoothstep(0.,0.115,floorHeight)*(1.-smoothstep(0.35,0.72,floorHeight));
     float rim=0.22*smoothstep(0.1,0.42,floorHeight)+0.16*flow.y;
     float grazing=pow(max(0.,cos(4.5*v.x+driftSeed.y)),6.);
     vec3 mist=mix(vec3(0.76),light,0.41)*(0.48+rim+0.25*n-0.14*sheet);
     mist+=light*grazing*(0.17*n+0.035);
     gl_FragColor=vec4(mist*illumination,alpha*w*mix(fade,1.,sheet));
   }`,
  });
  material.forceSinglePass = true;
  const mesh = new InstancedMesh(new PlaneGeometry(), material, 192);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;
  let manual = -1;
  let wasLive = false;
  return {
    mesh,
    get age() {
      return age.value;
    },
    fire() {
      manual = 0;
    },
    update(
      seconds: number,
      live: boolean,
      enabled: boolean,
      dt: number,
      color: Color,
      directedAge = -1,
      low = false,
      hit = 0,
      rig = 1,
      automaticAge = -1,
      constrained = false,
    ) {
      material.uniforms.illumination.value = 0.32 + rig * (0.6 + hit * 0.51);
      lightBudget.value = low;
      mesh.count = constrained ? 32 : low ? 48 : 192;
      if (!enabled || live !== wasLive || manual >= lifetime) manual = -1;
      wasLive = live;
      age.value =
        directedAge >= 0 && directedAge < lifetime
          ? directedAge
          : manual < 0
            ? automaticAge >= 0 && automaticAge < lifetime
              ? automaticAge
              : jetAge(seconds, live)
            : manual;
      if (manual >= 0) manual += dt;
      light.value.copy(color);
      mesh.visible =
        enabled &&
        age.value >= 0 &&
        (!low ||
          manual >= 0 ||
          (automaticAge >= 0 && automaticAge < lifetime) ||
          (directedAge >= 0 && directedAge < lifetime));
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
