import {
  FramebufferTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
// Operate on the displayed image before HTML labels and controls. Only the bright pass is blurred.
export function createFinish() {
  const size = new Vector2(),
    pixel = { value: new Vector2() };
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1),
    scene = new Scene();
  let blurred: WebGLRenderTarget | undefined;
  let frame: FramebufferTexture | undefined, reduced: WebGLRenderTarget | undefined;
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
    uniforms: { screenMap: { value: null }, glow: { value: null }, pixel },
    vertexShader,
    fragmentShader: `varying vec2 v;uniform sampler2D screenMap,glow;uniform vec2 pixel;
 void main(){
 vec3 c=texture2D(screenMap,v).rgb;
 vec3 haze=texture2D(glow,v).rgb;
 float l=dot(c,vec3(.2126,.7152,.0722));
 c=mix(c,c*c*(3.-2.*c),.12);
 c+=vec3(.006,.008,.014)*(1.-smoothstep(.04,.36,l));
 c+=(1.-c)*haze*.34;
 gl_FragColor=vec4(c,1.);
 }`,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), bright);
  quad.frustumCulled = false;
  scene.add(quad);
  function clear() {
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
    render(renderer: WebGLRenderer, enabled: boolean) {
      renderer.getDrawingBufferSize(size);
      if (!enabled || size.x * size.y > 2073600 || Math.min(size.x, size.y) < 8) {
        if (frame) clear();
        return;
      }
      if (
        !frame ||
        !reduced ||
        !blurred ||
        frame.image.width !== size.x ||
        frame.image.height !== size.y
      ) {
        clear();
        frame = new FramebufferTexture(size.x, size.y);
        frame.minFilter = frame.magFilter = LinearFilter;
        reduced = new WebGLRenderTarget(Math.ceil(size.x / 4), Math.ceil(size.y / 4), {
          depthBuffer: false,
        });
        bright.uniforms.screenMap.value = grade.uniforms.screenMap.value = frame;
        blurred = reduced.clone();
        blur.uniforms.glow.value = reduced.texture;
        grade.uniforms.glow.value = blurred.texture;
        pixel.value.set(1 / size.x, 1 / size.y);
      }
      renderer.copyFramebufferToTexture(frame);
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
      return Boolean(frame);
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
