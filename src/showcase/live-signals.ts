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
  baseSignal.extend({
    type: z.literal("listener-ready"),
    resumeId: z.string().uuid().optional(),
  }),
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
// Expand one committed resume in cursor order for both old and new artists.
// Do not forward the request's idempotency key to another browser.
export function deliverySignals(message: LiveSignal): LiveSignal[] {
  if (message.type !== "listener-ready" || !message.resumeId) return [message];
  const { performanceId, senderId } = message;
  return [
    { type: "leave", performanceId, senderId },
    { type: "listener-ready", performanceId, senderId },
  ];
}

export type LiveReaction = Extract<LiveSignal, { type: "reaction" }>["reaction"];
