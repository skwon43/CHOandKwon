import {
  defaultVocalSettings,
  type VocalSettings,
  vocalPresets,
} from "./live-vocal-chain";

export function readVocalSettings(raw: string | null): VocalSettings {
  if (!raw) return defaultVocalSettings;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return defaultVocalSettings;
    if (typeof v.preset === "string" && Object.hasOwn(vocalPresets, v.preset)) {
      return vocalPresets[v.preset as keyof typeof vocalPresets];
    }
    if (v.preset !== "custom") return defaultVocalSettings;
    const limits = {
      inputGainDb: [-12, 12],
      highpassHz: [40, 180],
      warmthDb: [-6, 6],
      presenceDb: [-6, 6],
      compression: [0, 1],
      reverb: [0, 0.4],
    } as const;
    const next: VocalSettings = { ...defaultVocalSettings, preset: "custom" };
    for (const setting of Object.keys(limits) as (keyof typeof limits)[]) {
      const [min, max] = limits[setting],
        value = v[setting];
      if (!Number.isFinite(value) || value < min || value > max)
        return defaultVocalSettings;
      next[setting] = value;
    }
    for (const key of [
      "echoCancellation",
      "noiseSuppression",
      "autoGainControl",
    ] as const) {
      if (typeof v[key] !== "boolean") return defaultVocalSettings;
      next[key] = v[key];
    }
    return next;
  } catch {
    return defaultVocalSettings;
  }
}

export async function vocalPreferenceKey(identity: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`first-stage:vocal:v1:${identity}`),
  );
  return (
    "kc:vocal:1:" +
    Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")
  );
}
