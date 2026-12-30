import qr from "qrcode-generator";
import { saveFile } from "./export";
export type PrintInfo = {
  title: string;
  artistName: string;
  startsAt: string;
  coverUrl?: string;
  path: string;
  stats?: [string, string][];
  highlight?: { bins: number[]; peak: number; range: string };
};
export async function drawPoster(show: PrintInfo, tall: boolean) {
  const c = document.createElement("canvas");
  const w = 1080,
    h = tall ? 1920 : 1350;
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { alpha: false });
  if (!ctx) throw Error("Canvas unavailable");
  const g = ctx;
  const cover = new Image();
  const art = show.coverUrl && new URL(show.coverUrl, location.origin);
  cover.src =
    art && art.origin === location.origin ? art.href : "/sublevel-01-hero.webp";
  try {
    await cover.decode();
  } catch {
    cover.src = "/sublevel-01-hero.webp";
    await cover.decode();
  }
  const imageH = h - 412,
    k = Math.max(w / cover.width, imageH / cover.height);
  g.fillStyle = "#0b0a0e";
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.rect(0, 0, w, imageH);
  g.clip();
  g.drawImage(
    cover,
    (w - cover.width * k) / 2,
    (imageH - cover.height * k) / 2,
    cover.width * k,
    cover.height * k,
  );
  g.restore();
  const wash = g.createLinearGradient(0, 0, 0, imageH);
  wash.addColorStop(0, "#060508d9");
  wash.addColorStop(0.42, "#11061233");
  wash.addColorStop(1, "#0b0a0efc");
  g.fillStyle = wash;
  g.fillRect(0, 0, w, imageH);
  function type(
    s: string,
    x: number,
    y: number,
    px: number,
    color = "#fff",
    max = 944,
  ) {
    g.font = `900 ${px}px Arial, sans-serif`;
    g.fillStyle = color;
    g.fillText(s, x, y, max);
  }
  const lime = "#dcfb84";
  type("FIRST STAGE", 64, 105, 60);
  type("SUBLEVEL 01", 756, 100, 34, lime, 252);
  g.fillStyle = lime;
  g.fillRect(68, 150, 940, 4);
  if (show.highlight) {
    const { bins, peak, range } = show.highlight;
    const bottom = imageH - 415;
    g.fillStyle = "#09090ddd";
    g.fillRect(66, bottom - 114, 942, 140);
    type("CROWD PEAK", 87, bottom - 48, 27, lime, 345);
    type(range, 87, bottom + 1, 37, "white", 380);
    for (let i = 0; i < bins.length; i++) {
      g.fillStyle = bins[i] === peak ? lime : "#e7e4f7b8";
      const height = 5 + Math.round((84 * bins[i]) / peak);
      g.fillRect(498 + i * 62, bottom - height, 51, height);
    }
  }
  type(show.stats ? "AFTER THE SET" : "LIVE   /   ONLINE", 68, imageH - 300, 34, lime);
  type(show.artistName, 60, imageH - 146, 134);
  type(show.title, 65, imageH - 50, 64);
  g.fillStyle = lime;
  g.fillRect(68, h - 390, 940, 3);
  const when = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Seoul",
    hourCycle: "h23",
  }).format(new Date(show.startsAt));
  type(`${when.toUpperCase()} KST`, 68, h - 296, 37, lime, 625);
  if (show.stats) {
    show.stats.forEach(([key, val], i) => {
      type(`${key}   /   ${val}`, 68, h - 221 + 64 * i, 38, "white", 620);
    });
  } else {
    type("BEFORE THEY GO BIG.", 68, h - 186, 48, "white", 610);
    type("YOU WERE THERE.", 68, h - 118, 48, "white", 610);
    type("SCAN TO JOIN   ↗", 68, h - 55, 26, lime);
  }
  const code = qr(0, "M");
  code.addData(new URL(show.path, location.origin).href);
  code.make();
  const n = code.getModuleCount(),
    unit = Math.floor(314 / (n + 8)),
    box = (n + 8) * unit,
    x = w - box - 68,
    y = h - 52 - box;
  g.fillStyle = "#fff";
  g.fillRect(x, y, box, box);
  g.fillStyle = "#050506";
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (code.isDark(i, j))
        g.fillRect(x + (j + 4) * unit, y + (i + 4) * unit, unit, unit);
  return c;
}
export async function poster(show: PrintInfo, tall: boolean) {
  const c = await drawPoster(show, tall);
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, "image/png"));
  if (!blob) throw Error("PNG unavailable");
  saveFile(
    blob,
    show.stats
      ? `first-stage-set-${tall ? "9x16" : "4x5"}.png`
      : tall
        ? "first-stage-story.png"
        : "first-stage-feed.png",
  );
}
