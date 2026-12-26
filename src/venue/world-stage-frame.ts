import { ExternalTexture, type WebGLRenderer } from "three";

// Draw the scene straight into the colour input of the finishing pass. Keep
// Three's screen colour conversion and the shared room/avatar depth buffer.
// Balanced/Low and diagnostic views still use the original MSAA canvas.
export function createStageFrame(
  renderer: WebGLRenderer,
  width: number,
  height: number,
) {
  const gl = renderer.getContext();
  if (!(gl instanceof WebGL2RenderingContext)) return null;
  const target = gl.createFramebuffer();
  const depth = gl.createRenderbuffer();
  const color = gl.createTexture();
  function release() {
    gl.deleteFramebuffer(target);
    gl.deleteRenderbuffer(depth);
    gl.deleteTexture(color);
  }
  if (!target || !depth || !color) {
    release();
    return null;
  }
  const state = renderer.state;
  let ready = false;
  try {
    state.bindFramebuffer(gl.FRAMEBUFFER, target);
    state.bindTexture(gl.TEXTURE_2D, color);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      color,
      0,
    );
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      depth,
    );
    ready = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } finally {
    state.unbindTexture();
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    state.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ready) release();
  }
  if (!ready) return null;
  const texture = new ExternalTexture(color);
  return {
    texture,
    bind() {
      state.bindFramebuffer(gl.FRAMEBUFFER, target);
    },
    unbind() {
      state.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    dispose() {
      texture.dispose();
      release();
    },
  };
}
