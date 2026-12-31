// Carrier resources (build .112, checklist item 130; team idea
// from the NALC website review, Dec 31, 2026, Dana's build word
// the same day). Build .113 (Dec 31, 2026): the three inspection
// document URLs the .112 survey supplied were never live (NALC's
// asset server answered Access Denied); they are replaced with
// the addresses on NALC's own City Delivery resources page, each
// verified opening the real document. Links to a PDF may also
// carry a `page`: the link then opens at that page of the
// document, the governing section instead of page 1 (the page
// numbers were read off the documents themselves, PDF pagination,
// not the printed page numbers). The document shelf at the bottom
// stays unanchored by design: whole documents, named as documents.
// Build .114 (Dec 31, 2026): the Handbook M-39 and M-41 addresses
// from the same .112 survey list also answer Access Denied, and
// no current replacement could be verified on nalc.org (the USPS
// handbooks page does not list either handbook). Dana ruled:
// drop the two entries rather than ship links that fail. They
// are gone from the clock rings card and the document shelf
// below, and the pin script asserts their absence. Real clock
// rings help returns with the layered-cards build, on NALC's
// standalone false-editing-of-clock-rings guide; its verified
// address is recorded in checklist item 130, deliberately not
// added here.
// Build .116 (Dec 31, 2026) CORRECTS the .113/.114 finding
// above: the handbooks were on NALC's USPS handbooks page all
// along, inside a collapsed expandable section ("M-39, M-41,
// ELM, ASM, POM") that the page-text read never exposed. Dana
// found them himself; a live browser check followed both links
// and read the genuine documents (M-39, 174 pages, June 2019;
// M-41, 128 pages, June 2019). Dana's word: restore both. M-39
// returns to the clock rings card WITH its page anchor this
// time: PDF page 37, section 126.42, the handbook's rule that
// clock rings be accurate (read off the document itself). The
// old survey addresses stay pinned absent in the pin script;
// they must never come back. Build .116 also fixes the Article
// 8 link (Dana's live complaint, verified by an in-app
// click-through the same day): the M-02011 link pointed at
// NALC's MRS update page, a news page where the document does
// not appear at all, leaving the carrier to tap into the 300+
// page MRS index and hunt. It now points at the document
// itself, the direct PDF the MRS index uses, in both places
// the link lives (the Overtime questions card and the foot of
// the History Paycheck card).
// Build .115 (Dec 31, 2026): the Daily Log link comes off the
// I'm being inspected card, Dana's ruling the same day: the
// form is a bad copy of what RouteWise already records (the
// field-by-field mapping sits in checklist item 130's record:
// all but four of its fields are already in the day's record).
// The card keeps the inspections guide, the PET guide, and the
// Resource Guide; the pin script asserts the log's absence
// alongside the .114 removals.
//
// One shelf of links inside App Help (the Texts tab), sorted by
// the situation a carrier is in at 7 AM, not by document name.
// LINKS ONLY, by design: every URL below is NALC's or USPS's own
// public page, verified Dec 31, 2026. The app never copies,
// mirrors, or hosts any of these documents, and the shelf gives
// no contract advice of its own. The single exception is the
// 3996 card, which carries the standing doctrine in plain words
// (file daily, keep copies, the supervisor approves or denies on
// the form, obey now and grieve later) because that is the card's
// whole point; the documents behind it are NALC's.
//
// The blank 3996 itself is NOT linked: NALC hosts no blank PS
// forms, and no stable USPS form URL exists in this repo's
// sources, so the card says in words that the blank form is a
// Postal Service form instead of inventing a URL. Handbook F-401
// rides the USPS handbooks hub link for the same reason: the hub
// is the verified URL, and F-401 is on that page.

export const ARTICLE_8_QA_URL = 'https://s3.us-east-1.amazonaws.com/mseries.nalc.org/M02011.pdf';

export const HANDBOOKS_HUB_URL = 'https://nalc.org/workplace-issues/resources/usps-handbooks-and-manuals';

export const RESOURCE_URLS = {
  nationalAgreement: 'https://assets.cms.nalc.org/workplace-issues/resources/2023-2026-National-Agreement.pdf',
  jcam: 'https://assets.cms.nalc.org/workplace-issues/body/2025-JCAM.pdf',
  resourceGuide: 'https://nalc.org/news/nalc-updates/body/2023-Letter-Carrier-Resource-Guide-3-14-23-Final.pdf',
  routeInspections: 'https://assets.cms.nalc.org/workplace-issues/city-delivery/body/2018-NALC-Guide-to-Route-Inspections-1.pdf',
  pet: 'https://assets.cms.nalc.org/workplace-issues/city-delivery/body/PET-Guide-Final-03202017.pdf',
  m39: 'https://assets.cms.nalc.org/workplace-issues/resources/body/M-39-Management-of-Delivery-Services-June-2019.pdf',
  m41: 'https://assets.cms.nalc.org/workplace-issues/resources/body/M-41-City-Delivery-Carriers-Duties-and-Responsibilities-June-2019.pdf',
  article8Qa: ARTICLE_8_QA_URL,
  handbooksHub: HANDBOOKS_HUB_URL,
};

// The situation cards, in the order a morning brings them. Each
// link's label names the document the carrier lands on; `note`
// is shelf wording only (what the document is), never advice.
export const RESOURCE_SITUATIONS = [
  {
    id: 'form-3996-denied',
    label: 'My 3996 was denied',
    doctrine:
      'File it daily. Keep your copies. The supervisor approves or denies on the form itself. Obey now, grieve later.',
    note: 'The blank 3996 is a Postal Service form; NALC posts the guidance on your rights around it, not the form.',
    links: [
      { label: '2025 JCAM', detail: 'The joint manual that explains the Agreement', url: RESOURCE_URLS.jcam, page: 378 },
      { label: 'Letter Carrier Resource Guide', detail: 'NALC\u2019s own carrier handbook', url: RESOURCE_URLS.resourceGuide, page: 86 },
    ],
  },
  {
    id: 'being-inspected',
    label: 'I\u2019m being inspected',
    links: [
      { label: 'City Delivery Route Inspections', detail: 'NALC\u2019s guide to the inspection itself', url: RESOURCE_URLS.routeInspections, page: 32 },
      { label: 'PET', detail: 'The count and inspection tool, explained', url: RESOURCE_URLS.pet },
      { label: 'Letter Carrier Resource Guide', detail: 'Its count and inspection chapters', url: RESOURCE_URLS.resourceGuide },
    ],
  },
  {
    id: 'clock-rings-changed',
    label: 'Management changed my clock rings',
    links: [
      { label: 'Letter Carrier Resource Guide', detail: 'Its section on false editing of clock rings', url: RESOURCE_URLS.resourceGuide, page: 36 },
      { label: 'Handbook M-39', detail: 'Management\u2019s handbook, opened at its clock ring rule', url: RESOURCE_URLS.m39, page: 37 },
    ],
  },
  {
    id: 'overtime-questions',
    label: 'Overtime questions',
    links: [
      { label: 'Article 8 questions and answers (M-02011)', detail: 'Opens the document (PDF)', url: RESOURCE_URLS.article8Qa },
      { label: 'Handbook F-401', detail: 'Scheduling and premium pay, on the USPS handbooks page', url: RESOURCE_URLS.handbooksHub },
    ],
  },
];

// The plain document shelf under the situation cards: the same
// documents, named as documents, for a carrier who already knows
// which one they want.
export const RESOURCE_DOCUMENTS = [
  { label: 'National Agreement', detail: 'The 2023\u20132026 NALC\u2013USPS contract', url: RESOURCE_URLS.nationalAgreement },
  { label: '2025 JCAM', detail: 'The joint manual that explains the Agreement', url: RESOURCE_URLS.jcam },
  { label: 'Handbook M-39', detail: 'Management of Delivery Services', url: RESOURCE_URLS.m39 },
  { label: 'Handbook M-41', detail: 'City Delivery Carriers Duties and Responsibilities', url: RESOURCE_URLS.m41 },
];

// The address a shelf row actually opens: the document's own URL,
// plus the page anchor when the link carries one (.113). The base
// URL stays the pinned, verified address; the anchor is pinned
// separately, so neither can drift without failing CI.
export function resourceLinkHref(link) {
  return link.page ? `${link.url}#page=${link.page}` : link.url;
}

// Every URL the shelf can send a carrier to, flattened. The pin
// script checks this list against the verified set, so a typo or
// a swapped link fails CI instead of failing a carrier at 7 AM.
export function allResourceUrls() {
  const urls = [];
  for (const s of RESOURCE_SITUATIONS) for (const l of s.links) urls.push(l.url);
  for (const d of RESOURCE_DOCUMENTS) urls.push(d.url);
  return urls;
}
