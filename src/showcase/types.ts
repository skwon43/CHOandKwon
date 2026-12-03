import type { AudioTrack } from "../audio/timeline";

export type ShowcasePerformanceStatus = "scheduled" | "live" | "completed";

export type ShowcasePerformanceHistory = {
  id: string;
  showcaseId: string;
  startsAt: string;
  endsAt: string;
  status: "completed" | "cancelled" | "interrupted";
  interruptedAt?: string;
  participationEvidence: "unknown";
};

export type ShowcasePerformanceView = {
  id: string;
  title: string;
  artistName: string;
  artistPublicId: string;
  artistAvatarUrl?: string;
  coverUrl?: string;
  durationSeconds: number;
  startsAt: string;
  endsAt: string;
  status: ShowcasePerformanceStatus;
};

export type ShowcaseSession = {
  title: string;
  track: AudioTrack | null;
  startedAtMs: number | null;
  serverTimeMs: number;
  loop: false;
  schedule: ShowcasePerformanceView[];
};
