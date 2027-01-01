import { ArrowLeft, BookOpen, ExternalLink } from 'lucide-react';
import Card from './Card';
import { NEW_CARRIER_CARDS, resourceLinkHref } from '../../utils/resourceShelf';

// New carrier resources (build .121, checklist item 141): the
// second App Help shelf, written for a brand-new carrier (a CCA).
// Reached from its own pinned row under Carrier resources on the
// Texts inbox. One screen: plain words first on each card (what
// probation is, how conversion works, the six holidays), with the
// NALC document it comes from underneath, opening in the device
// browser like every shelf link. The app keeps no copies of any
// document. The data (labels, wording, URLs, page anchors) lives
// in utils/resourceShelf.js, where the pin script holds it, and
// the row that opens this shelf is gated by
// shouldShowNewCarrierShelf there (everyone in test .121; the
// CCA-only gate lands at main promotion, Dana's ruling).

function NewCarrierLinkRow({ link }) {
  return (
    <a
      href={resourceLinkHref(link)}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-3 py-2.5 text-left"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-blue-700">{link.label}</p>
        {!!link.detail && <p className="text-xs text-gray-600">{link.detail}</p>}
      </div>
      <ExternalLink className="w-4 h-4 text-gray-400 flex-none" />
    </a>
  );
}

export default function NewCarrierShelf({ onBack }) {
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
        <h2 className="text-[15.5px] font-extrabold text-gray-900">New carrier resources</h2>
      </div>

      <p className="text-xs text-gray-600 px-1">
        New to carrying mail? Start here. Each card explains one part of the
        CCA job in plain words, with the NALC document it comes from
        underneath. Every link opens on NALC&apos;s own site; RouteWise keeps
        no copies.
      </p>

      {NEW_CARRIER_CARDS.map((card) => (
        <Card key={card.id}>
          <h3 className="text-base font-bold text-gray-900">{card.label}</h3>
          {card.body.map((paragraph) => (
            <p key={paragraph.slice(0, 24)} className="text-sm text-gray-800 mt-1.5">
              {paragraph}
            </p>
          ))}
          <div className="divide-y divide-gray-100 mt-1">
            {card.links.map((link) => (
              <NewCarrierLinkRow key={`${card.id}-${link.label}-${link.page || 0}`} link={link} />
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}
