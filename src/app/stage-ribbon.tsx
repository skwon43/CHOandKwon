"use client";
import { useEffect, useRef } from "react";

function paintRibbon(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const density = Math.min(window.devicePixelRatio, 1.5);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  ctx.scale(density, density);
  const color = ctx.createLinearGradient(0, 0, width, 0);
  color.addColorStop(0, "#694cff");
  color.addColorStop(0.42, "#a560ff");
  color.addColorStop(0.7, "#ff418b");
  color.addColorStop(1, "#ffad64");
  ctx.strokeStyle = color;
  ctx.globalCompositeOperation = "lighter";
  ctx.lineWidth = 0.85;
  for (let line = 0; line < 64; line++) {
    const phase = line / 64;
    ctx.globalAlpha = 0.14 + 0.4 * Math.sin(phase * Math.PI);
    ctx.beginPath();
    for (let step = 0; step <= 300; step++) {
      const x = step / 300;
      const envelope = Math.sin(x * Math.PI);
      const y =
        0.46 +
        0.21 * Math.sin(7 * x + phase * 3) +
        0.12 * Math.sin(16 * x - phase * 3) * envelope +
        0.18 * (phase - 0.5);
      ctx.lineTo(width * x, height * y);
    }
    ctx.stroke();
  }
}

export default function StageRibbon() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => paintRibbon(canvas));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="stage-ribbon" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
