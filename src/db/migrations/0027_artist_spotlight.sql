-- Optional artist-selected fields inherit the existing artist_profiles access policy.
ALTER TABLE artist_profiles
  ADD COLUMN genre varchar(40),
  ADD COLUMN featured_track_id uuid REFERENCES tracks(public_id) ON DELETE SET NULL,
  ADD COLUMN instagram_handle varchar(30),
  ADD COLUMN youtube_handle varchar(30),
  ADD COLUMN soundcloud_handle varchar(50);
CREATE INDEX artist_profiles_featured_track_idx ON artist_profiles(featured_track_id)
  WHERE featured_track_id IS NOT NULL;
