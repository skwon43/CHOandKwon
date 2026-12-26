import { type Camera, Color, Scene, WebGLRenderer } from "three";

import { safeRatio } from "./world-gpu";
export function createVenueRenderSurface(
  host: HTMLElement,
  background: string,
  onUnavailable: () => void,
  initialPixelRatio = Math.min(window.devicePixelRatio, 1.5),
) {
  const canvas = document.createElement("canvas");
  // Match the RGBA8 framebuffer texture used by the high-quality bright pass.
  // The venue still paints an opaque scene background.
  const context = canvas.getContext("webgl2", {
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas, context, antialias: true });
  const scene = new Scene();
  scene.background = new Color(background);
  const maxSide = Math.min(
    4096,
    renderer.capabilities.maxTextureSize,
    context.getParameter(context.MAX_RENDERBUFFER_SIZE),
  );
  function lost(e: Event) {
    e.preventDefault();
    onUnavailable();
  }
  canvas.addEventListener("webglcontextlost", lost);
  host.append(canvas);

  let observer: ResizeObserver | undefined;
  let width = 0;
  let height = 0;
  let pixelRatio = initialPixelRatio;

  function resizeDrawingBuffer() {
    if (width && height)
      renderer.setDrawingBufferSize(
        width,
        height,
        safeRatio(width, height, pixelRatio, maxSide),
      );
  }

  return {
    canvas,
    renderer,
    scene,
    render(camera: Camera) {
      renderer.render(scene, camera);
    },
    setBufferPixelRatio(next: number) {
      if (next === pixelRatio) return;
      pixelRatio = next;
      resizeDrawingBuffer();
    },
    observeSize(onResize: (width: number, height: number) => void) {
      const resize = () => {
        const { clientWidth, clientHeight } = host;
        if (
          !clientWidth ||
          !clientHeight ||
          (width === clientWidth && height === clientHeight)
        )
          return;
        width = clientWidth;
        height = clientHeight;
        resizeDrawingBuffer();
        onResize(width, height);
      };
      observer?.disconnect();
      observer = new ResizeObserver(resize);
      observer.observe(host);
      resize();
    },
    dispose() {
      observer?.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      renderer.dispose();
      if (!context.isContextLost()) renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
