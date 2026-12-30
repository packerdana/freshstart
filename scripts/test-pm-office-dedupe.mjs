// Checklist item 89 (build .89): while the 744 runs, the Office
// page showed the same two actions twice — the PM office card's
// Work Off Route and End Tour (stop 744), and directly below them
// the Route In Progress card's street Work Off Route and End Tour.
// Dana, looking at the stacked cards: "isn't that a little
// redundant to have two work off routes there and two end tours?"
// The dedupe is a render-condition change only, keyed on the same
// pmOfficeSession condition the PM card itself renders on: while a
// 744 session exists (running, paused, or back-to-office — the PM
// card owns Resume, Stop, and End Tour (stop 744) in all three),
// the lower card shows only Cancel Route, the bad-day bail-out the
// PM card has no copy of. No 744, and the card is exactly as it
// was. No handler changed; these pins hold the render rule and the
// PM card's ownership that makes hiding the copies safe.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES } from '../src/whatsNew.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const today = read('src/components/screens/TodayScreen.jsx');

/* ---- the two cards, as spans ---- */

const pmAt = today.indexOf('{pmOfficeSession && (');
assert.ok(pmAt >= 0, 'the PM office card renders on the pmOfficeSession condition');
const pmCard = today.slice(pmAt, today.indexOf('{amOfficeSession && (', pmAt));

const cardAt = today.indexOf("'Route In Progress'");
assert.ok(cardAt >= 0, 'the Route In Progress card is found');
const card = today.slice(cardAt, today.indexOf('finishForkVisible', cardAt));

const between = (src, from, to) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `span found: ${from} .. ${to}`);
  return src.slice(a, b);
};

/* ---- the PM card owns the actions in every 744 state ---- */

// Its End Tour is a plain unconditional button inside the card:
// not gated on is_paused, not gated on backToOffice744, so it is
// reachable while the 744 runs, while it is paused, and in the
// back-to-office state alike. That is what makes hiding the lower
// card's copy safe — no state strands the carrier.
assert.ok(pmCard.includes(`          <Button
            onClick={handleCompleteRouteClick}
            variant="secondary"
            className="w-full mt-2"
          >
            End Tour (stop 744)`), 'the PM card’s End Tour (stop 744) is unconditional, reachable in every 744 state');
assert.ok(pmCard.includes("setWorkOffRouteTarget('pmOffice')"), 'the PM card owns the 744 Work Off Route');
assert.ok(pmCard.includes('Stop PM Office Timer'), 'the PM card owns Stop');
assert.ok(pmCard.includes('Resume') && pmCard.includes('handleResumePmOffice'), 'the PM card owns Resume in the paused state');

/* ---- the lower card dedupes on the same condition ---- */

// The street Work Off Route sits inside a !pmOfficeSession gate.
const streetGate = between(card, '{!pmOfficeSession && (', 'Cancel Route');
assert.ok(streetGate.includes("setWorkOffRouteTarget('street')"), 'the street Work Off Route is inside the gate');
assert.ok(streetGate.includes('🔧 Work Off Route'), 'the gated button is the street Work Off Route');
assert.ok(streetGate.includes(')}'), 'the gate closes before Cancel Route');

// Cancel Route is NOT gated: nothing conditional stands between
// the button row and it, and the row drops its two-column grid in
// the 744 state so the lone button runs full width.
const row = between(card, "className={pmOfficeSession ? '' : 'grid grid-cols-2 gap-3'}", 'Cancel Route');
assert.ok(!row.includes('{!pmOfficeSession'), 'Cancel Route itself is never gated away');
assert.ok(card.includes('onClick={handleCancelRoute}'), 'Cancel Route keeps its handler');

// The lower End Tour sits inside its own !pmOfficeSession gate.
const tourGate = between(card, "className={pmOfficeSession ? '' : 'grid grid-cols-2 gap-3'}", 'id="today-end-tour"');
assert.ok(tourGate.includes('{!pmOfficeSession && ('), 'the lower End Tour is inside the gate');
assert.ok(card.includes('onClick={handleCompleteRouteClick}'), 'the lower End Tour, when shown, keeps the shared handler');

// Same condition family as the pre-existing Start 744 gate: the
// card keys everything 744 on pmOfficeSession, one rule throughout.
assert.ok(card.includes('id="today-start-744"'), 'the Start 744 button is still on the card when no 744 runs');

/* ---- handlers untouched: this was a render change only ---- */

assert.equal(today.split('const handleCompleteRouteClick =').length - 1, 1, 'one completion handler, shared by both cards');
assert.equal(today.split('const handleCancelRoute =').length - 1, 1, 'one cancel handler');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.100', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.89');
assert.ok(own, 'the 2026.12.89 release entry is in the list');
const text = own.bullets.join(' ');
assert.ok(text.includes('Cancel Route'), 'the release names the kept button');
assert.ok(text.includes('744'), 'the release names the 744');
for (const b of own.bullets) {
  assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
}

console.log('pm-office-dedupe ok: while the 744 runs the lower card shows Cancel Route only; the PM card owns Work Off Route and End Tour in every 744 state');
