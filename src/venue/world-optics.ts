import {
  AdditiveBlending,
  Color,
  InstancedMesh,
  type Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  type Vector3,
} from "three";
// Depth-tested lens halation on fixtures only. No full-resolution blur targets.
export function createOptics(count: number) {
  const glow = new InstancedMesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `
 varying vec2 point;varying vec3 tint;
 void main(){
  vec4 p=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
  p.z+=0.085;
  point=uv*2.-1.; tint=instanceColor;
  p.xy+=point*vec2(0.96,0.65);
  gl_Position=projectionMatrix*p;
 }`,
      fragmentShader: `
 varying vec2 point; varying vec3 tint;
 void main(){
  float r=length(point);
  float halo=0.21*exp(-r*5.4)+0.54*exp(-r*19.);
  float blade=0.08*exp(-abs(point.y)*78.-abs(point.x)*2.);
  gl_FragColor=vec4(tint,(halo+blade)*(1.-smoothstep(0.63,1.,r)));
 }`,
    }),
    count,
  );
  if (count > 0) glow.setColorAt(0, new Color());
  glow.frustumCulled = false;
  glow.visible = false;
  glow.renderOrder = 4;
  glow.count = 0;
  let used = 0;
  return {
    glow,
    begin() {
      used = 0;
    },
    place(matrix: Matrix4, origin: Vector3, tint: Color) {
      const i = used++;
      glow.setMatrixAt(i, matrix.identity().setPosition(origin));
      glow.setColorAt(i, tint);
    },
    finish() {
      glow.count = used;
      glow.visible = glow.count > 0;
      if (!glow.visible) return;
      glow.instanceMatrix.needsUpdate = true;
      if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
    },
    dispose() {
      glow.geometry.dispose();
      glow.material.dispose();
      glow.dispose();
    },
  };
}
