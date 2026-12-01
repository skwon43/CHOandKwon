import { z } from "zod";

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

export type TrackInput = z.infer<typeof trackInputSchema>;
