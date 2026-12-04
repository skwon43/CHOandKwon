import { type Camera, Color, Scene, WebGLRenderer } from "three";

export function createVenueRenderSurface(
  host: HTMLElement,
  background: string,
  onUnavailable: () => void,
) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas, context, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new Scene();
  scene.background = new Color(background);
  canvas.addEventListener("webglcontextlost", onUnavailable);
  host.append(canvas);

  let observer: ResizeObserver | undefined;

  return {
    canvas,
    renderer,
    scene,
    render(camera: Camera) {
      renderer.render(scene, camera);
    },
    observeSize(onResize: (width: number, height: number) => void) {
      const resize = () => {
        const { clientWidth: width, clientHeight: height } = host;
        if (!width || !height) return;
        renderer.setSize(width, height, false);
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
