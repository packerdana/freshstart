-- Build .102 (Dec 30, 2026): let the two new comfort-stop codes
-- land: BRK_TRAIN (Stop for train) and BRK_ROAD (Road blocked),
-- checklist item 105.
--
-- The BREAK TIMERS card on the Breaks tab gains two comfort-stop
-- buttons riding the fuel-stop machinery (utils/fuelStop.js):
-- a train wait and a road-blocked wait, each recorded as a
-- comfort stop exactly like bathroom and fuel. Their
-- operation_codes rows carry BRK_TRAIN / BRK_ROAD, which the
-- allow-list from 20261228000000 (build .74) does not include,
-- so without this widening the rows would be rejected with
-- Postgres error 23514 naming operation_codes_code_check
-- (verified by probe inserts on Dec 30, 2026: both codes fail
-- before this migration).
--
-- Widen the allow-list to exactly the codes the app can write:
-- the .74 list plus the two new ones. Every existing code keeps
-- its current behavior unchanged.
ALTER TABLE operation_codes DROP CONSTRAINT IF EXISTS operation_codes_code_check;

ALTER TABLE operation_codes ADD CONSTRAINT operation_codes_code_check
  CHECK (code IN (
    '721', '722', '732', '736', '744',
    'BRK_BREAK_1', 'BRK_BREAK_2', 'BRK_LUNCH', 'BRK_BREAK', 'BRK_CUST',
    'BRK_PHONE', 'BRK_OTHER', 'BRK_BATHROOM', 'BRK_FUEL', 'BRK_BATH',
    'BRK_VEH', 'PKUP', 'BRK_TRAIN', 'BRK_ROAD'
  ));
