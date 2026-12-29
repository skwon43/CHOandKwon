-- Optional aggregate, one integer per eighth of the set. No listener identifiers.
ALTER TABLE showcase_metrics ADD COLUMN reaction_bins integer[],
 ADD CONSTRAINT showcase_reaction_bins_valid CHECK (
  reaction_bins IS NULL OR (
    array_ndims(reaction_bins)=1 AND cardinality(reaction_bins)=8
    AND array_lower(reaction_bins,1)=1 AND 0 <= ALL(reaction_bins)
    AND array_position(reaction_bins,NULL::integer) IS NULL
  )
 );
