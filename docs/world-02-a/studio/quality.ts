export const studioQuality = {
  high: { resolution: 1, near: 11, mid: 24, nearPixels: 85, midPixels: 42, midHz: 14, farHz: 6 },
  balanced: { resolution: 0.90, near: 8, mid: 19, nearPixels: 95, midPixels: 48, midHz: 11, farHz: 5 },
  low: { resolution: 0.75, near: 6, mid: 15, nearPixels: 105, midPixels: 55, midHz: 8, farHz: 4 },
} as const;

export type StudioQuality = keyof typeof studioQuality;
export type OptimizationMode = "off" | "bake" | "crowd" | "both";
