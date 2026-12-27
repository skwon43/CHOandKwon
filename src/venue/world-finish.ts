import {
  FramebufferTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { createStageFrame } from "./world-stage-frame";

// Operate on the displayed image before HTML labels and controls. Only the bright pass is blurred.
export function createFinish() {
  const canvasSize = new Vector2();
  const size = new Vector2(),
    pixel = { value: new Vector2() };
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1),
    scene = new Scene();
  let blurred: WebGLRenderTarget | undefined;
  let frame: FramebufferTexture | undefined, reduced: WebGLRenderTarget | undefined;
  let direct: ReturnType<typeof createStageFrame> = null;
  let width = 0,
    height = 0,
    inputScale = 1;
  let unsupported = false;
  const outputViewport = new Vector4();
  const sceneViewport = new Vector4();
  const vertexShader =
    "varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}";
  const bright = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { screenMap: { value: null }, pixel },
    vertexShader,
    fragmentShader: `varying vec2 v;uniform sampler2D screenMap;uniform vec2 pixel;
 vec3 highlight(vec2 uv){vec3 c=texture2D(screenMap,uv).rgb;return c*smoothstep(.46,.92,max(max(c.r,c.g),c.b));}
 void main(){vec2 d=pixel*1.05;gl_FragColor=vec4((highlight(v+d)+highlight(v-d)+highlight(v+vec2(d.x,-d.y))+highlight(v+vec2(-d.x,d.y)))*.25,1.);}`,
  });
  // Sample the halo at 1/16 the pixel count, then upsample with bilinear filtering.
  const blur = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { glow: { value: null }, pixel },
    vertexShader,
    fragmentShader: `varying vec2 v;uniform sampler2D glow;uniform vec2 pixel;
    void main(){
    vec3 haze=vec3(0.);
    for(int i=0;i<12;i++){
      float t=float(i)*2.399963;
      haze+=texture2D(glow,v+pixel*vec2(cos(t),sin(t))*(3.+float(i)*1.62)).rgb;
    }
    gl_FragColor=vec4(haze/12.,1.);
    }`,
  });
  const grade = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      screenMap: { value: null },
      glow: { value: null },
      pixel,
      halo: { value: 0.34 },
      softenEdges: { value: false },
      sharpen: { value: 0 },
    },
    vertexShader,
    fragmentShader: `varying vec2 v;uniform sampler2D screenMap,glow;uniform vec2 pixel;
 uniform float halo; uniform bool softenEdges; uniform float sharpen;
 float edgeLuma(vec3 c) {return dot(c,vec3(.299,.587,.114));}
 // Detect edges in display space. Leave flat areas and thin light cores sharp.
 vec3 smoothEdge(vec2 uv,vec3 c) {
   float m=edgeLuma(c);
   vec2 d=pixel*.5;
   float a=edgeLuma(texture2D(screenMap,uv-d).rgb);
   float b=edgeLuma(texture2D(screenMap,uv+vec2(d.x,-d.y)).rgb);
   float e=edgeLuma(texture2D(screenMap,uv+vec2(-d.x,d.y)).rgb);
   float f=edgeLuma(texture2D(screenMap,uv+d).rgb);
   float hi=max(m,max(max(a,b),max(e,f)));
   float lo=min(m,min(min(a,b),min(e,f)));
   // Compensate for bilinear reconstruction without another texture pass.
   c=clamp(c+vec3(sharpen*clamp(m-.25*(a+b+e+f),-.045,.045)),0.,1.);
   if (hi-lo<max(0.026,hi*.12)) return c;
   vec2 tangent=vec2(e+f-a-b,a+e-b-f);
   vec2 along=clamp(tangent/(min(abs(tangent.x),abs(tangent.y))+max(.008,(a+b+e+f)*.03)),vec2(-5.),vec2(5.))*pixel;
   vec3 inner=(texture2D(screenMap,uv-along/6.).rgb+texture2D(screenMap,uv+along/6.).rgb)*.5;
   vec3 outer=inner*.5+(texture2D(screenMap,uv-along*.5).rgb+texture2D(screenMap,uv+along*.5).rgb)*.25;
   float l=edgeLuma(outer);
   return mix(c,l<lo||l>hi?inner:outer,.78);
 }
 void main(){
 vec3 c=texture2D(screenMap,v).rgb;
 if(softenEdges)c=smoothEdge(v,c);
 vec3 haze=texture2D(glow,v).rgb;
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(c,c*c*(3.-2.*c),.12);
 c+=vec3(.006,.008,.014)*(1.-smoothstep(.04,.36,l));
 c+=(1.-c)*haze*halo*(1.-0.36*smoothstep(.65,1.,l));
 gl_FragColor=vec4(c,1.);
 }`,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), bright);
  quad.frustumCulled = false;
  scene.add(quad);
  function clear() {
    direct?.dispose();
    direct = null;
    frame?.dispose();
    reduced?.dispose();
    blurred?.dispose();
    blurred = undefined;
    blur.uniforms.glow.value = null;
    frame = undefined;
    reduced = undefined;
    bright.uniforms.screenMap.value =
      grade.uniforms.screenMap.value =
      grade.uniforms.glow.value =
        null;
  }
  return {
    glow(hit: number, rig: number) {
      grade.uniforms.halo.value = 0.23 + rig * (0.1 + hit * 0.2);
    },
    get inputScale() {
      return direct ? inputScale : 1;
    },
    begin(renderer: WebGLRenderer, enabled: boolean, scale: number) {
      renderer.getDrawingBufferSize(canvasSize);
      if (
        !enabled ||
        Math.min(canvasSize.x, canvasSize.y) < 8 ||
        (unsupported && canvasSize.x * canvasSize.y > 2073600)
      ) {
        if (reduced) clear();
        return;
      }
      const budget = unsupported
        ? 1
        : Math.min(scale, Math.sqrt(2073600 / (canvasSize.x * canvasSize.y)));
      if (
        !reduced ||
        width !== canvasSize.x ||
        height !== canvasSize.y ||
        inputScale !== budget
      ) {
        clear();
        width = canvasSize.x;
        height = canvasSize.y;
        inputScale = budget;
        size.copy(canvasSize).multiplyScalar(budget).floor();
        outputViewport.set(0, 0, width, height);
        sceneViewport.set(0, 0, size.x, size.y);
        direct = unsupported ? null : createStageFrame(renderer, size.x, size.y);
        if (!direct) {
          unsupported = true;
          inputScale = 1;
          // Retain the original canvas-copy fallback for incomplete targets.
          if (width * height > 2073600) return;
          size.copy(canvasSize);
          frame = new FramebufferTexture(width, height);
          frame.minFilter = frame.magFilter = LinearFilter;
        }
        grade.uniforms.softenEdges.value = !!direct;
        grade.uniforms.sharpen.value = direct ? (1 - budget) * 1.6 : 0;
        reduced = new WebGLRenderTarget(Math.ceil(size.x / 4), Math.ceil(size.y / 4), {
          depthBuffer: false,
        });
        bright.uniforms.screenMap.value = grade.uniforms.screenMap.value =
          direct?.texture ?? frame;
        blurred = reduced.clone();
        blur.uniforms.glow.value = reduced.texture;
        grade.uniforms.glow.value = blurred.texture;
        pixel.value.set(1 / size.x, 1 / size.y);
      }
      if (direct) {
        direct.bind();
        renderer.state.viewport(sceneViewport);
      }
    },
    end(renderer: WebGLRenderer) {
      if (direct) {
        direct.unbind();
        renderer.state.viewport(outputViewport);
      }
    },
    render(renderer: WebGLRenderer) {
      if (!reduced || !blurred) return;
      if (frame) renderer.copyFramebufferToTexture(frame);
      quad.material = bright;
      renderer.setRenderTarget(reduced);
      try {
        renderer.render(scene, camera);
        renderer.setRenderTarget(blurred);
        quad.material = blur;
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(null);
      }
      quad.material = grade;
      renderer.render(scene, camera);
    },
    get enabled() {
      return Boolean(reduced);
    },
    dispose() {
      clear();
      quad.geometry.dispose();
      bright.dispose();
      blur.dispose();
      grade.dispose();
    },
  };
}
