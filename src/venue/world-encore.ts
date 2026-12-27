import {
  AdditiveBlending,
  BufferGeometry,
  type Color,
  Float32BufferAttribute,
  Points,
  type Scene,
  ShaderMaterial,
  type Vector3,
} from "three";
import type { ShowDesk } from "./world-show";

export function createEncore(scene: Scene) {
  const geometry = new BufferGeometry();
  const seeds = new Float32Array(480 * 3);
  for (let i = 0; i < seeds.length; i++)
    seeds[i] = ((i + 1) * 0.618033989 + i * i * 0.01963) % 1;
  geometry.setAttribute("position", new Float32BufferAttribute(seeds, 3));
  const paper = new Points(
    geometry,
    new ShaderMaterial({
      uniforms: { age: { value: 0 }, tint: { value: null as Color | null } },
      transparent: true,
      depthWrite: false,
      vertexShader: `uniform float age;varying float roll,alpha,id;
   void main(){
    id=position.x;float s=position.y<.5?-1.:1.;
    float t=max(0.,age-position.z*.55);
    roll=t*(5.+id*7.)+position.z*10.;
    vec3 p=vec3(s*(4.2-(.6+position.z*5.)*(1.-exp(-t*1.2)))+.26*sin(roll*.42),.92+(2.1+id*1.45)*(1.-exp(-t*3.))-.58*t, -7.68+(2.+position.y*5.)*(1.-exp(-t*.46)));
    vec4 eye=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*eye;
    gl_PointSize=clamp(42./max(.5,-eye.z),1.,14.);
    alpha=smoothstep(.0,.12,t)*smoothstep(.15,.7,p.y)*(1.-smoothstep(4.,6.,t));
   }`,
      fragmentShader: `uniform vec3 tint; varying float roll,alpha,id;
  void main(){
   vec2 uv=gl_PointCoord-.5;
   float d=abs(dot(uv,vec2(sin(roll),cos(roll))));
   if(d>.045+.18*abs(sin(roll*.6))||length(uv)>.47)discard;
   gl_FragColor=vec4(mix(tint,vec3(1.,.95,.76),id),alpha);
  }`,
    }),
  );
  const locations = new Float32BufferAttribute(new Float32Array(3 * 128), 3);
  const lights = new Points(
    new BufferGeometry().setAttribute("position", locations),
    new ShaderMaterial({
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      vertexShader: `void main(){
    vec4 p=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*p;
    gl_PointSize=clamp(135./max(1.,-p.z),5.,30.);
  }`,
      fragmentShader: `void main(){
    float r=length(gl_PointCoord-.5);
    gl_FragColor=vec4(.85,.93,1.,.8*(1.-smoothstep(.04,.13,r))+.32*(1.-smoothstep(.0,.5,r)));
  }`,
    }),
  );
  for (const mesh of [paper, lights]) {
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  let n = 0,
    enabled = false;
  return {
    begin(
      desk: ShowDesk | undefined,
      ms: number,
      reduced: boolean,
      low: boolean,
      color: Color,
    ) {
      n = 0;
      enabled = !!desk?.phones && !reduced;
      const t = desk?.confettiAt ? (ms - desk.confettiAt) / 1000 : -1;
      paper.visible = !reduced && t >= 0 && t < 6.55;
      if (paper.visible) {
        paper.material.uniforms.age.value = t;
        paper.material.uniforms.tint.value = color;
        geometry.setDrawRange(0, low ? 96 : 480);
      }
    },
    get phones() {
      return enabled;
    },
    place(p: Vector3) {
      if (n < locations.count) locations.setXYZ(n++, p.x, p.y, p.z);
    },
    end() {
      lights.visible = n > 0;
      lights.geometry.setDrawRange(0, n);
      if (n) locations.needsUpdate = true;
    },
    read() {
      return { confetti: paper.visible, phones: n };
    },
    dispose() {
      for (const mesh of [paper, lights]) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
