import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// Tab rename + reorder + History move (Dana, Dec 24, 2026): Today is
// labeled Office, Waypoints is labeled Street, the bar leads Office,
// Street, Routes, and History leaves the bar for the top of Stats.
// Internal tab ids stay the same; this pins the user-facing surface.
// Build 2 of item 102 (2026.12.101, Dec 30, 2026) reverses the last
// piece: the stats tab is renamed History, label only, id 'stats'
// unchanged, and the day list at its top is carrier-level.

const nav = read('../src/components/layout/BottomNav.jsx');

// Labels in bar order: Office, Street, Routes, then the rest.
// (Build .92, checklist item 93: Timers is renamed Breaks; the
// internal id stays 'timers'. Build 2 of item 102: Stats is renamed
// History; the internal id stays 'stats'.)
const labelOrder = [...nav.matchAll(/label: '([^']+)'/g)].map((m) => m[1]);
assert.deepEqual(labelOrder.slice(0, 3), ['Office', 'Street', 'Routes']);
assert.deepEqual(labelOrder, ['Office', 'Street', 'Routes', 'Breaks', 'Texts', 'History', 'Settings']);
assert.ok(nav.includes("{ id: 'timers', label: 'Breaks'"), 'the Breaks tab keeps its internal timers id');
assert.ok(nav.includes("{ id: 'stats', label: 'History'"), 'the History tab keeps its internal stats id');

// The renamed tabs keep their internal ids, so navigation state,
// badges, and deep links behave exactly as before.
assert.ok(nav.includes("{ id: 'today', label: 'Office'"));
assert.ok(nav.includes("{ id: 'waypoints', label: 'Street'"));

// History is a bottom tab again since 2026.12.101, as the renamed
// stats tab: there is no separate history id, and no tab is labeled
// Stats anymore.
assert.ok(!/id: 'history'/.test(nav), 'BottomNav must not carry a separate history tab id');
assert.ok(labelOrder.includes('History'), 'BottomNav labels the stats tab History');
assert.ok(!labelOrder.includes('Stats'), 'BottomNav must not label a tab Stats');
assert.ok(!labelOrder.includes('Today') && !labelOrder.includes('Waypts'), 'old tab labels are gone');

// History opens with the day list as its first section, pay content below.
const stats = read('../src/components/screens/StatsScreen.jsx');
assert.ok(stats.includes("import StreetTimeHistoryScreen from './StreetTimeHistoryScreen';"));
const historyAt = stats.indexOf('<StreetTimeHistoryScreen />');
const headingAt = stats.indexOf('>History</h2>');
assert.ok(historyAt !== -1, 'StatsScreen renders the History screen');
assert.ok(headingAt !== -1 && historyAt < headingAt, 'the day list renders above the History heading content');
assert.ok(!stats.includes('>Performance</h2>'), 'the Performance heading retired with the rename');
// Every History return path (loading, error, main) opens with the day list.
assert.equal(stats.split('<StreetTimeHistoryScreen />').length - 1, 3, 'all three History returns render the day list first');

// App still routes the stats tab to the Stats screen.
const app = read('../src/App.tsx');
assert.ok(app.includes("case 'stats':"), 'App keeps the stats tab route');
assert.ok(app.includes('return <StatsScreen />;'), 'stats tab renders StatsScreen');

// Screen headings carry the new names.
const today = read('../src/components/screens/TodayScreen.jsx');
assert.ok(today.includes('>Office</h1>'), 'day-start screen heading reads Office');
const street = read('../src/components/screens/WaypointsScreen.jsx');
assert.ok(street.includes('>Street</h2>'), 'stop list heading reads Street');

// The sideways explainer's one approved screen reference moved with
// the rename, every other word untouched.
assert.ok(
  street.includes('starting your PM office\n                time (744) or hitting End Tour, both on the Office screen, stops your street clock'),
  'sideways explainer names the Office screen'
);
assert.ok(!street.includes('both on the Today screen'), 'explainer no longer names the Today screen');

// Copy sweep: user-facing screen-name references use the new names.
// The setup boxholder explainer moved with the route step into the
// shared RouteDraftSteps (checklist item 55 extraction); the copy
// itself is unchanged and still names the Office screen.
const setupSteps = read('../src/components/shared/RouteDraftSteps.jsx');
assert.ok(setupSteps.includes('On the Office screen there are two boxholder options.'));
const settings = read('../src/components/screens/SettingsScreen.jsx');
assert.ok(settings.includes('on the Office screen, under Projected depart.'));
assert.ok(settings.includes('when you open the Office screen.'));
const historyScreen = read('../src/components/screens/StreetTimeHistoryScreen.jsx');
// The stuck-flag section that carried this sentence was retired
// whole in build .103 (checklist item 106, Dana's word Dec 30,
// 2026), so the sentence is gone with the section;
// test-dead-code-cleanup.mjs pins the retirement itself.
assert.ok(!historyScreen.includes('fix its real time on the Street screen or in History.'));
const explanation = read('../src/components/shared/PredictionExplanation.jsx');
assert.ok(explanation.includes('the Office screen is a time this route beats'));
const diagnostics = read('../src/services/diagnosticService.js');
assert.ok(diagnostics.includes("'Add waypoints on the Street screen'"));
const dayNotes = read('../src/components/shared/DayNotes.jsx');
assert.ok(dayNotes.includes('Add one here, on Office, or on any day in History.'));

// Header Report a problem removal (Dana, Dec 27, 2026, What's New
// 2026.12.57): the link under Signed in as was a February leftover
// that filed into a bug_reports table nobody works out of; problems
// are handled in Texts, through App Help. The button, its state, its
// modal, and the modal's service are all gone. Signed in as stays.
import { existsSync } from 'node:fs';
assert.ok(!app.includes('ReportProblemModal'), 'App no longer imports the report modal');
assert.ok(!app.includes('reportOpen'), 'App no longer carries the report open state');
assert.ok(!app.includes('Report a problem'), 'header no longer offers Report a problem');
assert.ok(app.includes('Signed in as'), 'header still shows Signed in as');
assert.ok(app.includes('{user?.email'), 'header still shows the signed in email');
assert.ok(
  !existsSync(new URL('../src/components/ReportProblemModal.jsx', import.meta.url)),
  'ReportProblemModal.jsx is deleted'
);
assert.ok(
  !existsSync(new URL('../src/services/bugReportService.js', import.meta.url)),
  'bugReportService.js is deleted'
);

// What's New 2026.12.57, pinned by id: the entry names the removal
// and points carriers at App Help in Texts, with no em dashes.
{
  const { RELEASES } = await import('../src/whatsNew.js');
  const release = RELEASES.find((r) => r.id === '2026.12.57');
  assert.ok(release, "What's New 2026.12.57 exists");
  const text = release.bullets.join(' ');
  assert.ok(text.includes('Report a problem'), 'entry names the removed link');
  assert.ok(text.includes('App Help'), 'entry points at App Help');
  assert.ok(text.includes('Texts'), 'entry names Texts as the channel');
  for (const b of release.bullets) assert.ok(!b.includes('—'), 'no em dashes in 2026.12.57 bullets');
}

// Leave Office card agreement + labels (Dana, Dec 27, 2026, What's
// New 2026.12.59): the card printed the SAFE projected depart but
// figured its Variance against the middle estimate (pointDepartTime),
// a time the card never shows, so the printed times and the printed
// variance disagreed. The variance is now figured against the same
// projectedDepartTime the card prints, and shows a dash when that
// time is absent (no fallback to the middle estimate; that fallback
// was the bug). Labels are Dana's ruled words from the Start Route
// pop-up design: Projected leave, Actual leave.
{
  const cardStart = today.indexOf('>Leave Office</p>');
  assert.ok(cardStart !== -1, 'TodayScreen renders the Leave Office card');
  const card = today.slice(cardStart, today.indexOf('today-start-744', cardStart));
  assert.ok(card.includes('>Projected leave</p>'), 'card labels the projected time Projected leave');
  assert.ok(card.includes('>Actual leave</p>'), 'card labels the actual time Actual leave');
  assert.ok(card.includes('>Variance (vs projected leave)</p>'), 'variance label names projected leave');
  assert.ok(
    card.includes('new Date(streetTimeSession.start_time) - new Date(prediction.projectedDepartTime)'),
    'variance is figured against the printed projectedDepartTime'
  );
  assert.ok(card.includes('prediction?.projectedDepartTime'), 'variance is gated on projectedDepartTime');
  assert.ok(!card.includes('pointDepartTime'), 'card variance no longer reads the middle estimate');
  assert.ok(!card.includes('Projected Depart (load included)'), 'old projected label is gone from the card');
  assert.ok(!card.includes('Actual 721 Start'), 'old actual label is gone from the card');
  assert.ok(!card.includes('Variance (vs projected depart)'), 'old variance label is gone from the card');
  assert.ok(!today.includes('Projected Depart (load included)'), 'old projected label is gone from TodayScreen');
  assert.ok(!today.includes('Actual 721 Start'), 'old actual label is gone from TodayScreen');
}

// What's New 2026.12.59, pinned by id: the entry names the card
// agreement fix and the two labels, with no em dashes.
{
  const { RELEASES } = await import('../src/whatsNew.js');
  const release = RELEASES.find((r) => r.id === '2026.12.59');
  assert.ok(release, "What's New 2026.12.59 exists");
  const text = release.bullets.join(' ');
  assert.ok(text.includes('Leave Office card'), 'entry names the Leave Office card');
  assert.ok(text.includes('Projected leave'), 'entry names the Projected leave label');
  assert.ok(text.includes('Actual leave'), 'entry names the Actual leave label');
  for (const b of release.bullets) assert.ok(!b.includes('—'), 'no em dashes in 2026.12.59 bullets');
}

console.log('tab-labels ok: Office, Street, Routes lead the bar; the stats tab reads History (.101); header Report a problem gone (.57); Leave Office card agrees with itself (.59)');

// Item 56 (.63, Dana, Dec 27, 2026): the Daily Volume Log and Day
// History cards retire from Stats; the Daily Timeline in History is
// the one day-by-day view, and the Fix Day editor moves there as
// the shared FixDayEditor, opened through the fixDayStore.
assert.ok(!stats.includes('Daily Volume Log'), 'the Daily Volume Log card is gone from Stats');
assert.ok(!stats.includes('Day History'), 'the Day History card is gone from Stats');
assert.ok(!stats.includes('from Supabase'), 'the debugging card header is gone from Stats');
assert.ok(!stats.includes('Edit this day'), 'Stats no longer carries the Edit this day button');
assert.ok(!stats.includes('fixDayOpen') && !stats.includes('Fix This Day'), 'Stats no longer contains the Fix Day editor');
assert.ok(stats.includes('useFixDayStore'), 'History keeps the fixDayStore for the missed-day save mark');
// The Casing Performance Fix buttons moved with their card to the
// per-route Stats panel (item 102, Build 2), where they open the
// same shared editor through the store.
const panel = read('../src/components/screens/RouteStatsScreen.jsx');
assert.ok(panel.includes('useFixDayStore'), 'the panel opens the shared editor through the store');
assert.ok(panel.includes('openDay(day.date)'), 'the panel Casing Fix button opens the editor for that day');

const history = read('../src/components/screens/StreetTimeHistoryScreen.jsx');
assert.ok(history.includes('Edit this day'), 'the Timeline carries the Edit this day button');
assert.ok(history.includes('openDay(item.date)'), 'the Timeline button opens the editor for that day');
assert.ok(history.includes('<FixDayEditor />'), 'History renders the one shared Fix Day editor');

const fixDayStore = read('../src/stores/fixDayStore.js');
assert.ok(fixDayStore.includes('ensureRouteHistoryDay'), 'the shared opener keeps the no-history-row fallback');
assert.ok(fixDayStore.includes('formFromRecord'), 'the shared opener builds the editor form from the record');

const fixDayEditor = read('../src/components/shared/FixDayEditor.jsx');
assert.ok(fixDayEditor.includes('Fix This Day'), 'the shared editor is the Fix This Day editor');
assert.ok(fixDayEditor.includes('updateRouteHistory') && fixDayEditor.includes('moveDayToRoute'),
  'the shared editor keeps the save and the move-day flow');

const whatsNew63 = read('../src/whatsNew.js');
assert.ok(whatsNew63.includes("id: '2026.12.63'"), "What's New carries the 2026.12.63 release");
const entry63 = whatsNew63.slice(whatsNew63.indexOf("id: '2026.12.63'"), whatsNew63.indexOf("id: '2026.12.62'"));
assert.ok(!entry63.includes('—'), "What's New 2026.12.63 has no em dashes");

console.log('OK: tab labels + item 56 Stats cleanup');
