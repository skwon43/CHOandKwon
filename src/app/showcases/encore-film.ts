import { drawPoster, type PrintInfo } from "./poster";
import { saveFile } from "./export";

// Local animation of an artist's result card. No source video, microphone or room capture.
export async function exportReel(info: PrintInfo, signal: AbortSignal) {
  const mimeType = ["video/webm;codecs=vp8", "video/webm", "video/mp4"].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
  if (!mimeType || !info.stats) throw Error("Unsupported encoder");
  const poster = await drawPoster(info, true);
  signal.throwIfAborted();
  if (document.hidden) throw Error("Hidden");
  const stage = document.createElement("canvas");
  stage.width = 720;
  stage.height = 1280;
  const context = stage.getContext("2d", { alpha: false });
  if (!context) throw Error("No canvas");
  const g = context;
  g.scale(2 / 3, 2 / 3);
  function frame(t: number) {
    g.drawImage(poster, 0, 0);
    g.save();
    g.beginPath();
    g.rect(0, 158, 1080, 795);
    g.clip();
    const cx = 540 + Math.sin(t * 0.87) * 280;
    const halo = g.createRadialGradient(cx, 644, 10, cx, 644, 540);
    halo.addColorStop(0, "#ff60444a");
    halo.addColorStop(1, "#ff2c2300");
    g.fillStyle = halo;
    g.fillRect(0, 150, 1080, 840);
    g.globalCompositeOperation = "screen";
    for (let i = 0; i < 7; i++) {
      const x = 78 + 154 * i,
        aim = x + Math.sin(t * 1.25 + i * 0.58) * 440;
      const beam = g.createLinearGradient(x, 158, aim, 925);
      beam.addColorStop(0, i % 2 ? "#dfff8475" : "#ff744577");
      beam.addColorStop(1, "#ff773300");
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(x - 4, 158);
      g.lineTo(x + 4, 158);
      g.lineTo(aim + 112, 940);
      g.lineTo(aim - 112, 940);
      g.fill();
    }
    g.restore();
    const x = 68 + 944 * Math.min(1, t / 10);
    g.fillStyle = "#dcfb84";
    g.fillRect(68, 917, x - 68, 5);
    g.fillStyle = "white";
    g.fillRect(x - 4, 907, 8, 25);
    if (info.highlight) {
      const i = Math.min(7, Math.floor(t * 0.8));
      g.fillStyle = "#ff9567";
      g.fillRect(498 + 62 * i, 1104, 51, 7);
    }
    if (t < 0.65) {
      g.fillStyle = `rgba(8,6,10,${0.96 * (1 - t / 0.65)})`;
      g.fillRect(0, 0, 1080, 1920);
    }
  }
  frame(0);
  const stream = stage.captureStream(24);
  let timer = 0,
    deadline = 0;
  const chunks: Blob[] = [];
  try {
    const writer = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3600000 });
    await new Promise<void>((resolve, reject) => {
      let complete = false;
      const abort = () => {
        if (writer.state !== "inactive") writer.stop();
        reject(new Error("Export interrupted"));
      };
      function visibility() {
        if (document.hidden) abort();
      }
      const detach = () => {
        window.clearInterval(timer);
        window.clearTimeout(deadline);
        document.removeEventListener("visibilitychange", visibility);
        signal.removeEventListener("abort", abort);
      };
      writer.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      writer.onerror = () => {
        detach();
        reject(new Error("Encoder failed"));
      };
      writer.onstop = () => {
        detach();
        if (complete && chunks.length) resolve();
        else reject(new Error("Incomplete"));
      };
      writer.start();
      const start = performance.now();
      document.addEventListener("visibilitychange", visibility);
      signal.addEventListener("abort", abort, { once: true });
      timer = window.setInterval(() => {
        const t = (performance.now() - start) / 1000;
        frame(t);
        if (t >= 10 && writer.state === "recording") {
          complete = true;
          window.clearInterval(timer);
          writer.stop();
        }
      }, 1000 / 24);
      deadline = window.setTimeout(() => {
        detach();
        abort();
      }, 16000);
    });
    signal.throwIfAborted();
    saveFile(
      new Blob(chunks, { type: mimeType }),
      mimeType.startsWith("video/mp4")
        ? "first-stage-after-set.mp4"
        : "first-stage-after-set.webm",
    );
  } finally {
    window.clearInterval(timer);
    window.clearTimeout(deadline);
    for (const track of stream.getTracks()) track.stop();
  }
}
