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

export const profileInputSchema = z
  .object({
    displayName: z.string().trim().min(2).max(50),
    artistName: optionalText(80),
    bio: optionalText(280),
    location: optionalText(80),
    timeZone: z.string().trim().min(1).max(64).refine(isTimeZone),
    preferredLocale: z.enum(["en", "ja", "ko"]),
  })
  .strict();

export type ProfileInput = z.infer<typeof profileInputSchema>;
