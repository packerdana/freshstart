-- "My route changed" (checklist item 52): the date the route's
-- current street territory took effect. Null means the route has
-- never changed. Every street consumer reads only days on or
-- after this date; no office consumer reads it.
--
-- Applied by hand in the Supabase dashboard SQL editor on
-- Dec 27, 2026 and verified live the same day (information_schema
-- returned exactly one row: street_reset_date, data_type date).
-- This file records the change so repo history and the live
-- schema agree.

ALTER TABLE public.routes
  ADD COLUMN IF NOT EXISTS street_reset_date date;
