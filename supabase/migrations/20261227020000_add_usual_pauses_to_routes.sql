-- Usual breaks and lunch anchors (Dec 27, 2026): the carrier's
-- marks on their own waypoint list, "I take my first break after
-- this stop", "I take my lunch after this stop", "I take my second
-- break after this stop". Stored as one jsonb value shaped
-- { "break1": seq|null, "lunch": seq|null, "break2": seq|null },
-- where seq is the sequence_number of the stop the pause comes
-- AFTER (0 is after Leave Post Office, 98 is after Last Stop).
-- Null means no marks. The app reads a row without this column as
-- no anchors, so the build is safe before this runs; saving a mark
-- needs the column.
--
-- NOT applied yet. Dana applies migrations by hand in the Supabase
-- dashboard SQL editor. Until then the feature is inert: no carrier
-- can save a mark, and predictions run exactly as before.

ALTER TABLE public.routes
  ADD COLUMN IF NOT EXISTS usual_pauses jsonb;
