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
export function createCapture(canvas: HTMLCanvasElement) {
  let photo = false,
    closed = false,
    stop: (() => void) | undefined;
  return {
    request() {
      photo = true;
    },
    frame() {
      if (!photo) return;
      photo = false;
      canvas.toBlob((blob) => {
        if (blob && !closed) download(blob);
      }, "image/png");
    },
    clip() {
      if (
        stop ||
        closed ||
        typeof MediaRecorder === "undefined" ||
        !canvas.captureStream
      )
        return false;
      let stream: MediaStream | undefined;
      try {
        stream = canvas.captureStream(24);
        const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 3500000 });
        const parts: Blob[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size) parts.push(e.data);
        };
        stop = () => {
          if (recorder.state !== "inactive") recorder.stop();
        };
        const timer = setTimeout(stop, 12000);
        recorder.onstop = () => {
          clearTimeout(timer);
          stop = undefined;
          for (const t of recorder.stream.getTracks()) t.stop();
          if (parts.length && !closed)
            download(new Blob(parts, { type: recorder.mimeType || parts[0].type }));
        };
        recorder.start(1000);
        return true;
      } catch {
        for (const t of stream?.getTracks() ?? []) t.stop();
        stop = undefined;
        return false;
      }
    },
    dispose() {
      closed = true;
      stop?.();
    },
  };
}
