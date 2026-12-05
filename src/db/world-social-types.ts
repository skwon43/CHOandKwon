import type { Generated, GeneratedAlways, Selectable } from "kysely";

export type WorldSocialDatabase = {
  world_social_pairs: {
    low_user_id: string;
    high_user_id: string;
    requester_user_id: Generated<string | null>;
    friends_since: Generated<Date | null>;
    low_blocked_at: Generated<Date | null>;
    high_blocked_at: Generated<Date | null>;
    low_read_through: Generated<number>;
    high_read_through: Generated<number>;
  };
  world_social_preferences: {
    user_id: string;
    share_venue: Generated<boolean>;
  };
  world_social_messages: {
    id: GeneratedAlways<number>;
    low_user_id: string;
    high_user_id: string;
    sender_user_id: string;
    client_id: string;
    body: string;
    sent_at: Date;
  };
};

export type WorldSocialPair = Selectable<WorldSocialDatabase["world_social_pairs"]>;
