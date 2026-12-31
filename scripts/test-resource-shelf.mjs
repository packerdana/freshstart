import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARTICLE_8_QA_URL,
  HANDBOOKS_HUB_URL,
  RESOURCE_DOCUMENTS,
  RESOURCE_SITUATIONS,
  RESOURCE_URLS,
  allResourceUrls,
  resourceLinkHref,
} from '../src/utils/resourceShelf.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * Carrier resources: the App Help resource shelf (build .112,
 * checklist item 130; team idea from the NALC website review,
 * Dec 31, 2026, Dana's build word the same day).
 *
 * The rulings these pins hold:
 *  1. One screen inside App Help (the Texts tab), reached from a
 *     "Carrier resources" row pinned under App Help, holding
 *     situation cards labeled the way a carrier thinks at 7 AM:
 *     "My 3996 was denied", "I'm being inspected", "Management
 *     changed my clock rings", "Overtime questions" — plus a
 *     plain document shelf (National Agreement, 2025 JCAM,
 *     M-39, M-41).
 *  2. Every link is one of the URLs verified Dec 31, 2026 and
 *     listed in checklist item 130, used verbatim. A typo or a
 *     swapped link fails here, not on a carrier's phone.
 *  3. Links only: the app never copies, mirrors, or hosts a
 *     document (no PDF or text asset of one is bundled), and the
 *     shelf gives no contract advice of its own beyond the 3996
 *     card's doctrine wording.
 *  4. The blank 3996 is not linked (NALC hosts no blank forms
 *     and no stable USPS form URL exists in the repo's sources);
 *     the card says so in words. F-401 rides the handbooks hub.
 *  5. ONE link off the pay view: the Paycheck card carries the
 *     Article 8 Q&A link (M-02011, the MRS update page).
 *  6. Links open in the device browser: target="_blank" anchors
 *     with rel="noopener noreferrer" (the app is a web app and
 *     has no other external-link mechanism; see the build note).
 *  7. Build .113 (Dec 31, 2026, Dana's word after a click-test):
 *     the three inspection URLs the .112 survey supplied were
 *     never live (Access Denied from NALC's asset server). They
 *     are replaced with the addresses on NALC's own City Delivery
 *     resources page, each verified opening the real document;
 *     the replacements are pinned verbatim below.
 *  8. Build .113: a link to a PDF may carry a page anchor that
 *     lands on the governing section instead of page 1. The
 *     anchors are pinned in EXPECTED_PAGES (PDF pagination, read
 *     off the documents themselves). Links not in the table carry
 *     no anchor, and the document shelf never does.
 *  9. Build .114 (Dec 31, 2026, Dana's ruling): the M-39 and
 *     M-41 addresses from the same survey list also answer Access
 *     Denied, and no current replacement could be verified on
 *     nalc.org. Both entries are dropped rather than shipped
 *     dead, and the pins below assert their absence (REMOVED),
 *     so they cannot silently come back.
 * 10. Build .115 (Dec 31, 2026, Dana's ruling): the Daily Log
 *     link comes off the I'm being inspected card. The form is,
 *     in Dana's words, a bad copy of what RouteWise already
 *     records; the card keeps the inspections guide, the PET
 *     guide, and the Resource Guide. The log's address joins
 *     REMOVED below, pinned absent the same way.
 *
 * Pins: the data replayed against the verified URL set; the
 * wiring by source read (shelf component, Texts inbox entry and
 * view, Paycheck card link); the no-bundled-documents walk.
 * Whether it feels right on the phone is Dana's check.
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

/* ---- The verified URL set (checklist item 130, Dec 31, 2026) - */

const VERIFIED = {
  nationalAgreement: 'https://assets.cms.nalc.org/workplace-issues/resources/2023-2026-National-Agreement.pdf',
  jcam: 'https://assets.cms.nalc.org/workplace-issues/body/2025-JCAM.pdf',
  resourceGuide: 'https://nalc.org/news/nalc-updates/body/2023-Letter-Carrier-Resource-Guide-3-14-23-Final.pdf',
  routeInspections: 'https://assets.cms.nalc.org/workplace-issues/city-delivery/body/2018-NALC-Guide-to-Route-Inspections-1.pdf',
  pet: 'https://assets.cms.nalc.org/workplace-issues/city-delivery/body/PET-Guide-Final-03202017.pdf',
  mrsUpdate: 'https://nalc.org/news/nalc-updates/mrs-update',
  handbooksHub: 'https://nalc.org/workplace-issues/resources/usps-handbooks-and-manuals',
};

assert.deepEqual(RESOURCE_URLS, VERIFIED, 'every shelf URL matches the verified set verbatim');
assert.equal(ARTICLE_8_QA_URL, VERIFIED.mrsUpdate, 'the Article 8 link is the MRS update page');
assert.equal(HANDBOOKS_HUB_URL, VERIFIED.handbooksHub, 'the F-401 link rides the handbooks hub');

// Every URL the shelf can send a carrier to is in the verified
// set, and every verified URL is used at least once.
{
  const verifiedSet = new Set(Object.values(VERIFIED));
  const used = allResourceUrls();
  assert.ok(used.length > 0, 'the shelf links somewhere');
  for (const u of used) assert.ok(verifiedSet.has(u), `no unverified URL on the shelf: ${u}`);
  for (const u of verifiedSet) assert.ok(used.includes(u), `every verified URL is used: ${u}`);
}

/* ---- Removed: the dead handbooks (.114), the Daily Log (.115) - */

// The M-39 and M-41 addresses from the .112 survey list answer
// Access Denied (found in .113, verified again for .114), and no
// replacement could be verified on nalc.org. Dana ruled: drop
// the entries rather than ship links that fail. The Daily Log
// address is a different removal: the link worked, but Dana
// ruled the form itself off the shelf in .115 (a bad copy of
// what RouteWise already records). These pins hold all three
// absences, in the flattened link list and in the data
// module's own source, so none of them can come back without
// failing here.
const REMOVED = [
  'https://assets.cms.nalc.org/workplace-issues/resources/2019-06-M-39-Management-of-Delivery-Services.pdf',
  'https://assets.cms.nalc.org/workplace-issues/resources/2019-06-M-41-City-Delivery-Carriers-Duties-and-Responsibilities.pdf',
  'https://assets.cms.nalc.org/workplace-issues/city-delivery/body/Letter-Carriers-Daily-Log-5-28-14-Fillable.pdf',
];
{
  const used = allResourceUrls();
  const shelfSource = read('src/utils/resourceShelf.js');
  for (const u of REMOVED) {
    assert.ok(!used.includes(u), `a removed dead URL is back on the shelf: ${u}`);
    assert.ok(!shelfSource.includes(u), `a removed dead URL is back in the data module: ${u}`);
  }
}

/* ---- The situation cards ------------------------------------- */

assert.deepEqual(
  RESOURCE_SITUATIONS.map((s) => s.label),
  ['My 3996 was denied', 'I\u2019m being inspected', 'Management changed my clock rings', 'Overtime questions'],
  'the four situation labels, in order'
);

const byId = Object.fromEntries(RESOURCE_SITUATIONS.map((s) => [s.id, s]));
const urlsOf = (s) => s.links.map((l) => l.url);

assert.deepEqual(
  urlsOf(byId['form-3996-denied']),
  [VERIFIED.jcam, VERIFIED.resourceGuide],
  'the 3996 card links the JCAM and the Resource Guide'
);
assert.ok(
  byId['form-3996-denied'].doctrine.includes('File it daily')
    && byId['form-3996-denied'].doctrine.includes('Keep your copies')
    && byId['form-3996-denied'].doctrine.includes('approves or denies on the form itself')
    && byId['form-3996-denied'].doctrine.includes('Obey now, grieve later'),
  'the 3996 card carries the doctrine in plain words'
);
assert.ok(
  byId['form-3996-denied'].note.includes('Postal Service form'),
  'the 3996 card says the blank form is a Postal Service form (no invented form link)'
);
assert.deepEqual(
  urlsOf(byId['being-inspected']),
  [VERIFIED.routeInspections, VERIFIED.pet, VERIFIED.resourceGuide],
  'the inspection card links the inspections guide, PET, and the Resource Guide (Daily Log removed in .115)'
);
assert.deepEqual(
  urlsOf(byId['clock-rings-changed']),
  [VERIFIED.resourceGuide],
  'the clock rings card links the Resource Guide alone (M-39 dropped in .114)'
);
assert.deepEqual(
  urlsOf(byId['overtime-questions']),
  [VERIFIED.mrsUpdate, VERIFIED.handbooksHub],
  'the overtime card links the MRS update page and the handbooks hub (F-401)'
);

assert.deepEqual(
  RESOURCE_DOCUMENTS.map((d) => [d.label, d.url]),
  [
    ['National Agreement', VERIFIED.nationalAgreement],
    ['2025 JCAM', VERIFIED.jcam],
  ],
  'the document shelf: Agreement, JCAM (M-39 and M-41 dropped in .114)'
);

/* ---- Page anchors (.113): land on the governing section ------ */

// PDF page numbers (the document's own pagination, not the
// printed page numbers), read off the documents Dec 31, 2026:
//  - 3996 / JCAM p378: Article 41.3.G, the Form 3996 disposition
//    provision and its discussion (printed page 41-26).
//  - 3996 / Resource Guide p86: the chapter "DOIS Projections,
//    PS Form 3996, and PS Form 1571" opens there.
//  - Inspected / Route Inspections p32: "Section 3 - During Week
//    of Count and Inspection" opens there.
//  - Clock rings / Resource Guide p36: the chapter "Timekeeping
//    and Virtual Timecard" opens there.
// Everything else is deliberately unanchored: the PET guide's
// governing material (Introduction, Grievance Advice) is its
// opening pages; the Guide carries no identifiable
// count-and-inspection chapter for the inspection card's copy
// of its link; M-39 rode the clock rings card in .112/.113 and
// was dropped in .114 (its address answers Access Denied;
// Dana's ruling, pinned in REMOVED above); the Daily Log rode
// the inspection card unanchored until .115 removed it (same
// REMOVED pin); the MRS page and the handbooks hub are HTML;
// the document shelf is whole documents by design.
const EXPECTED_PAGES = {
  'form-3996-denied|2025 JCAM': 378,
  'form-3996-denied|Letter Carrier Resource Guide': 86,
  'being-inspected|City Delivery Route Inspections': 32,
  'clock-rings-changed|Letter Carrier Resource Guide': 36,
};

for (const s of RESOURCE_SITUATIONS) {
  for (const l of s.links) {
    const key = `${s.id}|${l.label}`;
    const expected = EXPECTED_PAGES[key];
    if (expected === undefined) {
      assert.equal(l.page, undefined, `no page anchor on ${key}`);
      assert.equal(resourceLinkHref(l), l.url, `unanchored link opens the plain URL: ${key}`);
    } else {
      assert.equal(l.page, expected, `page anchor on ${key}`);
      assert.equal(resourceLinkHref(l), `${l.url}#page=${expected}`, `anchored link opens at its page: ${key}`);
    }
  }
}
for (const d of RESOURCE_DOCUMENTS) {
  assert.equal(d.page, undefined, `the document shelf carries no page anchors: ${d.label}`);
  assert.equal(resourceLinkHref(d), d.url, `document shelf link opens the plain URL: ${d.label}`);
}

/* ---- Wiring, by source read ---------------------------------- */

const shelf = read('src/components/shared/ResourceShelf.jsx');
assert.ok(shelf.includes("from '../../utils/resourceShelf'"), 'the shelf renders the pinned data module');
assert.ok(shelf.includes('href={resourceLinkHref(link)}'), 'shelf rows open through the pinned href helper (page anchors ride along)');
assert.ok(shelf.includes('target="_blank"'), 'shelf links open in the device browser');
assert.ok(shelf.includes('rel="noopener noreferrer"'), 'shelf links carry the safe rel');
assert.ok(shelf.includes('Carrier resources'), 'the shelf names itself Carrier resources');
assert.ok(shelf.includes('The documents themselves'), 'the shelf carries the document shelf heading');
assert.equal(shelf.includes('nalc.org'), false, 'no URL is hardcoded in the component; URLs live in the data module only');

const messages = read('src/components/screens/MessagesScreen.jsx');
assert.ok(messages.includes("import ResourceShelf from '../shared/ResourceShelf'"), 'Texts imports the shelf');
assert.ok(messages.includes('showResources'), 'Texts holds the shelf view state');
assert.ok(messages.includes('<ResourceShelf onBack={() => setShowResources(false)} />'), 'Texts renders the shelf as its own view');
const pinned = span(messages, '>Pinned<', 'Your office');
assert.ok(pinned.includes('Carrier resources'), 'the Carrier resources row sits in the Pinned section, under App Help');
assert.ok(pinned.includes('setShowResources(true)'), 'the pinned row opens the shelf');
assert.ok(pinned.indexOf('App Help') < pinned.indexOf('Carrier resources'), 'App Help stays above Carrier resources');

const stats = read('src/components/screens/StatsScreen.jsx');
assert.ok(stats.includes("import { ARTICLE_8_QA_URL } from '../../utils/resourceShelf'"), 'the pay view imports the one Article 8 URL');
const paycheckCard = span(stats, '>Paycheck<', '{showAddMissedDay');
assert.ok(paycheckCard.includes('href={ARTICLE_8_QA_URL}'), 'the Paycheck card carries the Article 8 link');
assert.ok(paycheckCard.includes('Article 8 questions and answers'), 'the Paycheck link names the Article 8 Q&A');
assert.ok(paycheckCard.includes('target="_blank"'), 'the Paycheck link opens in the device browser');
assert.equal(stats.split('ARTICLE_8_QA_URL').length - 1, 2, 'exactly one Article 8 link on the pay view (import + the one anchor)');

/* ---- Links only: nothing is bundled --------------------------- */

{
  const bundled = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.pdf$/i.test(name)) bundled.push(p);
    }
  };
  walk(join(root, 'src'));
  walk(join(root, 'public'));
  assert.deepEqual(bundled, [], 'no document is bundled into the app; the shelf links out only');
  assert.equal(existsSync(join(root, 'src/utils/resourceShelf.js')), true, 'the shelf data module exists');
}

/* ---- What's New ----------------------------------------------- */

assert.equal(RELEASES[0].id, '2026.12.115', "What's New entry for the current build is on top");
assert.ok(RELEASES[0].bullets.some((b) => b.includes('Counted by hand')), "What's New lost the counted-by-hand bullet");
assert.ok(RELEASES[0].bullets.some((b) => b.includes('Daily Log link is gone')), "What's New lost the Daily Log removal bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.114').bullets.some((b) => b.includes('Handbook M-39 and Handbook M-41')), "What's New lost the .114 removed-handbooks bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.114').bullets.some((b) => b.includes('Everything else in Carrier resources is unchanged')), "What's New lost the .114 shelf-unchanged bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.113').bullets.some((b) => b.includes('PET guide')), "What's New lost the .113 fixed-documents bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.112').bullets.some((b) => b.includes('Carrier resources')), "What's New lost the .112 Carrier resources bullet");

console.log('resource-shelf ok:', RESOURCE_SITUATIONS.length, 'situations,', allResourceUrls().length, 'links, all verified');
