-- Boxholder counts (Dec 27, 2026, checklist item 59): a carrier
-- can get two, sometimes three, boxholders (door-to-doors) on the
-- same day, but the day could only record one: has_boxholder and
-- cased_boxholder are booleans, the street model fit a single
-- boxholder cost as a 0/1 term, and the cased credit counted one
-- piece per stop once. A double day was under-predicted in the
-- morning and then trained the single-boxholder average upward
-- as noise. Two columns fix the recording:
--   boxholder_count        how many street boxholders the day
--                          carried (the has_boxholder kind).
--   cased_boxholder_count  how many of them the carrier cased
--                          (the cased_boxholder kind).
-- The two counts are independent: the normal double is two
-- street boxholders, or one cased plus one carried to the street;
-- two cased at once is rare but the count covers it.
--
-- Semantics: the effective count of a day is the stored count
-- when one is present, else 1 when the day's boolean is set,
-- else 0. Every row saved before this migration reads exactly
-- as it reads today, so the model's learned per-boxholder cost
-- stays anchored on the single-boxholder days it already knows.
-- The app keeps each boolean in sync on save (count > 0 means
-- the boolean is set), so every existing boolean reader keeps
-- working unchanged.
--
-- Additive only: two nullable integer columns, no existing
-- column, policy, or row changed. The app writes both through
-- the same missing-column retry pattern as scanner_total /
-- split_source, so the build is safe before this runs.
--
-- NOT applied yet. Keegan applies migrations in the Supabase
-- dashboard SQL editor under Dana's standing permission
-- (Dec 27, 2026).

ALTER TABLE public.route_history
  ADD COLUMN IF NOT EXISTS boxholder_count integer;

ALTER TABLE public.route_history
  ADD COLUMN IF NOT EXISTS cased_boxholder_count integer;
