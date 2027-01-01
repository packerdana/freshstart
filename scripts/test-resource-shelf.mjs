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
 *     Article 8 Q&A link (M-02011; the MRS update page in
 *     .112–.115, the document itself from .116, ruling 12).
 *  6. Links opened in the device browser in .112–.122:
 *     target="_blank" anchors with rel="noopener noreferrer".
 *     Build .123 replaces that mechanism (ruling 13); the pins
 *     below hold the viewer, and this line stays as the record
 *     of what the anchors were.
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
 * 11. Build .116 (Dec 31, 2026, Dana's word) CORRECTS ruling 9's
 *     finding: the handbooks were on NALC's USPS handbooks page
 *     all along, inside a collapsed expandable section the
 *     page-text read never exposed. Dana found them himself; a
 *     live browser check read both genuine documents (M-39, 174
 *     pages; M-41, 128 pages; both June 2019). Both are restored
 *     at the addresses that page uses, in the verified table
 *     below. The OLD survey addresses stay in REMOVED: they are
 *     dead and must never come back. M-39 returns to the clock
 *     rings card WITH its page anchor (EXPECTED_PAGES).
 * 12. Build .116 (Dec 31, 2026, Dana's word, his live
 *     complaint): the M-02011 link pointed at NALC's MRS update
 *     page, a news page where the document does not appear at
 *     all; an in-app click-through verified the hunt that
 *     followed (into the 300+ page MRS index, find the entry by
 *     hand). The link now points at the document itself, the
 *     direct PDF the MRS index uses, in both places it lives
 *     (the Overtime questions card and the Paycheck card foot,
 *     which share ARTICLE_8_QA_URL). The MRS update address
 *     joins REMOVED, pinned absent for both spots, and the
 *     card's subtitle now says the link opens the document.
 * 13. Build .123 (Jan 1, 2027, checklist item 143, Dana's phone
 *     check of the new carrier shelf): the device-browser way
 *     out STRANDED him. The app is a standalone PWA (manifest
 *     display "standalone"; no native wrapper, no Capacitor in
 *     the repo), and a target="_blank" tap there hands the
 *     document to a chromeless view with no close and no back;
 *     he had to restart the app to get back. Every shelf link —
 *     both shelves and the Paycheck card's Article 8 link — now
 *     opens in the app's own document viewer (shared/
 *     DocumentViewer.jsx): a full-screen overlay the app renders,
 *     the document framed underneath from NALC's or USPS's own
 *     site (the app still keeps no copies), and a header whose X
 *     is app chrome, present in every shell, closing back to the
 *     shelf that never unmounted. Every destination was checked
 *     for framing bans during the build: no X-Frame-Options and
 *     no frame-blocking CSP on either NALC page or any PDF.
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
  m39: 'https://assets.cms.nalc.org/workplace-issues/resources/body/M-39-Management-of-Delivery-Services-June-2019.pdf',
  m41: 'https://assets.cms.nalc.org/workplace-issues/resources/body/M-41-City-Delivery-Carriers-Duties-and-Responsibilities-June-2019.pdf',
  article8Qa: 'https://s3.us-east-1.amazonaws.com/mseries.nalc.org/M02011.pdf',
  handbooksHub: 'https://nalc.org/workplace-issues/resources/usps-handbooks-and-manuals',
};

assert.deepEqual(RESOURCE_URLS, VERIFIED, 'every shelf URL matches the verified set verbatim');
assert.equal(ARTICLE_8_QA_URL, VERIFIED.article8Qa, 'the Article 8 link is the M-02011 document itself (.116)');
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

/* ---- Removed: the dead handbooks (.114), the Daily Log (.115),
        the MRS update landing page (.116) ----------------------- */

// The M-39 and M-41 addresses from the .112 survey list answer
// Access Denied (found in .113, verified again for .114). Dana
// ruled: drop the entries rather than ship links that fail.
// .116 restored both handbooks at the addresses NALC's
// handbooks page actually uses (ruling 11), but the OLD survey
// addresses stay dead and stay pinned absent here: they must
// never come back. The Daily Log address is a different
// removal: the link worked, but Dana ruled the form itself off
// the shelf in .115 (a bad copy of what RouteWise already
// records). The MRS update address (.116, ruling 12) is the
// third kind: a live page, but the wrong landing — the Article
// 8 link now opens the document itself, and this pin holds the
// news page's absence for both link spots (the flattened list
// covers the card; the Paycheck card is pinned below against
// ARTICLE_8_QA_URL and its own source). These pins hold all
// four absences, in the flattened link list and in the data
// module's own source, so none of them can come back without
// failing here.
const REMOVED = [
  'https://assets.cms.nalc.org/workplace-issues/resources/2019-06-M-39-Management-of-Delivery-Services.pdf',
  'https://assets.cms.nalc.org/workplace-issues/resources/2019-06-M-41-City-Delivery-Carriers-Duties-and-Responsibilities.pdf',
  'https://assets.cms.nalc.org/workplace-issues/city-delivery/body/Letter-Carriers-Daily-Log-5-28-14-Fillable.pdf',
  'https://nalc.org/news/nalc-updates/mrs-update',
];
{
  const used = allResourceUrls();
  const shelfSource = read('src/utils/resourceShelf.js');
  for (const u of REMOVED) {
    assert.ok(!used.includes(u), `a removed URL is back on the shelf: ${u}`);
    assert.ok(!shelfSource.includes(u), `a removed URL is back in the data module: ${u}`);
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
  [VERIFIED.resourceGuide, VERIFIED.m39],
  'the clock rings card links the Resource Guide and M-39 (M-39 restored in .116)'
);
assert.deepEqual(
  urlsOf(byId['overtime-questions']),
  [VERIFIED.article8Qa, VERIFIED.handbooksHub],
  'the overtime card links the M-02011 document itself and the handbooks hub (F-401)'
);
{
  const m02011 = byId['overtime-questions'].links[0];
  assert.equal(m02011.label, 'Article 8 questions and answers (M-02011)', 'the M-02011 label is unchanged (.116)');
  assert.equal(m02011.detail, 'Opens the document (PDF)', 'the M-02011 subtitle says the link opens the document (.116)');
}

assert.deepEqual(
  RESOURCE_DOCUMENTS.map((d) => [d.label, d.url]),
  [
    ['National Agreement', VERIFIED.nationalAgreement],
    ['2025 JCAM', VERIFIED.jcam],
    ['Handbook M-39', VERIFIED.m39],
    ['Handbook M-41', VERIFIED.m41],
  ],
  'the document shelf: Agreement, JCAM, M-39, M-41 (handbooks restored in .116)'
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
//  - Clock rings / M-39 p37 (.116): section 126.42, under 126.4
//    "Report of Late Leaving and Returning" (section 126, "Office
//    Work While Carrier Is on Route"), the handbook's clock ring
//    rule: "Assure that all clock rings are accurate because
//    their carrier report could be selected as a basis for
//    completing the PS Form 1840-B, Carrier Time Card Analysis."
//    M-39 carries no timekeeping chapter (that is F-21/ELM
//    ground); 126.42 is the one passage in the handbook that
//    governs clock rings, read off the document itself.
// Everything else is deliberately unanchored: the PET guide's
// governing material (Introduction, Grievance Advice) is its
// opening pages; the Guide carries no identifiable
// count-and-inspection chapter for the inspection card's copy
// of its link; the Daily Log rode the inspection card
// unanchored until .115 removed it (pinned in REMOVED above);
// the handbooks hub is HTML; the document shelf is whole
// documents by design.
const EXPECTED_PAGES = {
  'form-3996-denied|2025 JCAM': 378,
  'form-3996-denied|Letter Carrier Resource Guide': 86,
  'being-inspected|City Delivery Route Inspections': 32,
  'clock-rings-changed|Letter Carrier Resource Guide': 36,
  'clock-rings-changed|Handbook M-39': 37,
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
assert.ok(shelf.includes("import DocumentViewer from './DocumentViewer'"), 'the shelf opens documents in the in-app viewer (.123)');
assert.ok(shelf.includes('onOpen={setOpenLink}'), 'shelf rows hand their link to the viewer (.123)');
assert.ok(shelf.includes('<DocumentViewer link={openLink} onClose={() => setOpenLink(null)} />'), 'the viewer renders over the shelf, and its X closes back to it (.123)');
assert.equal(shelf.includes('target="_blank"'), false, 'no shelf link hands navigation to the shell anymore (.123: the _blank view stranded the carrier)');
assert.ok(shelf.includes('Carrier resources'), 'the shelf names itself Carrier resources');
assert.ok(shelf.includes('The documents themselves'), 'the shelf carries the document shelf heading');
assert.equal(shelf.includes('nalc.org'), false, 'no URL is hardcoded in the component; URLs live in the data module only');

// The viewer itself (.123): the document framed under an app
// header whose X always closes back. The href runs through the
// pinned helper, so page anchors ride into the frame.
const viewer = read('src/components/shared/DocumentViewer.jsx');
assert.ok(viewer.includes('resourceLinkHref(link)'), 'the viewer opens the pinned href (page anchors ride along)');
assert.ok(viewer.includes('<iframe'), 'the viewer frames the document from its own site');
assert.ok(viewer.includes('aria-label="Close document"'), 'the viewer header carries the labeled X close control');
assert.ok(viewer.includes('onClick={onClose}'), 'the X closes the viewer');
assert.ok(viewer.includes('fixed inset-0'), 'the viewer covers the app, and the shelf stays mounted underneath it');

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
assert.ok(stats.includes("import DocumentViewer from '../shared/DocumentViewer'"), 'the pay view opens the document in the in-app viewer (.123)');
const paycheckCard = span(stats, '>Paycheck<', '{showAddMissedDay');
assert.ok(paycheckCard.includes('Article 8 questions and answers'), 'the Paycheck link names the Article 8 Q&A');
assert.ok(paycheckCard.includes('setShowArticle8Doc(true)'), 'the Paycheck tap opens the in-app viewer (.123)');
assert.ok(paycheckCard.includes('url: ARTICLE_8_QA_URL'), 'the Paycheck viewer opens the one Article 8 document');
assert.equal(paycheckCard.includes('target="_blank"'), false, 'the Paycheck link no longer hands navigation to the shell (.123)');
assert.equal(stats.split('ARTICLE_8_QA_URL').length - 1, 2, 'exactly one Article 8 link on the pay view (import + the viewer link)');
assert.equal(stats.includes('mrs-update'), false, 'the MRS update page is gone from the pay view too (.116: the link opens the document itself)');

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

assert.equal(RELEASES[0].id, '2026.12.124', "What's New entry for the current build is on top");
assert.ok(RELEASES.find((r) => r.id === '2026.12.116').bullets.some((b) => b.includes('Handbook M-39 and Handbook M-41 are back')), "What's New lost the .116 handbooks-restored bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.116').bullets.some((b) => b.includes('now open the document itself')), "What's New lost the .116 Article 8 direct-document bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.115').bullets.some((b) => b.includes('Counted by hand')), "What's New lost the counted-by-hand bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.115').bullets.some((b) => b.includes('Daily Log link is gone')), "What's New lost the Daily Log removal bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.114').bullets.some((b) => b.includes('Handbook M-39 and Handbook M-41')), "What's New lost the .114 removed-handbooks bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.114').bullets.some((b) => b.includes('Everything else in Carrier resources is unchanged')), "What's New lost the .114 shelf-unchanged bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.113').bullets.some((b) => b.includes('PET guide')), "What's New lost the .113 fixed-documents bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.112').bullets.some((b) => b.includes('Carrier resources')), "What's New lost the .112 Carrier resources bullet");

console.log('resource-shelf ok:', RESOURCE_SITUATIONS.length, 'situations,', allResourceUrls().length, 'links, all verified');
