import type { ColumnType } from "kysely";

type Timestamp = ColumnType<Date, Date | string, Date | string>;
type DefaultTimestamp = ColumnType<Date, Date | string | undefined, Date | string>;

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

export type ArtistProfileTable = {
  user_id: string;
  artist_name: string | null;
  bio: string | null;
  created_at: DefaultTimestamp;
  updated_at: DefaultTimestamp;
};

export type Database = {
  user: UserTable;
  profiles: ProfileTable;
  artist_profiles: ArtistProfileTable;
};
