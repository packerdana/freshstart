import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NEW_CARRIER_CARDS,
  NEW_CARRIER_URLS,
  RESOURCE_DOCUMENTS,
  RESOURCE_SITUATIONS,
  RESOURCE_URLS,
  allNewCarrierUrls,
  allResourceUrls,
  resourceLinkHref,
  shouldShowNewCarrierShelf,
} from '../src/utils/resourceShelf.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * New carrier resources: the second App Help shelf, written for
 * a brand-new carrier (build .121, checklist item 141; team idea
 * from the r/USPS research, Jan 1, 2027, Dana's build word the
 * same day).
 *
 * The rulings these pins hold:
 *  1. A second shelf beside Carrier resources (item 130, pinned
 *     by test-resource-shelf.mjs, untouched by this build): its
 *     own pinned row under Carrier resources on the Texts inbox,
 *     its own view, six cards in the order a new carrier meets
 *     the questions: "Your first 90 days", "Getting converted",
 *     "Your paycheck and holiday pay", "Days off and hours",
 *     "Your steward can help you", "The overtime lists".
 *  2. Plain words first, the document underneath (the Dec 31,
 *     2026 resource principle): each card carries a short
 *     plain-words explanation, then the NALC document it comes
 *     from. The words are orientation, not contract advice.
 *  3. Every link verified Jan 1, 2027, the .112/.113 rule: the
 *     two NALC pages were fetched and read in full; the Resource
 *     Guide anchors were read off the document itself (the 2023
 *     guide, PDF pagination). A typo, a swapped link, or a moved
 *     anchor fails here, not on a carrier's phone.
 *  4. Visibility, Dana's two-stage ruling: THIS build (test)
 *     shows the shelf to every carrier, ungated, so Dana can
 *     review it on his regular account. At main promotion the
 *     shelf gates to setup payTable === 'cca' only. The gate is
 *     ONE switch point, shouldShowNewCarrierShelf in the data
 *     module; its current all-true behavior is pinned below, so
 *     the promotion flip changes that function and this pin
 *     together, and nothing else.
 *
 * Pins: the data replayed against the verified set; the helper's
 * current behavior; the wiring by source read (shelf component,
 * Texts inbox entry and view); the existing shelf's data
 * untouched. Whether it feels right on the phone is Dana's check.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const span = (src, from, to) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `span start found: ${from}`);
  const b = to ? src.indexOf(to, a) : src.length;
  assert.ok(b > a, `span end found after start: ${to}`);
  return src.slice(a, b);
};

/* ---- The verified URL set (Jan 1, 2027) ----------------------- */

// The new shelf's own two addresses: NALC pages, fetched and
// read in full during the .121 build. Everything else the new
// shelf links to reuses the Carrier resources verified set
// (checklist item 130), held verbatim by test-resource-shelf.
const VERIFIED_NEW = {
  newMembers: 'https://www.nalc.org/member-benefits/new-member-resources',
  ccaContractualIssues: 'https://nalc.org/workplace-issues/city-delivery/cca-contractual-issues',
};

assert.deepEqual(NEW_CARRIER_URLS, VERIFIED_NEW, 'every new-shelf URL matches the verified set verbatim');

{
  const allowed = new Set([...Object.values(VERIFIED_NEW), ...Object.values(RESOURCE_URLS)]);
  const used = allNewCarrierUrls();
  assert.ok(used.length > 0, 'the new shelf links somewhere');
  for (const u of used) assert.ok(allowed.has(u), `no unverified URL on the new shelf: ${u}`);
  for (const u of Object.values(VERIFIED_NEW)) {
    assert.ok(used.includes(u), `every new verified URL is used: ${u}`);
  }
}

/* ---- The cards ------------------------------------------------- */

assert.deepEqual(
  NEW_CARRIER_CARDS.map((c) => c.label),
  [
    'Your first 90 days',
    'Getting converted',
    'Your paycheck and holiday pay',
    'Days off and hours',
    'Your steward can help you',
    'The overtime lists',
  ],
  'the six new carrier cards, in order'
);

const byId = Object.fromEntries(NEW_CARRIER_CARDS.map((c) => [c.id, c]));
const hrefsOf = (c) => c.links.map((l) => resourceLinkHref(l));
const RG = RESOURCE_URLS.resourceGuide;

// Page anchors read off the 2023 Letter Carrier Resource Guide
// itself (PDF pagination, Jan 1, 2027): p23 the CCA Rights and
// Benefits chapter opens; p28 Discipline and Weingarten Rights,
// the probation passage (90 workdays or 120 calendar days,
// whichever comes first); p33 Pay and Overtime (CCA pay rates,
// the worked overtime example); p58 the Leave chapter; p65
// Holidays (Article 11.8: six holidays a year); p108 the
// Conversion to Career chapter opens. Links not listed here
// carry no anchor.
assert.deepEqual(
  hrefsOf(byId['first-90-days']),
  [`${RG}#page=28`, VERIFIED_NEW.newMembers],
  'the probation card links the Guide at its probation pages and the new members page'
);
assert.deepEqual(
  hrefsOf(byId['getting-converted']),
  [`${RG}#page=108`, VERIFIED_NEW.ccaContractualIssues],
  'the conversion card links the Guide at its Conversion chapter and the CCA contractual issues page'
);
assert.deepEqual(
  hrefsOf(byId['paycheck-and-holiday-pay']),
  [`${RG}#page=33`, `${RG}#page=65`],
  'the pay card links the Guide at Pay and Overtime and at the six holidays'
);
assert.deepEqual(
  hrefsOf(byId['days-off-and-hours']),
  [`${RG}#page=58`, `${RG}#page=23`],
  'the days off card links the Guide at Leave and at the CCA Rights and Benefits chapter'
);
assert.deepEqual(
  hrefsOf(byId['your-steward']),
  [`${RG}#page=28`, RESOURCE_URLS.jcam],
  'the steward card links the Guide at its discipline pages and the JCAM'
);
assert.deepEqual(
  hrefsOf(byId['overtime-lists']),
  [`${RG}#page=33`, RESOURCE_URLS.article8Qa],
  'the overtime card links the Guide at Pay and Overtime and the Article 8 document itself'
);

/* ---- The plain words say what the documents say ---------------- */

const bodyOf = (id) => byId[id].body.join(' ');

assert.ok(
  bodyOf('first-90-days').includes('90 workdays, or 120 calendar days, whichever comes first'),
  'the probation card states the CCA probation in the Guide\u2019s terms'
);
assert.ok(
  bodyOf('first-90-days').includes('cannot be taken through the grievance procedure'),
  'the probation card says a probationary removal cannot be grieved'
);
assert.ok(
  bodyOf('getting-converted').includes('relative standing'),
  'the conversion card explains conversion runs on relative standing'
);
assert.ok(
  bodyOf('getting-converted').includes('do not serve a second probation'),
  'the conversion card carries the no-second-probation rule for a completed 360-day appointment'
);
assert.ok(
  bodyOf('paycheck-and-holiday-pay').includes('six paid holidays'),
  'the pay card names the six paid CCA holidays'
);
for (const holiday of ['New Year\u2019s Day', 'Memorial Day', 'Independence Day', 'Labor Day', 'Thanksgiving Day', 'Christmas Day']) {
  assert.ok(bodyOf('paycheck-and-holiday-pay').includes(holiday), `the pay card names ${holiday}`);
}
assert.ok(
  bodyOf('days-off-and-hours').includes('360-day appointment') && bodyOf('days-off-and-hours').includes('five-day break'),
  'the days off card states the 360-day appointment and the five-day break'
);
assert.ok(
  bodyOf('days-off-and-hours').includes('does not promise a CCA a day off each week'),
  'the days off card is honest that no weekly day off is guaranteed'
);
assert.ok(
  bodyOf('your-steward').includes('Stewards represent CCAs too'),
  'the steward card says stewards represent CCAs'
);
assert.ok(
  bodyOf('your-steward').includes('within 14 days'),
  'the steward card carries the 14-day grievance clock'
);
assert.ok(
  bodyOf('overtime-lists').includes('CCAs are not on it'),
  'the overtime card says CCAs are not on the OTDL'
);

// Every card carries words AND documents: plain words first,
// the document underneath, never one without the other.
for (const c of NEW_CARRIER_CARDS) {
  assert.ok(c.body.length >= 2, `card ${c.id} carries its plain words`);
  assert.ok(c.links.length >= 1, `card ${c.id} carries its document`);
}

/* ---- The visibility switch point ------------------------------- */

// Test behavior (.121): everyone sees the shelf, whatever the
// profile says or fails to say. At main promotion this block is
// rewritten with the function: only payTable === 'cca' passes.
assert.equal(shouldShowNewCarrierShelf(null), true, 'no profile: the shelf shows (test .121)');
assert.equal(shouldShowNewCarrierShelf(undefined), true, 'missing profile: the shelf shows (test .121)');
assert.equal(shouldShowNewCarrierShelf({}), true, 'blank profile: the shelf shows (test .121)');
assert.equal(shouldShowNewCarrierShelf({ payTable: 'cca' }), true, 'a CCA sees the shelf');
assert.equal(shouldShowNewCarrierShelf({ payTable: 'table1' }), true, 'a Table 1 regular sees the shelf in test (.121)');
assert.equal(shouldShowNewCarrierShelf({ payTable: 'table2' }), true, 'a Table 2 regular sees the shelf in test (.121)');

{
  const dataSource = read('src/utils/resourceShelf.js');
  const helper = span(dataSource, '// THE switch point', 'export const NEW_CARRIER_CARDS');
  assert.ok(helper.includes("payTable === 'cca'"), 'the switch point records the promotion gate in its comment');
  assert.ok(helper.includes('return true'), 'the switch point ships open in test');
}

/* ---- Wiring, by source read ------------------------------------ */

const shelf = read('src/components/shared/NewCarrierShelf.jsx');
assert.ok(shelf.includes("from '../../utils/resourceShelf'"), 'the new shelf renders the pinned data module');
assert.ok(shelf.includes('NEW_CARRIER_CARDS'), 'the new shelf renders the pinned cards');
assert.ok(shelf.includes('href={resourceLinkHref(link)}'), 'new shelf rows open through the pinned href helper (page anchors ride along)');
assert.ok(shelf.includes('target="_blank"'), 'new shelf links open in the device browser');
assert.ok(shelf.includes('rel="noopener noreferrer"'), 'new shelf links carry the safe rel');
assert.ok(shelf.includes('New carrier resources'), 'the new shelf names itself New carrier resources');
assert.equal(shelf.includes('nalc.org'), false, 'no URL is hardcoded in the component; URLs live in the data module only');

const messages = read('src/components/screens/MessagesScreen.jsx');
assert.ok(messages.includes("import NewCarrierShelf from '../shared/NewCarrierShelf'"), 'Texts imports the new shelf');
assert.ok(messages.includes("shouldShowNewCarrierShelf"), 'Texts asks the one switch point about the new shelf');
assert.ok(messages.includes('loadSetupProfile(user)'), 'Texts hands the helper the setup profile (the one that carries payTable)');
assert.ok(messages.includes('showNewCarrierResources'), 'Texts holds the new shelf view state');
assert.ok(messages.includes('<NewCarrierShelf onBack={() => setShowNewCarrierResources(false)} />'), 'Texts renders the new shelf as its own view');
const pinned = span(messages, '>Pinned<', 'Your office');
assert.ok(pinned.includes('New carrier resources'), 'the New carrier resources row sits in the Pinned section');
assert.ok(pinned.includes('setShowNewCarrierResources(true)'), 'the pinned row opens the new shelf');
assert.ok(pinned.includes('shouldShowNewCarrierShelf(loadSetupProfile(user))'), 'the pinned row is gated by the switch point');
assert.ok(
  pinned.indexOf('Carrier resources') < pinned.indexOf('New carrier resources'),
  'Carrier resources stays above New carrier resources'
);

/* ---- The existing shelf is untouched ---------------------------- */

assert.deepEqual(
  RESOURCE_SITUATIONS.map((s) => s.label),
  ['My 3996 was denied', 'I\u2019m being inspected', 'Management changed my clock rings', 'Overtime questions'],
  'the Carrier resources situations are unchanged (.121)'
);
assert.deepEqual(
  RESOURCE_DOCUMENTS.map((d) => d.label),
  ['National Agreement', '2025 JCAM', 'Handbook M-39', 'Handbook M-41'],
  'the Carrier resources document shelf is unchanged (.121)'
);
assert.equal(allResourceUrls().length, 13, 'the Carrier resources link count is unchanged (.121)');

/* ---- What's New -------------------------------------------------- */

assert.equal(RELEASES[0].id, '2026.12.122', "What's New entry for the current build is on top");
const own121 = RELEASES.find((r) => r.id === '2026.12.121');
assert.ok(own121, "What's New lost the .121 entry");
assert.ok(
  own121.bullets.some((b) => b.includes('New carrier resources')),
  "What's New .121 names the new shelf"
);
assert.ok(
  own121.bullets.some((b) => b.includes('Carrier resources is unchanged')),
  "What's New .121 says Carrier resources is unchanged"
);

console.log('new-carrier-shelf ok:', NEW_CARRIER_CARDS.length, 'cards,', allNewCarrierUrls().length, 'links, all verified');
