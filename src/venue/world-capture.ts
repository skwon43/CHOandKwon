// Canvas only. Never capture DOM labels, microphone, chat, or the music stream.
function download(data: Blob) {
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.download =
    "SUBLEVEL-01-" +
    Date.now() +
    (data.type === "image/png" ? ".png" : data.type.includes("mp4") ? ".mp4" : ".webm");
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function centerCrop(width: number, height: number) {
  const w = Math.min(width, (height * 9) / 16),
    h = (w * 16) / 9;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}
export function createCapture(canvas: HTMLCanvasElement) {
  let onCancel: (() => void) | undefined;
  let verticalFrame: (() => void) | undefined;
  let photo = false,
    closed = false,
    stop: (() => void) | undefined;
  return {
    request() {
      photo = true;
    },
    frame() {
      verticalFrame?.();
      if (!photo) return;
      photo = false;
      canvas.toBlob((blob) => {
        if (blob && !closed) download(blob);
      }, "image/png");
    },
    clip(
      vertical = false,
      onError?: () => void,
      seconds: 12 | 15 | 30 = 12,
      onDone?: () => void,
      credit?: () => { artist: string; song: string },
    ) {
      if (
        stop ||
        closed ||
        typeof MediaRecorder === "undefined" ||
        !canvas.captureStream
      )
        return false;
      onCancel = onError;
      let source = canvas;
      let first = true;
      let stream: MediaStream | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const release = () => {
        clearTimeout(timer);
        verticalFrame = undefined;
        stop = undefined;
        onCancel = undefined;
        for (const track of stream?.getTracks() ?? []) track.stop();
      };
      function record() {
        try {
          stream = source.captureStream(24);
          const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 3500000 });
          const parts: Blob[] = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size) parts.push(e.data);
          };
          recorder.onstop = () => {
            release();
            if (closed) return;
            if (!parts.length) {
              onError?.();
              return;
            }
            download(new Blob(parts, { type: recorder.mimeType || parts[0].type }));
            onDone?.();
          };
          recorder.onerror = () => {
            recorder.onstop = null;
            release();
            if (!closed) onError?.();
          };
          recorder.start(1000);
          stop = () => {
            if (recorder.state !== "inactive") recorder.stop();
          };
          timer = setTimeout(stop, seconds * 1000);
          return true;
        } catch {
          release();
          return false;
        }
      }
      if (!vertical) return record();
      source = document.createElement("canvas");
      source.width = 540;
      source.height = 960;
      const ctx = source.getContext("2d", { alpha: false });
      if (!ctx) {
        release();
        return false;
      }
      let last = -Infinity;
      stop = release;
      timer = setTimeout(() => {
        release();
        if (!closed) onError?.();
      }, 3000);
      verticalFrame = () => {
        const now = performance.now();
        if (now - last < 1000 / 24 || !canvas.width || !canvas.height) return;
        last = Number.isFinite(last) ? now - ((now - last) % (1000 / 24)) : now;
        const { x, y, w, h } = centerCrop(canvas.width, canvas.height);
        ctx.drawImage(canvas, x, y, w, h, 0, 0, 540, 960);
        if (credit) {
          const { artist, song } = credit();
          ctx.fillStyle = "rgba(6,5,10,.72)";
          ctx.fillRect(20, 765, 500, 124);
          ctx.fillStyle = "#dcfb84";
          ctx.font = "bold 15px Arial";
          ctx.fillText("FIRST STAGE     /     SUBLEVEL 01", 40, 794);
          ctx.fillStyle = "white";
          ctx.font = "900 31px Arial";
          ctx.fillText(artist || "FIRST STAGE", 40, 835, 452);
          ctx.font = "20px Arial";
          ctx.fillText(song, 40, 868, 452);
        }
        // Chrome queues the initial canvas frame when captureStream is created.
        if (first) {
          first = false;
          clearTimeout(timer);
          if (!record()) onError?.();
        }
      };
      return true;
    },
    dispose() {
      verticalFrame = undefined;
      closed = true;
      const cancel = onCancel;
      onCancel = undefined;
      stop?.();
      cancel?.();
    },
  };
}
