import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * End of Tour card fold memory pin (build .80; checklist item 71,
 * reported by tester Mei Weng Dec 29, 2026: "Why this timer block
 * the screen").
 *
 * The End of Tour card renders in a sticky wrapper at the top of
 * the Street screen and, before this build, started expanded every
 * day (a plain useState(false)), covering most of the stops list
 * until the carrier tapped the chevron. Dana asked the team for a
 * recommendation and went with it: the hybrid. The card starts
 * expanded until the carrier folds it once; from then on the app
 * remembers that carrier's choice on their phone, so it starts
 * folded every day after, with the finish time still showing on
 * the folded line. A carrier who re-opens it is remembered too.
 *
 * The memory is the app's existing device-pref pattern
 * (utils/displayPrefs, the Glove Mode / Sunlight Mode keys):
 * a plain localStorage key, rw-end-of-tour-collapsed, read and
 * written through readDisplayPref/writeDisplayPref via the
 * useDisplayPref hook. Nothing is synced and there is no
 * migration. No stored choice reads as false, which is expanded,
 * so a brand-new carrier still sees the break/lunch controls
 * inside the card on day one. These pins hold the wiring; whether
 * the card truly starts folded on a phone the next morning is
 * Dana's phone check.
 */

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const prefs = read('../src/utils/displayPrefs.js');
const card = read('../src/components/shared/EndOfTourPredictionCard.jsx');

/* The storage key exists, in the app's device-pref key family. */
assert.ok(
  prefs.includes("endOfTourCollapsed: 'rw-end-of-tour-collapsed'"),
  'displayPrefs carries the rw-end-of-tour-collapsed key'
);

/* The card's folded state comes from the stored preference. */
assert.ok(
  card.includes("const [isCollapsed, setIsCollapsed] = useDisplayPref('endOfTourCollapsed');"),
  'isCollapsed is the stored endOfTourCollapsed preference, not a plain useState'
);
assert.ok(
  !card.includes('const [isCollapsed, setIsCollapsed] = useState(false);'),
  'the old always-expanded useState(false) is gone'
);
assert.ok(
  card.includes("import { useDisplayPref } from '../../utils/displayPrefs';"),
  'the card imports useDisplayPref from the display prefs util'
);

/* Toggling writes the preference: the hook's setter IS
   writeDisplayPref, and both toggle handlers go through it. */
assert.ok(
  prefs.includes('const setPref = useCallback((next) => writeDisplayPref(name, next), [name]);'),
  'useDisplayPref setters write through writeDisplayPref'
);
const toggles = card.match(/setIsCollapsed\(!isCollapsed\)/g) || [];
assert.equal(toggles.length, 2, 'both card toggle handlers (header row and chevron button) flip isCollapsed');

/* Default is expanded: readDisplayPref returns false when nothing
   is stored, so a carrier with no saved choice sees the card open. */
assert.ok(
  prefs.includes("return localStorage.getItem(STORAGE_KEYS[name]) === '1';"),
  'an unset preference reads false, which leaves the card expanded'
);

/* The folded header row (finish time line) renders outside the
   collapsible body, so folding never hides the finish time. */
const headerAt = card.indexOf('END OF TOUR');
const bodyAt = card.indexOf('{!isCollapsed && (');
assert.ok(headerAt !== -1 && bodyAt !== -1 && headerAt < bodyAt, 'the END OF TOUR time line renders before and outside the collapsible body');

/* The fix has its What's New entry. */
assert.ok(read('../src/whatsNew.js').includes("id: '2026.12.80'"), 'What’s New 2026.12.80 is present');

console.log('end-of-tour-card-fold ok');
