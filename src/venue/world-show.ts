export const scenes = ["Auto", "Redline", "Halogen", "Acid"] as const;
export const commands = [
  ...scenes,
  "Fog",
  "Blackout",
  "Spotlight",
  "Laser",
  "Cover",
  "Confetti",
  "Phones",
  "Glitch",
] as const;
export const artistGestures = ["Hype", "Wave", "PassMic"] as const;
export type ArtistGesture = (typeof artistGestures)[number];
export const liveCommands = [...commands, ...artistGestures, "Unison"] as const;
export type LiveCommand = (typeof liveCommands)[number];
export type Command = (typeof commands)[number];
export type Program = {
  bpm: number;
  offset: number;
  drops: number[];
  cues: { at: number; action: Command }[];
};
export type ShowDesk = {
  rallyAt?: number;
  gesture?: { kind: ArtistGesture; at: number };
  cover?: boolean;
  program?: Program;
  cursor?: number;
  performanceId: string;
  scene: (typeof scenes)[number];
  lasers: boolean;
  fogAt?: number;
  confettiAt?: number;
  phones?: boolean;
  glitchAt?: number;
  solo?: { kind: "Blackout" | "Spotlight"; at: number };
  changedAt: number;
};
export type Style = {
  outfit: number;
  tone: number;
  hair: number;
  cut: number;
  shape: number;
};
// Leave skin tone and body selection intact when trying on a look.
export const clubLooks = [
  { name: "Signal", outfit: 0, hair: 1, cut: 1, color: "#eeff68" },
  { name: "Chrome", outfit: 7, hair: 5, cut: 2, color: "#ababba" },
  { name: "Heat", outfit: 3, hair: 2, cut: 3, color: "#ee9168" },
  { name: "Pulse", outfit: 4, hair: 0, cut: 0, color: "#50ffd7" },
] as const;
export function tryLook(current: Style, look: (typeof clubLooks)[number]): Style {
  return { ...current, outfit: look.outfit, hair: look.hair, cut: look.cut };
}
export function styleSeed(style: Style) {
  return (
    (style.tone << 12) | (style.hair << 18) | (style.shape << 22) | (style.cut << 24)
  );
}
export function styleValid(style: Style) {
  return (
    Boolean(style) &&
    [style.outfit, style.tone, style.hair, style.cut, style.shape].every(
      (x, i) => Number.isInteger(x) && x >= 0 && x < [12, 8, 6, 4, 4][i],
    )
  );
}
export function changeDesk(
  previous: ShowDesk | undefined,
  id: string,
  cmd: LiveCommand,
  now: number,
): ShowDesk {
  const desk: ShowDesk =
    previous?.performanceId === id
      ? { ...previous }
      : { performanceId: id, scene: "Auto", lasers: true, changedAt: 0 };
  if (cmd === "Unison") {
    if (desk.rallyAt === undefined || now >= desk.rallyAt + 12000)
      desk.rallyAt = now + 3000;
    return desk;
  }
  if (cmd === "Hype" || cmd === "Wave" || cmd === "PassMic") {
    if (desk.gesture && now - desk.gesture.at < 2400) return desk;
    // Gestures must not consume the lighting cooldown or skip scheduled cues.
    desk.gesture = { kind: cmd, at: now };
    return desk;
  }
  if (desk.changedAt && now - desk.changedAt < 400) return desk;
  if (cmd === "Cover") desk.cover = !desk.cover;
  else if (cmd === "Confetti") desk.confettiAt = now;
  else if (cmd === "Phones") desk.phones = !desk.phones;
  else if (cmd === "Glitch") desk.glitchAt = now;
  else if (cmd === "Fog") desk.fogAt = now;
  else if (cmd === "Laser") desk.lasers = !desk.lasers;
  else if (cmd === "Blackout" || cmd === "Spotlight") {
    if (desk.solo && now - desk.solo.at < 4000) return desk;
    desk.solo = { kind: cmd, at: now };
  } else {
    desk.scene = cmd;
    if (cmd === "Auto") {
      desk.lasers = true;
      desk.cover = false;
      delete desk.rallyAt;
      delete desk.gesture;
      delete desk.solo;
      delete desk.fogAt;
      delete desk.confettiAt;
      delete desk.glitchAt;
      delete desk.phones;
    }
  }
  desk.changedAt = now;
  return desk;
}
export function advanceProgram(desk: ShowDesk, start: number, now: number) {
  const cues = desk.program?.cues;
  if (!cues) return desk;
  let i = desk.cursor ?? 0;
  while (i < cues.length && start + cues[i].at * 1000 <= now) {
    const due = start + cues[i].at * 1000;
    if (due >= desk.changedAt)
      desk = changeDesk(desk, desk.performanceId, cues[i].action, due);
    desk = { ...desk, cursor: ++i };
  }
  return desk;
}
export function soloLevel(ms: number) {
  if (ms <= 0 || ms >= 3600) return 0;
  const u = Math.min(1, ms / 700, (3600 - ms) / 1300);
  return u * u * (3 - 2 * u);
}
export function distanceGain(x: number, z: number) {
  const d = Math.max(0, Math.hypot(x, z + 9) - 3);
  return 1 / (1 + 0.025 * d);
}
export type CameraMode =
  | "follow"
  | "eyes"
  | "stage"
  | "free"
  | "cinema"
  | "portrait"
  | "shoulder"
  | "crane";

export function guestSeed(id: string) {
  let code = 2166136261;
  for (let i = 0; i < id.length; i++)
    code = Math.imul(code ^ id.charCodeAt(i), 16777619);
  return (code ^ (code >>> 16)) >>> 0;
}

export function defaultStyle(id: string): Style {
  const n = guestSeed(id);
  return { outfit: n % 12, ...appearanceFor(n) };
}
export function appearanceFor(n: number) {
  return {
    tone: (n >>> 12) % 8,
    hair: ((n >>> 18) & 15) % 6,
    shape: (n >>> 22) % 4,
    cut: (n >>> 24) % 4,
  };
}
