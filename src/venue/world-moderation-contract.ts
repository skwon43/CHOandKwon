export const worldReportReasons = [
  "harassment",
  "hate",
  "spam",
  "impersonation",
  "inappropriate",
  "other",
] as const;

export const worldReportStatuses = ["received", "reviewing", "resolved"] as const;

export type WorldReportReason = (typeof worldReportReasons)[number];
export type WorldReportStatus = (typeof worldReportStatuses)[number];

export type WorldReportEvidence = {
  kind: "world-chat" | "direct-message";
  id: number;
};

export type WorldReportInput = {
  clientId?: string;
  targetId: string;
  reason: WorldReportReason;
  details?: string;
  evidence?: WorldReportEvidence;
};

export type WorldReportReview = {
  reportId: string;
  action: "review" | "resolve";
  note?: string;
};

type WorldReportEvent = {
  status: WorldReportStatus;
  note: string | null;
  createdAt: number;
};

export type WorldOperatorReport = {
  id: string;
  targetId: string;
  displayName: string | null;
  reason: WorldReportReason;
  details: string | null;
  status: WorldReportStatus;
  createdAt: number;
  evidence: ({ text: string; sentAt: number } & WorldReportEvidence) | null;
  events: WorldReportEvent[];
};

export type WorldReportQueue = {
  observedAt: number;
  accessUntil: number | null;
  pending: { received: number; reviewing: number };
  reports: WorldOperatorReport[];
  nextCursor: number | null;
};
