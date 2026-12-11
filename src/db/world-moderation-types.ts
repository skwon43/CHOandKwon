import type { ColumnType } from "kysely";
import type {
  WorldReportEvidence,
  WorldReportReason,
  WorldReportStatus,
} from "../venue/world-moderation-contract";

type ReportTimestamp = ColumnType<Date, Date, never>;

export type WorldModerationTables = {
  world_venue_reports: {
    sequence: ColumnType<number, never, never>;
    id: string;
    reporter_user_id: string | null;
    target_user_id: string | null;
    target_public_id: string;
    reason: WorldReportReason;
    details: string | null;
    status: WorldReportStatus;
    evidence_kind: WorldReportEvidence["kind"] | null;
    evidence_id: number | null;
    evidence_body: string | null;
    evidence_sent_at: ReportTimestamp | null;
    created_at: ReportTimestamp;
  };
  world_venue_report_events: {
    report_id: string;
    status: WorldReportStatus;
    actor_user_id: string | null;
    note: string | null;
    created_at: ReportTimestamp;
  };
};
