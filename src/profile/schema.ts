import { z } from "zod";

const optionalText = (maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .transform((value) => value || null);

function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

const handle = (pattern: RegExp) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/^@/, ""))
    .refine((v) => v === "" || pattern.test(v))
    .transform((v) => v || null);
export const artistSpotlightSchema = z
  .object({
    genre: optionalText(40).refine((v) => !v || !/[\p{Cc}\p{Cs}]/u.test(v)),
    featuredTrackId: z
      .union([z.string().uuid(), z.literal("")])
      .transform((v) => v || null),
    instagram: handle(/^[a-zA-Z0-9_](?:[a-zA-Z0-9._]{0,28}[a-zA-Z0-9_])?$/),
    youtube: handle(/^[\p{L}\p{N}_][\p{L}\p{N}_.-]{1,28}[\p{L}\p{N}_]$/u),
    soundcloud: handle(/^[a-zA-Z0-9_-]{1,50}$/),
  })
  .strict();

export const profileInputSchema = z
  .object({
    displayName: z.string().trim().min(2).max(50),
    artistName: optionalText(80),
    bio: optionalText(280),
    spotlight: artistSpotlightSchema.optional(),
    location: optionalText(80),
    timeZone: z.string().trim().min(1).max(64).refine(isTimeZone),
    preferredLocale: z.enum(["en", "ja", "ko"]),
  })
  .strict();

export type ProfileInput = z.infer<typeof profileInputSchema>;
