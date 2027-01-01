import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARTICLE_8_QA_URL,
  HANDBOOKS_HUB_URL,
  NEW_CARRIER_CARDS,
  NEW_CARRIER_URLS,
  RESOURCE_DOCUMENTS,
  RESOURCE_SITUATIONS,
  RESOURCE_URLS,
  documentInitialPage,
  documentRenderMode,
  resourceLinkHref,
} from '../src/utils/resourceShelf.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * The in-app PDF reader (build .124, checklist item 144; Dana's
 * phone check of .123, Jan 1, 2027).
 *
 * The ruling this build carries: a shelf PDF renders in the
 * app's OWN reader (pdf.js, shared/PdfReader.jsx) inside the
 * .123 document viewer, because the browser's PDF plugin cannot
 * be trusted to exist — Microsoft Edge on Android refuses to
 * display a PDF in a frame at all ("PDF reader has been disabled
 * in Microsoft Edge", with a Download button) and Edge on
 * Android has NO PDF setting anywhere (Dana scrolled its full
 * Site settings, Permissions and Content lists, on camera; the
 * toggle the error page names exists only on desktop Edge).
 *
 * The routing table these pins hold (documentRenderMode in the
 * data module decides; the viewer obeys):
 *  - READER: every shelf PDF whose host lets the app fetch it.
 *    All assets.cms.nalc.org PDFs send Access-Control-Allow-
 *    Origin: * (verified Jan 1, 2027), and the Resource Guide's
 *    nalc.org address redirects to that host: the National
 *    Agreement, the 2025 JCAM, the Resource Guide, the route
 *    inspections guide, the PET guide, M-39, M-41.
 *  - IFRAME (the .123 behavior): the web pages — Resources for
 *    new members, CCA contractual issues, the USPS handbooks
 *    hub — and ONE PDF, the Article 8 Q&A (M-02011). Its MRS S3
 *    host sends NO CORS header in any address form (checked
 *    Jan 1, 2027: s3.us-east-1.amazonaws.com, s3.amazonaws.com,
 *    mseries.nalc.org), and NALC's own MRS page and Article 8
 *    news release link that same S3 address, so no CORS-open
 *    copy of the genuine document (the 2023-2026 Article 8 Q&A,
 *    cover letter dated July 10, 2025) exists to swap in. That
 *    link keeps the frame. If the bucket ever sends the header,
 *    the exception comes out of documentRenderMode and this pin
 *    changes with it.
 *  - FALLBACK: if the reader's fetch or first render fails, the
 *    viewer falls back to the iframe for that document (pinned
 *    by source read below), so a carrier never gets a dead
 *    screen.
 *  - ANCHORS: a link's page anchor reaches the reader as its
 *    opening page (documentInitialPage), and the reader renders
 *    that page first and scrolls to it (pinned by source read).
 *
 * Pins: the routing replayed over every link on both shelves
 * plus the handbooks hub; the anchor parsing; the viewer and
 * reader wiring by source read. Whether pages draw crisply on
 * the phone is Dana's check.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

/* ---- The routing table ---------------------------------------- */

const READER_URLS = new Set([
  RESOURCE_URLS.nationalAgreement,
  RESOURCE_URLS.jcam,
  RESOURCE_URLS.resourceGuide,
  RESOURCE_URLS.routeInspections,
  RESOURCE_URLS.pet,
  RESOURCE_URLS.m39,
  RESOURCE_URLS.m41,
]);
const WEB_URLS = new Set([
  HANDBOOKS_HUB_URL,
  NEW_CARRIER_URLS.newMembers,
  NEW_CARRIER_URLS.ccaContractualIssues,
  ARTICLE_8_QA_URL,
]);

// Every link on both shelves routes the way the table says, and
// the table covers every URL the shelves can open.
{
  const seen = new Set();
  const check = (link) => {
    seen.add(link.url);
    const expected = READER_URLS.has(link.url)
      ? 'pdf'
      : WEB_URLS.has(link.url)
        ? 'web'
        : null;
    assert.ok(expected, `a shelf URL is missing from the routing table: ${link.url}`);
    assert.equal(
      documentRenderMode(link),
      expected,
      `routing for ${link.label} (${link.url})`,
    );
  };
  for (const s of RESOURCE_SITUATIONS) for (const l of s.links) check(l);
  for (const d of RESOURCE_DOCUMENTS) check(d);
  for (const c of NEW_CARRIER_CARDS) for (const l of c.links) check(l);
  check({ label: 'Handbook F-401', url: HANDBOOKS_HUB_URL });
  for (const u of READER_URLS) assert.ok(seen.has(u), `reader URL still on a shelf: ${u}`);
  for (const u of WEB_URLS) assert.ok(seen.has(u), `web URL still on a shelf: ${u}`);
}

// The exception is exactly one document, and it is the genuine
// S3 address (.116), not a stand-in.
assert.equal(documentRenderMode({ url: ARTICLE_8_QA_URL }), 'web', 'the Article 8 Q&A keeps the iframe: its S3 host sends no CORS header (checked Jan 1, 2027)');
assert.equal(ARTICLE_8_QA_URL, 'https://s3.us-east-1.amazonaws.com/mseries.nalc.org/M02011.pdf', 'the Article 8 link is still the genuine M-02011 address (.116, unchanged in .124)');

// The mode follows the URL shape, not the shelf it came from:
// any other CORS-open PDF would route to the reader, and any
// non-PDF to the frame.
assert.equal(documentRenderMode({ url: 'https://assets.cms.nalc.org/some/other.pdf' }), 'pdf', 'a PDF URL routes to the reader');
assert.equal(documentRenderMode({ url: 'https://assets.cms.nalc.org/some/other.pdf?x=1' }), 'pdf', 'a PDF URL with a query string still routes to the reader');
assert.equal(documentRenderMode({ url: 'https://www.nalc.org/some/page' }), 'web', 'a web page routes to the iframe');
assert.equal(documentRenderMode({ url: '' }), 'web', 'an empty URL routes to the iframe');
assert.equal(documentRenderMode(null), 'web', 'no link routes to the iframe');

/* ---- The page anchor ------------------------------------------ */

assert.equal(documentInitialPage({ url: RESOURCE_URLS.jcam, page: 378 }), 378, 'the JCAM link opens the reader at page 378');
assert.equal(documentInitialPage({ url: RESOURCE_URLS.resourceGuide, page: 65 }), 65, 'the holidays link opens the reader at page 65');
assert.equal(documentInitialPage({ url: RESOURCE_URLS.pet }), 1, 'an unanchored PDF opens at page 1');
assert.equal(documentInitialPage({ url: `${RESOURCE_URLS.m39}#page=37` }), 37, 'a #page=N fragment on the URL parses to that page');
assert.equal(documentInitialPage({ url: RESOURCE_URLS.m39, page: 0 }), 1, 'a bogus page falls back to page 1');
assert.equal(documentInitialPage(null), 1, 'no link opens at page 1');
// The anchored href the iframe path uses and the reader's
// opening page agree: same anchor, two renderers.
{
  const link = { url: RESOURCE_URLS.resourceGuide, page: 86 };
  assert.equal(resourceLinkHref(link), `${RESOURCE_URLS.resourceGuide}#page=86`, 'the framed href carries the anchor');
  assert.equal(documentInitialPage(link), 86, 'the reader opens on the same page the frame would');
}

/* ---- Wiring, by source read ------------------------------------ */

const viewer = read('src/components/shared/DocumentViewer.jsx');
assert.ok(viewer.includes("import PdfReader from './PdfReader'"), 'the viewer renders PDFs with the in-app reader (.124)');
assert.ok(viewer.includes('documentRenderMode(link)'), 'the viewer asks the data module how to render (.124: the routing lives in one place)');
assert.ok(viewer.includes('documentInitialPage(link)'), 'the viewer hands the reader the link\u2019s page anchor');
assert.ok(viewer.includes('onFail={() => setFailedPdfUrl(link.url)}'), 'a reader failure marks that document as failed');
assert.ok(viewer.includes("failedPdfUrl !== link.url"), 'a failed document falls back to the iframe, per document, not for the session');
assert.ok(viewer.includes('<iframe'), 'the iframe rendering remains for web pages and the fallback');
assert.ok(viewer.includes('resourceLinkHref(link)'), 'the iframe still opens the pinned href (.123)');
assert.ok(viewer.includes('aria-label="Close document"'), 'the X close is unchanged (.123)');
assert.ok(viewer.includes('onClick={onClose}'), 'the X still closes the viewer');

const reader = read('src/components/shared/PdfReader.jsx');
assert.ok(reader.includes("from 'pdfjs-dist'"), 'the reader draws with pdf.js');
assert.ok(reader.includes('pdf.worker.min.mjs?url'), 'the pdf.js worker ships with the app bundle');
assert.ok(reader.includes('GlobalWorkerOptions.workerSrc'), 'the reader points pdf.js at its worker');
assert.ok(reader.includes('Loading document...'), 'the reader shows a plain loading state while the PDF loads');
assert.ok(reader.includes('IntersectionObserver'), 'pages render lazily as they approach the viewport');
assert.ok(reader.includes('rootMargin'), 'pages start rendering before they are on screen (preload margin)');
assert.ok(reader.includes('devicePixelRatio'), 'canvas resolution follows the screen\u2019s pixel ratio');
assert.ok(reader.includes('MAX_PIXEL_RATIO = 2'), 'canvas resolution is capped at 2x, so a 181-page document cannot burn memory');
assert.ok(reader.includes('<canvas'), 'pages draw on canvas, not through the browser PDF plugin');
assert.equal(reader.includes('<iframe'), false, 'the reader itself never frames the PDF (that is the failure being fixed)');
assert.ok(reader.includes('renderPage(target)'), 'the anchor page renders first');
assert.ok(reader.includes('scrollTop'), 'the reader scrolls straight to the anchor page on open');
assert.ok(reader.includes('onFail'), 'the reader reports failure so the viewer can fall back');

/* ---- What's New ------------------------------------------------- */

assert.equal(RELEASES[0].id, '2026.12.124', "What's New entry for the current build is on top");
assert.ok(
  RELEASES[0].bullets.some((b) => b.includes('own built-in reader')),
  "What's New lost the .124 in-app reader bullet",
);
assert.ok(
  RELEASES[0].bullets.some((b) => b.includes('M-02011')),
  "What's New lost the .124 Article 8 exception bullet",
);

console.log('document-viewer ok: PDFs route to the in-app reader; web pages and M-02011 keep the frame; anchors parse');
