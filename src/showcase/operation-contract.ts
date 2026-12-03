export const stageOperationReasons = [
  "artist-request",
  "schedule-change",
  "technical-issue",
  "safety",
] as const;

export const contentOperationReasons = ["rights-claim", "safety"] as const;

export type OperationReason =
  | (typeof stageOperationReasons)[number]
  | (typeof contentOperationReasons)[number]
  | "rights-withdrawal";

export type ControlCommand = { requestId: string; reason: OperationReason } & (
  | { action: "cancel-performance" | "interrupt-performance"; performanceId: string }
  | {
      action: "cancel-edition";
      editionId: string;
      liveAction: "leave-live" | "interrupt-live";
      livePerformanceId: string | null;
    }
  | { action: "withdraw-rights" | "block-content"; trackPublicId: string }
);

export type ControlTransition = {
  entity: "edition" | "performance" | "reservation" | "track";
  id: string;
  from: string;
  to: string;
};

export type ControlError =
  | "forbidden"
  | "not-found"
  | "wrong-state"
  | "live-confirmation-required"
  | "request-conflict"
  | "invalid-reason";

export type ControlPerformance = {
  id: string;
  title: string | null;
  startsAt: string;
  endsAt: string;
  status: "scheduled" | "live";
  editionId: string | null;
  reservationId: string | null;
};

export type ControlEdition = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: "draft" | "published" | "cancelled";
  slots: { id: string; startsAt: string; endsAt: string }[];
  performances: ControlPerformance[];
};

export type ControlTrack = {
  id: string;
  title: string;
  state: "available" | "unavailable" | "withdrawn" | "blocked";
  performances: ControlPerformance[];
};

export type ControlAudit = {
  id: string;
  action: ControlCommand["action"];
  targetId: string;
  reason: OperationReason;
  at: string;
  transitions: ControlTransition[];
};
