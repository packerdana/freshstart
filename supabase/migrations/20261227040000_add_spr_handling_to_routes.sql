-- SPR handling (Dec 27, 2026, parcel and SPR counting study):
-- Dana's own proposal from the study. At route setup the carrier
-- answers one question: "Do you case your SPRs, or load them
-- straight to the truck?" The answer lives on the route:
--   spr_handling = 'case'  the carrier cases their SPRs. The
--                          office formula prices SPR casing time
--                          and counts SPRs in the cased pieces
--                          driving pulldown, exactly as the app
--                          has always done.
--   spr_handling = 'load'  the SPRs go straight on the truck and
--                          are never cased (the carriers who card
--                          to 721 first). The office formula gives
--                          no SPR casing time, SPRs drop out of
--                          the cased pulldown pieces, and Percent
--                          to Standard applies the same answer, so
--                          the morning estimate and the evening
--                          grade agree.
-- Per route, never per day: Dana ruled there is no same-day
-- override ("Always case" settles the route's answer).
--
-- The default is 'case', today's behavior, and the app reads a
-- row without this column (or a null) as 'case' too, so the
-- build is safe before this runs and existing routes change
-- nothing until a carrier answers 'load'.
--
-- NOT applied yet. Keegan applies migrations in the Supabase
-- dashboard SQL editor under Dana's standing permission
-- (Dec 27, 2026). Until then the feature degrades gracefully:
-- predictions price SPRs exactly as before, and saving the
-- answer retries without the column.

ALTER TABLE public.routes
  ADD COLUMN IF NOT EXISTS spr_handling text NOT NULL DEFAULT 'case';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'routes_spr_handling_check'
  ) THEN
    ALTER TABLE public.routes
      ADD CONSTRAINT routes_spr_handling_check
      CHECK (spr_handling IN ('case', 'load'));
  END IF;
END $$;
