import { useState } from 'react';
import { X } from 'lucide-react';
import { documentInitialPage, documentRenderMode, resourceLinkHref } from '../../utils/resourceShelf';
import PdfReader from './PdfReader';

// The in-app document viewer (build .123, checklist item 143;
// Dana's phone check of the new carrier shelf, Jan 1, 2027).
//
// WHY THIS EXISTS: the shelves' links used to be plain
// target=_blank anchors. The app is a standalone PWA (public/
// manifest.webmanifest: display "standalone"; there is no native
// wrapper and no Capacitor in this repo), and in that shell a
// _blank tap hands navigation to a chromeless view with NO close
// and NO back control: Dana opened a document from the new shelf
// and had to restart the app to get back. A link mechanism whose
// chrome belongs to the shell can strand a carrier whenever the
// shell feels like it.
//
// THE FIX: the app never hands navigation away. A tapped shelf
// link opens HERE, in a full-screen overlay the app itself
// renders: a header bar with the document's name and a large X,
// and the document underneath, loaded from NALC's or USPS's own
// site (the app still keeps no copies). The X is app chrome, not
// browser chrome, so it is there in every shell; and the shelf
// underneath never unmounts, so closing the viewer returns the
// carrier to the shelf exactly where they were, scroll position
// and all. Every shelf destination was checked for framing bans
// during the .123 build (Jan 1, 2027): neither nalc.org page and
// none of the PDFs send X-Frame-Options or a frame-blocking
// Content-Security-Policy, so the documents frame cleanly. If a
// site ever starts refusing the frame, the carrier sees a blank
// viewer WITH the X, never a dead end.
//
// BUILD .124 (Jan 1, 2027, checklist item 144; Dana's phone
// check of .123 the same day): the frame was not enough for
// PDFs. Microsoft Edge on Android refuses to display a PDF
// inside a frame at all — its "PDF reader has been disabled"
// interstitial with a Download button where the document should
// be — and Edge on Android has NO PDF setting anywhere to change
// that (Dana scrolled its full Site settings, Permissions and
// Content lists; the toggle exists only on desktop Edge). So a
// PDF now renders in the app's OWN reader (./PdfReader, pdf.js):
// the app fetches the file from its own address and draws the
// pages itself, in this same overlay, under this same header,
// with the page anchor honored by jumping straight to that page.
// The browser's PDF setting stops mattering. Web pages (the two
// NALC pages, the handbooks hub) still frame, and so does the
// ONE PDF whose host will not let the app fetch it (the Article
// 8 Q&A; documentRenderMode in utils/resourceShelf holds the
// routing table and the reason). And if the reader's fetch or
// first render ever fails, this viewer falls back to the frame
// for that document: the carrier gets the .123 behavior, never
// a dead screen.

export default function DocumentViewer({ link, onClose }) {
  const [failedPdfUrl, setFailedPdfUrl] = useState(null);
  if (!link) return null;
  const useReader = documentRenderMode(link) === 'pdf' && failedPdfUrl !== link.url;
  return (
    <div
      className="fixed inset-0 z-[70] bg-white flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={link.label}
    >
      <div className="flex items-center gap-2.5 bg-white border-b border-[#e3e9f0] px-3 py-2 flex-none">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-extrabold text-gray-900 truncate">{link.label}</p>
          {!!link.detail && <p className="text-xs text-gray-600 truncate">{link.detail}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close document"
          className="flex items-center justify-center w-11 h-11 -mr-1 rounded-full text-gray-700 flex-none"
        >
          <X className="w-6 h-6" />
        </button>
      </div>
      {useReader ? (
        <PdfReader
          url={link.url}
          initialPage={documentInitialPage(link)}
          onFail={() => setFailedPdfUrl(link.url)}
        />
      ) : (
        <iframe
          src={resourceLinkHref(link)}
          title={link.label}
          className="flex-1 w-full border-0 bg-white"
        />
      )}
    </div>
  );
}
