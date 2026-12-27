-- Scanner total and split source (Dec 27, 2026, parcel and SPR
-- counting study): the study's phase 1 found the scanner total
-- itself was never saved anywhere, so no saved day could ever be
-- checked against what the scanner actually said, and no day
-- carried a mark of how its split was produced. Two columns fix
-- that from now on:
--   scanner_total  the last scanner total the carrier entered
--                  that day (the "How Am I Doing" Pkgs Remaining
--                  number). Null when no total was entered.
--   split_source   how the day's parcels / SPRs split came to
--                  be: 'entered' when the carrier typed a parcel
--                  count, 'estimated' while the split was still
--                  the auto-split of the total. Null when the
--                  day carries no package split at all.
-- The morning capture freeze (build .61, queued) will read the
-- split source to say which moment's split it froze.
--
-- Additive only: two nullable columns, no existing column,
-- policy, or row changed. The app writes both through the same
-- missing-column retry pattern as daily_log / day_flags, so the
-- build is safe before this runs; Stats already has a Scanner
-- Total line that reads the saved value once it exists.
--
-- NOT applied yet. Keegan applies migrations in the Supabase
-- dashboard SQL editor under Dana's standing permission
-- (Dec 27, 2026).

ALTER TABLE public.route_history
  ADD COLUMN IF NOT EXISTS scanner_total integer;

ALTER TABLE public.route_history
  ADD COLUMN IF NOT EXISTS split_source text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'route_history_split_source_check'
  ) THEN
    ALTER TABLE public.route_history
      ADD CONSTRAINT route_history_split_source_check
      CHECK (split_source IS NULL OR split_source IN ('estimated', 'entered'));
  END IF;
END $$;
