"use client";

import { useEffect, useRef } from "react";
import styles from "./home.module.css";

function drawPortal(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const density = Math.min(window.devicePixelRatio, 1.5);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const radius = Math.min(width * 0.342, height * 0.295);
  ctx.setTransform(
    density,
    0,
    0,
    density,
    (width * density) / 2,
    (height * density) / 2,
  );
  // Keep the aperture wide on desktop even during the entrance animation.
  ctx.scale(Math.min(1.36, Math.max(1, width / height)), 1);
  ctx.globalCompositeOperation = "lighter";
  const spectrum = ctx.createLinearGradient(-radius, -radius, radius, radius);
  spectrum.addColorStop(0, "#3d60ff");
  spectrum.addColorStop(0.3, "#b063ff");
  spectrum.addColorStop(0.58, "#ff397b");
  spectrum.addColorStop(0.82, "#ff672c");
  spectrum.addColorStop(1, "#ffbd64");
  ctx.strokeStyle = spectrum;
  // Phase-shifted contours fan out like the grooves of a record.
  for (let band = 0; band < 132; band++) {
    const t = band / 132;
    ctx.lineWidth = band % 9 === 0 ? 1.25 : 0.65;
    ctx.globalAlpha = (1 - t) ** 1.55 * (band % 9 === 0 ? 0.9 : 0.62);
    ctx.beginPath();
    for (let step = 0; step <= 480; step++) {
      const a = (step * Math.PI) / 240;
      const wave =
        0.17 * Math.sin(3 * a + t * 10) +
        0.1 * Math.cos(5 * a - t * 6) +
        0.035 * Math.sin(13 * a + t * 15);
      const r = radius * (1 + t * 0.94 + t * wave * 2.5);
      const x = r * Math.cos(a) * (1 + t * t * 1.75);
      const y = r * Math.sin(a);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 360; i++) {
    const a = (i * Math.PI) / 180;
    const outer = radius * (i % 15 === 0 ? 1.13 : 1.045);
    ctx.moveTo(radius * Math.cos(a), radius * Math.sin(a));
    ctx.lineTo(outer * Math.cos(a), outer * Math.sin(a));
  }
  ctx.stroke();
}

export default function Portal() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const stage = canvas?.parentElement;
    if (!canvas || !stage) return;
    const resize = new ResizeObserver(() => drawPortal(canvas));
    resize.observe(canvas);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function light(x: number, y: number) {
      stage?.style.setProperty("--beam-x", `${x}%`);
      stage?.style.setProperty("--beam-y", `${y}%`);
    }
    function move(event: PointerEvent) {
      if (motion.matches || event.pointerType === "touch") return;
      const box = stage?.getBoundingClientRect();
      if (box)
        light(
          (100 * (event.clientX - box.left)) / box.width,
          (100 * (event.clientY - box.top)) / box.height,
        );
    }
    function reset() {
      light(50, 50);
    }
    function focus() {
      light(50, 65);
    }
    stage.addEventListener("pointermove", move);
    stage.addEventListener("pointerleave", reset);
    stage.addEventListener("focusin", focus);
    stage.addEventListener("focusout", reset);
    return () => {
      resize.disconnect();
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", reset);
      stage.removeEventListener("focusin", focus);
      stage.removeEventListener("focusout", reset);
    };
  }, []);
  return <canvas ref={ref} className={styles.portal} />;
}
