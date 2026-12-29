-- Build .74 (Dec 28, 2026): let the break, comfort-stop, and
-- package-pickup operation codes actually land.
--
-- operation_codes_code_check was written when the only codes were
-- the five USPS numeric ones, and it still allows only those:
--   CHECK (code IN ('721','722','732','736','744'))
-- (verified by probe inserts on Dec 28, 2026: 721/722/732/736/744
-- land; every other code fails with Postgres error 23514 naming
-- this constraint).
--
-- Every break/lunch/comfort/pickup write since those features
-- shipped (BRK_BREAK_1, BRK_BREAK_2, BRK_LUNCH, BRK_BREAK,
-- BRK_CUST, BRK_PHONE, BRK_OTHER, BRK_BATHROOM, BRK_FUEL,
-- BRK_BATH, BRK_VEH, PKUP)
-- has been rejected by this constraint. The app never saw the
-- failures because the insert call sites ignored the returned
-- error, so the table holds zero such rows for any carrier.
--
-- Widen the allow-list to exactly the codes the app can write.
-- The five numeric codes keep their current behavior unchanged.
ALTER TABLE operation_codes DROP CONSTRAINT IF EXISTS operation_codes_code_check;

ALTER TABLE operation_codes ADD CONSTRAINT operation_codes_code_check
  CHECK (code IN (
    '721', '722', '732', '736', '744',
    'BRK_BREAK_1', 'BRK_BREAK_2', 'BRK_LUNCH', 'BRK_BREAK', 'BRK_CUST',
    'BRK_PHONE', 'BRK_OTHER', 'BRK_BATHROOM', 'BRK_FUEL', 'BRK_BATH',
    'BRK_VEH', 'PKUP'
  ));
