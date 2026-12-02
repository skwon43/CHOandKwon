import { z } from "zod";

const baseSignal = z.object({
  performanceId: z.string().uuid(),
  senderId: z.string().uuid(),
});
const description = z.object({
  type: z.enum(["offer", "answer"]),
  sdp: z.string().min(1).max(100_000),
});

export const liveSignalSchema = z.discriminatedUnion("type", [
  baseSignal.extend({ type: z.literal("performer-ready") }),
  baseSignal.extend({ type: z.literal("listener-ready") }),
  baseSignal.extend({ type: z.literal("leave") }),
  baseSignal.extend({
    type: z.literal("offer"),
    targetId: z.string().uuid(),
    description: description.extend({ type: z.literal("offer") }),
  }),
  baseSignal.extend({
    type: z.literal("answer"),
    targetId: z.string().uuid(),
    description: description.extend({ type: z.literal("answer") }),
  }),
  baseSignal.extend({
    type: z.literal("reaction"),
    reaction: z.enum(["clap", "heart", "fire"]),
    displayName: z.string().trim().min(1).max(80),
  }),
]);

export type LiveSignal = z.infer<typeof liveSignalSchema>;
export type LiveReaction = Extract<LiveSignal, { type: "reaction" }>["reaction"];
