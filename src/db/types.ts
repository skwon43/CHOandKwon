import type { ColumnType } from "kysely";
import type { ArtworkKind } from "../media/artwork";
import type {
  ControlCommand,
  ControlTransition,
  OperationReason,
} from "../showcase/operation-contract";
import type { WorldModerationTables } from "./world-moderation-types";
import type { WorldSocialDatabase } from "./world-social-types";

type Timestamp = ColumnType<Date, Date | string, Date | string>;
type DefaultTimestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type OptionalTimestamp = ColumnType<
  Date | null,
  Date | string | null | undefined,
  Date | string | null
>;

export type UserTable = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

export type ProfileTable = {
  user_id: string;
  public_id: string;
  display_name: string;
  location: string | null;
  time_zone: string;
  preferred_locale: "en" | "ja" | "ko";
  created_at: DefaultTimestamp;
  updated_at: DefaultTimestamp;
};

type OptionalText = ColumnType<string | null, string | null | undefined, string | null>;
export type ArtistProfileTable = {
  genre: OptionalText;
  featured_track_id: OptionalText;
  instagram_handle: OptionalText;
  youtube_handle: OptionalText;
  soundcloud_handle: OptionalText;
  user_id: string;
  artist_name: string | null;
  bio: string | null;
  created_at: DefaultTimestamp;
  updated_at: DefaultTimestamp;
};

export type TrackTable = {
  id: string;
  public_id: string;
  user_id: string;
  title: string;
  description: string | null;
  original_filename: string;
  storage_key: string;
  mime_type: "audio/mpeg" | "audio/wav";
  file_size: number;
  duration_seconds: number;
  content_type: "human" | "ai_assisted" | "ai_generated";
  rights_confirmed: boolean;
  active: boolean;
  rights_withdrawn_at: OptionalTimestamp;
  rights_blocked_at: OptionalTimestamp;
  created_at: DefaultTimestamp;
  updated_at: DefaultTimestamp;
};

export type TrackUploadIntentTable = {
  id: string;
  user_id: string;
  storage_key: string;
  original_filename: string;
  declared_mime_type: "audio/mpeg" | "audio/wav";
  file_size: number;
  title: string;
  description: string | null;
  content_type: "human" | "ai_assisted" | "ai_generated";
  rights_confirmed: boolean;
  expires_at: Timestamp;
  created_at: DefaultTimestamp;
};

export type ArtistFollowTable = {
  follower_user_id: string;
  artist_user_id: string;
  created_at: DefaultTimestamp;
};

export type SavedTrackTable = {
  user_id: string;
  track_id: string;
  created_at: DefaultTimestamp;
};

export type MediaStorageBackend = "local" | "supabase";
export type MediaInputType = "image/jpeg" | "image/png" | "image/webp";

export type MediaAssetTable = {
  kind: ArtworkKind;
  owner_user_id: string;
  profile_user_id: string | null;
  track_id: string | null;
  storage_key: string;
  storage_backend: MediaStorageBackend;
  mime_type: "image/webp";
  width: number;
  height: number;
  byte_size: number;
  rights_confirmed: boolean;
  created_at: DefaultTimestamp;
};

export type MediaCleanupJobTable = {
  storage_key: string;
  storage_backend: MediaStorageBackend;
  next_attempt_at: DefaultTimestamp;
  lease_until: Timestamp | null;
  attempt_count: ColumnType<number, number | undefined, number>;
};

export type MediaUploadIntentTable = {
  id: string;
  owner_user_id: string;
  target_public_id: string;
  kind: ArtworkKind;
  storage_key: string;
  content_type: MediaInputType;
  byte_size: number;
  expires_at: Timestamp;
  rights_confirmed: boolean;
};

export type AudioSessionTable = {
  id: string;
  track_id: string;
  started_at: Timestamp;
  updated_at: DefaultTimestamp;
};

export type ShowcaseTable = {
  id: string;
  title: string;
  created_at: DefaultTimestamp;
  updated_at: DefaultTimestamp;
};

export type PerformanceTable = {
  id: string;
  public_id: string;
  showcase_id: string;
  track_id: string | null;
  artist_user_id: string;
  position: number;
  starts_at: Timestamp;
  ends_at: Timestamp;
  status: "scheduled" | "live" | "completed" | "cancelled" | "interrupted";
  cancelled_at: OptionalTimestamp;
  interrupted_at: OptionalTimestamp;
  queue_request_id: string | null;
  queue_input_hash: string | null;
  created_at: DefaultTimestamp;
  updated_at: DefaultTimestamp;
};

type ShowtimeStatus = "draft" | "published" | "cancelled";

export type ShowcaseEditionTable = {
  id: string;
  showcase_id: string;
  title: string;
  description: string | null;
  starts_at: Timestamp;
  ends_at: Timestamp;
  time_zone: string;
  status: ColumnType<ShowtimeStatus, ShowtimeStatus | undefined, ShowtimeStatus>;
  created_at: DefaultTimestamp;
  updated_at: DefaultTimestamp;
  published_at: Timestamp | null;
  cancelled_at: OptionalTimestamp;
};

export type PerformanceSlotTable = {
  id: string;
  edition_id: string;
  starts_at: Timestamp;
  ends_at: Timestamp;
  bookable: ColumnType<boolean, boolean | undefined, boolean>;
  turnover_seconds: ColumnType<number, number | undefined, number>;
};

export type PerformanceReservationTable = {
  id: string;
  public_id: string;
  edition_id: string;
  slot_id: string;
  user_id: string;
  track_id: string | null;
  performance_id: string;
  status: "confirmed" | "cancelled";
  reserved_at: DefaultTimestamp;
  starts_at: Timestamp;
  ends_at: Timestamp;
  cancelled_at: Timestamp | null;
  request_id: string;
  request_hash: string;
  policy_version: string;
  replaced_by_reservation_id: ColumnType<
    string | null,
    string | null | undefined,
    string | null
  >;
};

export type ShowcaseOperatorTable = {
  user_id: string;
  granted_at: DefaultTimestamp;
  expires_at: OptionalTimestamp;
};

export type ShowcaseOperationAuditTable = {
  id: string;
  action:
    | "grant-operator"
    | "revoke-operator"
    | "grant-content-operator"
    | "revoke-content-operator"
    | "create-edition"
    | "add-slot"
    | "publish-edition"
    | "withdraw-edition";
  actor_user_id: string | null;
  subject_user_id: string | null;
  edition_id: string | null;
  slot_id: string | null;
  request_id: string | null;
  input_hash: string | null;
  created_at: DefaultTimestamp;
};

export type ShowcaseControlActionTable = {
  id: string;
  actor_user_id: string | null;
  scope: "stage" | "content";
  action: ControlCommand["action"];
  target_id: string;
  reason: OperationReason;
  executed_at: Timestamp;
  request_id: string;
  input_hash: string;
  transitions: ColumnType<ControlTransition[], string, string>;
};

export type Database = WorldSocialDatabase &
  WorldModerationTables & {
    user: UserTable;
    profiles: ProfileTable;
    artist_profiles: ArtistProfileTable;
    tracks: TrackTable;
    track_upload_intents: TrackUploadIntentTable;
    artist_follows: ArtistFollowTable;
    saved_tracks: SavedTrackTable;
    media_assets: MediaAssetTable;
    media_cleanup_jobs: MediaCleanupJobTable;
    media_upload_intents: MediaUploadIntentTable;
    audio_sessions: AudioSessionTable;
    showcases: ShowcaseTable;
    performances: PerformanceTable;
    showcase_editions: ShowcaseEditionTable;
    performance_slots: PerformanceSlotTable;
    performance_reservations: PerformanceReservationTable;
    showcase_operators: ShowcaseOperatorTable;
    showcase_content_operators: ShowcaseOperatorTable;
    showcase_operation_audit: ShowcaseOperationAuditTable;
    showcase_control_actions: ShowcaseControlActionTable;
    showcase_metrics: {
      reaction_bins: ColumnType<number[] | null, number[] | undefined, number[]>;
      performance_id: string;
      peak: number;
      entries: number;
      reactions: number;
      offers: number;
      answers: number;
      updated_at: DefaultTimestamp;
    };
    showcase_live_signals: {
      id: ColumnType<number, never, never>;
      performance_id: string;
      sender_id: string;
      target_id: string | null;
      message: ColumnType<import("../showcase/live-signals").LiveSignal, string, never>;
      sent_at: DefaultTimestamp;
    };
    legacy_venue_rooms: {
      room_key: string;
      state: ColumnType<
        import("../venue/presence-room").PresenceMembers,
        string,
        string
      >;
    };
    venue_avatar_styles: import("../venue/world-show").Style & {
      user_id: string;
      updated_at: DefaultTimestamp;
    };
    world_preview_rooms: {
      room_key: string;
      state: ColumnType<import("../venue/world-room").WorldRoomState, string, string>;
    };
    venue_retention_status: {
      trigger_kind: "manual" | "scheduled";
      completed_at: Timestamp;
      removed: number;
      batch_limit_reached: boolean;
    };
    world_chat_messages: {
      id: ColumnType<number, never, never>;
      room_key: string;
      sender_user_id: string;
      sender_public_id: string;
      sender_display_name: string;
      client_id: string;
      body: string;
      sent_at: Timestamp;
    };
  };
