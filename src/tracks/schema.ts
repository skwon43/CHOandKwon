import { z } from "zod";
import { MAX_TRACK_BYTES } from "./audio-inspection";

export const trackInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().default(""),
  contentType: z.enum(["human", "ai_assisted", "ai_generated"]),
  rightsConfirmed: z.literal(true),
});

export const trackUpdateSchema = trackInputSchema
  .omit({ rightsConfirmed: true })
  .extend({
    rightsConfirmed: z.boolean(),
    active: z.boolean().optional(),
  });

export const trackUploadIntentSchema = trackInputSchema.extend({
  filename: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine(
      (value) =>
        !value.includes("/") && !value.includes("\\") && /\.(?:mp3|wav)$/i.test(value),
      "Only MP3 and WAV filenames are allowed",
    ),
  fileSize: z.number().int().min(1).max(MAX_TRACK_BYTES),
  mimeType: z.enum(["audio/mpeg", "audio/wav"]),
});

export function normalizeAudioMimeType(value: unknown) {
  if (value === "audio/mpeg") return value;
  if (value === "audio/wav" || value === "audio/x-wav" || value === "audio/wave")
    return "audio/wav" as const;
  return value;
}

export type TrackInput = z.infer<typeof trackInputSchema>;
export type TrackUploadIntentInput = z.infer<typeof trackUploadIntentSchema>;
