import { type Camera, Color, Scene, WebGLRenderer } from "three";

export function createVenueRenderSurface(
  host: HTMLElement,
  background: string,
  onUnavailable: () => void,
  initialPixelRatio = Math.min(window.devicePixelRatio, 1.5),
) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas, context, antialias: true });
  const scene = new Scene();
  scene.background = new Color(background);
  canvas.addEventListener("webglcontextlost", onUnavailable);
  host.append(canvas);

  let observer: ResizeObserver | undefined;
  let width = 0;
  let height = 0;
  let pixelRatio = initialPixelRatio;

  function resizeDrawingBuffer() {
    if (width && height) renderer.setDrawingBufferSize(width, height, pixelRatio);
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
      canvas.removeEventListener("webglcontextlost", onUnavailable);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
