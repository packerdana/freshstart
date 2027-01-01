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

// ---- How the viewer renders a document (build .124, item 144) --
//
// The .123 viewer framed every document in an iframe and let the
// browser's own PDF plugin draw the PDFs. Dana's phone check
// (Jan 1, 2027) showed what that costs: Microsoft Edge on Android
// refuses to show a PDF inside a frame at all — its "PDF reader
// has been disabled" page, with a Download button where the
// document should be — and Edge on Android has NO setting to
// change that (Dana scrolled its full Site settings, Permissions
// and Content lists, on camera: there is no PDF entry anywhere;
// the toggle the error page names exists only on desktop Edge).
// A shelf that depends on every carrier's browser PDF setting is
// a shelf that fails on phones the team has never seen.
//
// So PDFs now render in the app's own reader (shared/PdfReader,
// pdf.js): the app fetches the file from NALC's site and draws
// the pages itself, inside the same viewer, under the same
// header and X. The browser's PDF setting stops mattering. The
// app still keeps no copies: the file is fetched live from the
// document's own address on each open and held only in memory.
//
// WHICH documents route to the reader is decided HERE, in the
// data module, so the pin script can hold the whole table:
//  - 'pdf': the URL is a PDF AND its host lets the app fetch it.
//    Every assets.cms.nalc.org PDF sends Access-Control-Allow-
//    Origin: * (verified Jan 1, 2027: the National Agreement,
//    the JCAM, M-39, M-41, the inspections guide, the PET guide),
//    and the Resource Guide's nalc.org address redirects to that
//    same host, so all of them fetch fine.
//  - 'web': everything else keeps the .123 iframe. That is the
//    two NALC web pages (they are pages, not PDFs), the
//    handbooks hub, and ONE PDF: the Article 8 Q&A (M-02011).
//    Its host, the MRS S3 bucket, sends NO CORS header in any of
//    its address forms (s3.us-east-1.amazonaws.com,
//    s3.amazonaws.com, mseries.nalc.org — all checked Jan 1,
//    2027), and NALC's own MRS page and news release link that
//    same S3 address, so no CORS-open copy of the genuine
//    document exists to swap in. That one link keeps the frame;
//    if the bucket ever sends the header, or NALC posts the
//    document on its asset host, this exception comes out and
//    the pin changes with it.
// If a reader fetch or render fails anyway (a host changes its
// headers, a file moves), the viewer falls back to the iframe
// for that document, so the carrier is never left with a dead
// screen — the fallback lives in DocumentViewer, this function
// only names the first choice.
export function documentRenderMode(link) {
  if (!link || !link.url) return 'web';
  if (link.url === ARTICLE_8_QA_URL) return 'web';
  return /\.pdf($|[?#])/i.test(link.url) ? 'pdf' : 'web';
}

// The page a link opens on: the link's own page anchor (the
// shelf data's `page`, 1-based PDF pagination), or a #page=N
// fragment carried on the URL itself, else page 1.
export function documentInitialPage(link) {
  if (!link) return 1;
  if (Number.isInteger(link.page) && link.page >= 1) return link.page;
  const m = /#page=(\d+)/.exec(link.url || '');
  if (m) {
    const n = Number.parseInt(m[1], 10);
    if (n >= 1) return n;
  }
  return 1;
}

// ---- New carrier resources (build .121, checklist item 141) ----
//
// A second shelf beside Carrier resources, written for a brand-new
// carrier (a CCA), from the team's r/USPS research (Jan 1, 2027:
// the recurring post is a CCA three months in, working 6-7 days a
// week, who did not know where she stood). Dana's build word the
// same day. Where Carrier resources is LINKS ONLY by design, this
// shelf puts plain words first and the document underneath (the
// Dec 31, 2026 resource principle): each card carries a short
// plain-words explanation of the thing nobody tells a new carrier,
// then the NALC document it comes from. The words are orientation,
// not contract advice; the documents behind them are NALC's.
//
// VISIBILITY, Dana's ruling in two stages: THIS build (test) shows
// the shelf to every carrier, ungated, so Dana can review it in
// the test app on his own regular account without standing up a
// CCA account. When he gives the word to promote to main, the
// shelf is gated there to carriers whose setup pay table is CCA
// (profile payTable === 'cca', the field setup already captures in
// utils/setupProfile; PTF, regular and T-6 carriers do not see
// it). The gate lives at ONE switch point, shouldShowNewCarrierShelf
// below, and the pin script holds its current behavior, so the
// promotion flip is that one function plus its pin.
//
// LINKS, verified Jan 1, 2027 (the .112/.113 rule: every address
// fetched and read before it shipped, no exceptions):
//  - The two NALC pages are new to the app: Resources for new
//    members (read in full: the conversion MOU, probation after
//    conversion, the CCA pay-stub check, uniforms, injury rights)
//    and CCA contractual issues (read in full: the same conversion
//    settlements and the temporary-assignment MOU).
//  - The Resource Guide links reuse the address verified for the
//    shelf above, and their page anchors were read off the
//    document itself (PDF pagination, the 2023 guide, 181 pages):
//    p23 the CCA Rights and Benefits chapter opens; p28 Discipline
//    and Weingarten Rights, where the probation passage lives (a
//    CCA's probation is the first 90 workdays or 120 calendar
//    days, whichever comes first); p33 Pay and Overtime, the CCA
//    pay rates and the worked overtime example; p58 the Leave
//    chapter; p65 Holidays, Article 11.8 as the guide prints it
//    (six holidays a year, the pay hours scaled to office size);
//    p108 the Conversion to Career chapter opens.
//  - The JCAM and the Article 8 Q&A reuse the shelf's verified
//    addresses, unanchored, as they are used above.
//
// Build .123 (Jan 1, 2027, checklist item 143; Dana's phone check
// of this shelf) re-verified every anchor above against the
// document as served that day, page by page: p23 opens CCA
// Rights and Benefits; p28 carries the 90-workday / 120-calendar-
// day passage itself; p33 opens Pay and Overtime at Table Three;
// p58 opens Leave; p65 prints Article 11.8 with the six holidays;
// p108 opens Conversion to Career. All six stand as shipped. The
// two NALC pages were checked for SECTION anchors the same day
// (raw HTML, heading ids, named anchors, in-page fragment links):
// neither page has any. The only fragment target on either page
// is #content, the skip-to-content target at the top of the
// article, which lands where the page already opens. So the two
// page links stay PLAIN, by the .112 rule: never invent an
// anchor. If NALC ever adds section ids to those pages, anchor
// the probation card's page at its probation section and the
// conversion card's page at its conversion settlements then.

export const NEW_CARRIER_URLS = {
  newMembers: 'https://www.nalc.org/member-benefits/new-member-resources',
  ccaContractualIssues: 'https://nalc.org/workplace-issues/city-delivery/cca-contractual-issues',
};

// THE switch point for the new shelf's visibility (item 141).
// Test (.121): true for everyone, so Dana can review the shelf on
// his regular account. At main promotion, on Dana's word, this
// becomes the CCA check: return profile?.payTable === 'cca';
// (the setup profile, utils/setupProfile). Nothing else in the
// app decides this; the Texts inbox asks here and nowhere else.
export function shouldShowNewCarrierShelf(profile) { // eslint-disable-line no-unused-vars
  return true;
}

// The new carrier cards, in the order a new carrier meets the
// questions. `body` is the plain words; `links` are the documents
// underneath, labeled the way the shelf above labels them.
export const NEW_CARRIER_CARDS = [
  {
    id: 'first-90-days',
    label: 'Your first 90 days',
    body: [
      'As a new CCA you start on probation: your first 90 workdays, or 120 calendar days, whichever comes first.',
      'In that stretch management can let you go for almost any reason, and a removal during probation cannot be taken through the grievance procedure. It is the hardest part of the job, and it is temporary.',
      'Once you are past it, the contract\u2019s protections start to cover you, including the grievance procedure when you are disciplined. The pages below are NALC\u2019s own explanation of where a CCA stands.',
    ],
    links: [
      { label: 'Letter Carrier Resource Guide', detail: 'Its pages on discipline and probation for CCAs', url: RESOURCE_URLS.resourceGuide, page: 28 },
      { label: 'Resources for new members', detail: 'NALC\u2019s page for new carriers', url: NEW_CARRIER_URLS.newMembers },
    ],
  },
  {
    id: 'getting-converted',
    label: 'Getting converted',
    body: [
      'Conversion is how a CCA becomes a career carrier, with career pay, benefits, and the contract\u2019s full protections.',
      'It runs on relative standing: when a career opening comes up in your office, the CCA who has been there longest is converted first. There is no application to file; your standing does the work.',
      'And if you complete a full 360-day appointment and convert during it, or right after your five-day break, you do not serve a second probation as a career carrier.',
    ],
    links: [
      { label: 'Letter Carrier Resource Guide', detail: 'Its Conversion to Career chapter', url: RESOURCE_URLS.resourceGuide, page: 108 },
      { label: 'CCA contractual issues', detail: 'NALC\u2019s page on the CCA contract settlements', url: NEW_CARRIER_URLS.ccaContractualIssues },
    ],
  },
  {
    id: 'paycheck-and-holiday-pay',
    label: 'Your paycheck and holiday pay',
    body: [
      'CCA pay is hourly, from the CCA pay table in the contract. Hours past 8 in a day and 40 in a week pay at the overtime rate, and hours past 10 in a day pay penalty overtime; the guide below works a full example.',
      'CCAs get six paid holidays a year: New Year\u2019s Day, Memorial Day, Independence Day, Labor Day, Thanksgiving Day, and Christmas Day. How many hours of holiday pay depends on the size of your office.',
      'Check your pay stub, especially after your five-day break: NALC flags that some CCAs come back at the wrong hourly rate. If yours is wrong, tell your steward.',
    ],
    links: [
      { label: 'Letter Carrier Resource Guide', detail: 'Its Pay and Overtime chapter for CCAs', url: RESOURCE_URLS.resourceGuide, page: 33 },
      { label: 'Letter Carrier Resource Guide \u2014 the six holidays', detail: 'Its Holidays chapter', url: RESOURCE_URLS.resourceGuide, page: 65 },
    ],
  },
  {
    id: 'days-off-and-hours',
    label: 'Days off and hours',
    body: [
      'A CCA is hired for a 360-day appointment. Then comes a five-day break in service, and a new appointment if you are brought back. That break is built into the job, not a layoff.',
      'The contract does not promise a CCA a day off each week, and the hours can run long, especially in December. Nobody should have told you otherwise.',
      'What you do earn is leave: annual leave builds up as you work, and it is yours under the leave rules in the chapter below.',
    ],
    links: [
      { label: 'Letter Carrier Resource Guide', detail: 'Its Leave chapter', url: RESOURCE_URLS.resourceGuide, page: 58 },
      { label: 'Letter Carrier Resource Guide', detail: 'Its CCA Rights and Benefits chapter', url: RESOURCE_URLS.resourceGuide, page: 23 },
    ],
  },
  {
    id: 'your-steward',
    label: 'Your steward can help you',
    body: [
      'Your shop steward is a carrier in your office who represents carriers in yours. Stewards represent CCAs too: you do not have to be a career carrier, or past probation, to ask your steward a question.',
      'A grievance is the union\u2019s formal way of saying the contract was broken and asking for it to be made right. If you are disciplined, tell your steward right away; a grievance has to be filed within 14 days.',
      'During probation the grievance procedure cannot challenge a removal. Past probation it can, and your steward is where it starts.',
    ],
    links: [
      { label: 'Letter Carrier Resource Guide', detail: 'Its pages on discipline and your Weingarten rights', url: RESOURCE_URLS.resourceGuide, page: 28 },
      { label: '2025 JCAM', detail: 'The joint manual that explains the Agreement', url: RESOURCE_URLS.jcam },
    ],
  },
  {
    id: 'overtime-lists',
    label: 'The overtime lists',
    body: [
      'The overtime desired list, the OTDL, is a list career full-time carriers sign each quarter to say they want overtime. CCAs are not on it: as a CCA you can be assigned overtime without signing anything, and the list\u2019s rules are written for career carriers.',
      'Your own overtime is the pay kind: past 8 in a day and 40 in a week at the overtime rate, past 10 in a day at penalty, the way the guide\u2019s worked example shows.',
      'When you convert to career, the lists start to matter to you. The Article 8 questions and answers below are the document stewards argue from.',
    ],
    links: [
      { label: 'Letter Carrier Resource Guide', detail: 'Pay and Overtime: how CCA overtime is paid', url: RESOURCE_URLS.resourceGuide, page: 33 },
      { label: 'Article 8 questions and answers (M-02011)', detail: 'Opens the document (PDF)', url: RESOURCE_URLS.article8Qa },
    ],
  },
];

// Every URL the new shelf can send a carrier to, flattened, the
// same treatment as allResourceUrls above: the pin script checks
// this list against the verified set.
export function allNewCarrierUrls() {
  const urls = [];
  for (const c of NEW_CARRIER_CARDS) for (const l of c.links) urls.push(l.url);
  return urls;
}
