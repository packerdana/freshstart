-- Day flag boxholder kind (Dec 27, 2026): when a carrier creates a
-- day flag, RouteWise now asks whether the flag is a boxholder (an
-- ADVO is a door-to-door boxholder, just a harder one). The answer
-- lives on the flag definition:
--   is_boxholder = true   the flag is a boxholder kind of flag.
--                         Checking it on Today also checks the day's
--                         boxholder, so the second check cannot be
--                         missed. Deleting the flag rolls its days
--                         into normal boxholder days.
--   is_boxholder = false  not a boxholder. Deleting the flag plain
--                         deletes it; its days become plain days.
--   is_boxholder = NULL   never answered. Every flag created before
--                         this column lands here; deleting one asks
--                         the boxholder question at delete time.
--
-- Additive only: one nullable column, no default, no existing column,
-- policy, or row changed.
--
-- NOT applied yet. Dana applies migrations by hand in the Supabase
-- dashboard SQL editor. Until then the feature degrades gracefully:
-- the app reads a missing column as "never answered" and keeps new
-- answers in the device mirror, and writes retry without the column,
-- the same pattern as has_boxholder / daily_log on route_history.

ALTER TABLE public.route_day_flags
  ADD COLUMN IF NOT EXISTS is_boxholder boolean;
