import { CanvasTexture } from "three";

// The LED material reads alpha only. Reuse the texture across performances.
export function createStageBill() {
  let texture: CanvasTexture<HTMLCanvasElement> | undefined;
  let artist = "",
    title = "";
  return {
    write(name: string, song: string) {
      if (texture && name === artist && song === title) return texture;
      const canvas = texture?.image ?? document.createElement("canvas");
      if (!texture) {
        canvas.width = 1536;
        canvas.height = 512;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      artist = name;
      title = song;
      ctx.clearRect(0, 0, 1536, 512);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      // Use the measured ink box, including for mixed Latin and CJK names.
      function line(
        text: string,
        y: number,
        height: number,
        width: number,
        face: string,
      ) {
        if (!ctx) return;
        const chars = Array.from(text.replace(/\s+/g, " ").trim());
        const label =
          chars.length > 30 ? `${chars.slice(0, 29).join("")}…` : chars.join("");
        if (!label) return;
        ctx.save();
        ctx.font = face;
        const metrics = ctx.measureText(label);
        const above = metrics.actualBoundingBoxAscent;
        const below = metrics.actualBoundingBoxDescent;
        const natural = height / Math.max(1, above + below);
        const scale = Math.min(natural, width / Math.max(1, metrics.width));
        ctx.translate(768, y);
        ctx.scale(scale, Math.min(natural, scale * 1.8));
        ctx.fillText(label, 0, (above - below) * 0.5);
        ctx.restore();
      }
      line(
        artist,
        178,
        144,
        1160,
        '900 180px Impact, "Arial Black", "Malgun Gothic", sans-serif',
      );
      line(title, 289, 32, 960, 'bold 52px "Courier New", "Malgun Gothic", monospace');
      // Registration marks and a narrow equalizer on either side frame the bill.
      for (const edge of [-1, 1]) {
        for (let row = 0; row < 10; row++) {
          const length = 12 + 33 * Math.sin(((row + 0.5) * Math.PI) / 10);
          ctx.fillRect(768 + edge * 638, 132 + row * 15, edge * length, 6);
        }
        ctx.fillRect(768 + edge * 530, 287, edge * 104, 3);
      }
      texture ??= new CanvasTexture(canvas);
      // The GLB screen uses a top-left UV origin.
      texture.flipY = false;
      texture.needsUpdate = true;
      return texture;
    },
    dispose() {
      texture?.dispose();
      texture = undefined;
    },
  };
}

function smooth(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

// The shared clock also controls late joins, seeks, and the final artist credit.
export function stageCredit(
  seconds: number,
  duration: number,
  live: boolean,
  reduced: boolean,
) {
  const close =
    live && duration > 14 && !reduced ? smooth((seconds - duration + 5) / 3.5) : 0;
  if (!live || reduced) return { amount: 1, close };
  const phase = seconds % 32;
  const intro =
    smooth((phase - (seconds < 32 ? 1.4 : 0)) / 1.5) * (1 - smooth((phase - 8) / 2));
  return { amount: Math.max(intro, close), close };
}
