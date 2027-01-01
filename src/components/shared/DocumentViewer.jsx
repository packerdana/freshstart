import { X } from 'lucide-react';
import { resourceLinkHref } from '../../utils/resourceShelf';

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
// and the document framed underneath in an iframe, loaded from
// NALC's or USPS's own site exactly as before (the app still
// keeps no copies; the page anchor rides along through
// resourceLinkHref, so a PDF opens at its chapter). The X is app
// chrome, not browser chrome, so it is there in every shell; and
// the shelf underneath never unmounts, so closing the viewer
// returns the carrier to the shelf exactly where they were,
// scroll position and all. Every shelf destination was checked
// for framing bans during the build (Jan 1, 2027): neither
// nalc.org page and none of the PDFs send X-Frame-Options or a
// frame-blocking Content-Security-Policy, so the documents frame
// cleanly. If a site ever starts refusing the frame, the carrier
// sees a blank viewer WITH the X, never a dead end.

export default function DocumentViewer({ link, onClose }) {
  if (!link) return null;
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
      <iframe
        src={resourceLinkHref(link)}
        title={link.label}
        className="flex-1 w-full border-0 bg-white"
      />
    </div>
  );
}
