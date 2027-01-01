import { useState } from 'react';
import { ArrowLeft, BookOpen, ExternalLink } from 'lucide-react';
import Card from './Card';
import DocumentViewer from './DocumentViewer';
import { RESOURCE_DOCUMENTS, RESOURCE_SITUATIONS } from '../../utils/resourceShelf';

// Carrier resources (build .112, checklist item 130): the App
// Help shelf. Reached from the Texts inbox, under the pinned
// App Help thread. One screen: situation cards first (labeled
// the way a carrier thinks at 7 AM), then the plain document
// shelf for a carrier who already knows the document they want.
//
// Every row opens its document in the app's own document viewer
// (build .123, checklist item 143): the document loads from
// NALC's or USPS's own site, framed under a header with an X
// that returns the carrier to this shelf. The rows used to be
// target=_blank anchors out to the device browser; in the
// standalone PWA shell that view has no close and no back, and
// Dana had to restart the app to get back from a document. The
// app keeps no copies of any document, and the only words of its
// own on the screen are the 3996 card's doctrine line and the
// note that the blank form is a Postal Service form. The data
// (labels, wording, URLs) lives in utils/resourceShelf.js,
// where the pin script holds it.

function ResourceLinkRow({ link, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(link)}
      className="flex items-center gap-3 py-2.5 text-left w-full"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-blue-700">{link.label}</p>
        {!!link.detail && <p className="text-xs text-gray-600">{link.detail}</p>}
      </div>
      <ExternalLink className="w-4 h-4 text-gray-400 flex-none" />
    </button>
  );
}

export default function ResourceShelf({ onBack }) {
  const [openLink, setOpenLink] = useState(null);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5 bg-white border border-[#e3e9f0] rounded-2xl px-3 py-2">
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-sm font-semibold text-blue-600 p-2 -ml-2 flex-none"
          aria-label="Back to messages"
        >
          <ArrowLeft className="w-5 h-5" /> Messages
        </button>
        <BookOpen className="w-5 h-5 text-[#1e3a5f] flex-none" />
        <h2 className="text-[15.5px] font-extrabold text-gray-900">Carrier resources</h2>
      </div>

      <p className="text-xs text-gray-600 px-1">
        NALC and Postal Service documents, sorted by the situation you are in.
        Every link opens the document on NALC&apos;s or USPS&apos;s own site;
        RouteWise keeps no copies.
      </p>

      {RESOURCE_SITUATIONS.map((situation) => (
        <Card key={situation.id}>
          <h3 className="text-base font-bold text-gray-900">{situation.label}</h3>
          {!!situation.doctrine && (
            <p className="text-sm text-gray-800 font-medium mt-1">{situation.doctrine}</p>
          )}
          {!!situation.note && <p className="text-xs text-gray-600 mt-1">{situation.note}</p>}
          <div className="divide-y divide-gray-100 mt-1">
            {situation.links.map((link) => (
              <ResourceLinkRow key={`${situation.id}-${link.label}`} link={link} onOpen={setOpenLink} />
            ))}
          </div>
        </Card>
      ))}

      <Card>
        <h3 className="text-base font-bold text-gray-900">The documents themselves</h3>
        <div className="divide-y divide-gray-100 mt-1">
          {RESOURCE_DOCUMENTS.map((doc) => (
            <ResourceLinkRow key={doc.label} link={doc} onOpen={setOpenLink} />
          ))}
        </div>
      </Card>

      {openLink && <DocumentViewer link={openLink} onClose={() => setOpenLink(null)} />}
    </div>
  );
}
