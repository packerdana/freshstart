import { useState } from 'react';
import { Flag } from 'lucide-react';
import Card from '../Card';
import Button from '../Button';
import { tossSegmentSample, restoreSegmentSample } from '../../../services/segmentTossService';

/** Segment times that look off (Dana, Dec 26, 2026). Standalone
 *  card: delete this file + its line in EndOfDayReport to remove it.
 *
 *  During the day a carrier can forget to tap a stop until much
 *  later, or double-tap one, and that one bad time between stops
 *  then bends the segment's averages. The app flags today's times
 *  that are wild against that stretch's own history (past 3x its
 *  usual, or under a third of it, with at least 5 earlier samples
 *  to judge by; rules in utils/segmentToss.js). Flagging is all
 *  the app does on its own. A genuinely hard day looks just like a
 *  bad tap, so nothing is ever tossed unless the carrier taps it
 *  here. Tossing keeps that sample, and the stretch right after
 *  it (it started from the same tap), out of the averages. Tossed
 *  samples stay listed here and in History, and can be put back. */
export default function SegmentFlagsCard({ reportData }) {
  const review = reportData?.segmentReview || null;
  const [items, setItems] = useState(() => {
    if (!review) return [];
    const flagged = (review.flags || []).map((f) => ({ ...f, tossed: false }));
    const tossed = (review.tossed || []).map((t) => ({ ...t, tossed: true }));
    return [...flagged, ...tossed];
  });
  const [busySeq, setBusySeq] = useState(null);
  const [error, setError] = useState('');

  if (!review || items.length === 0) return null;

  const run = async (item, fn) => {
    setBusySeq(item.sequence);
    setError('');
    try {
      await fn();
      setItems((prev) => prev.map((p) => (
        p.sequence === item.sequence ? { ...p, tossed: !item.tossed } : p
      )));
    } catch (e) {
      setError(e?.message || 'That did not save. Your day itself is saved; try again.');
    } finally {
      setBusySeq(null);
    }
  };

  const toss = (item) => run(item, () => tossSegmentSample({
    routeId: review.routeId, date: review.date, sequence: item.sequence,
  }));

  const restore = (item) => run(item, () => restoreSegmentSample({
    routeId: review.routeId, date: review.date, sequence: item.sequence,
  }));

  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <Flag className="w-5 h-5 text-gray-700" />
        <h3 className="font-bold text-gray-900">Segment times that look off</h3>
      </div>

      <p className="text-sm text-gray-700 mb-3">
        These times between stops are way off from what those stretches usually take.
        That is often a missed tap or a double tap. If one is wrong, toss it: it stays
        out of your averages, and the stretch right after it stays out too, since it
        started from that same tap. Nothing is tossed unless you tap it. A hard day
        that really happened stays in your numbers.
      </p>

      <div className="space-y-2">
        {items.map((item) => (
          <div
            key={`${item.sequence}-${item.name}`}
            className={`p-3 rounded-lg border ${item.tossed ? 'border-gray-300 bg-gray-50' : 'border-amber-300 bg-amber-50'}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900">{item.name}</p>
                <p className="text-xs text-gray-600 mt-0.5">
                  {item.tossed
                    ? `${item.minutes} min today · Tossed, out of your averages`
                    : `Today ${item.minutes} min · Usually about ${item.medianMinutes} min`}
                </p>
              </div>
              {item.tossed ? (
                <Button
                  onClick={() => restore(item)}
                  variant="secondary"
                  disabled={busySeq != null}
                  className="shrink-0"
                >
                  Undo, put it back
                </Button>
              ) : (
                <Button
                  onClick={() => toss(item)}
                  variant="secondary"
                  disabled={busySeq != null}
                  className="shrink-0"
                >
                  That one's wrong, toss it
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>

      {error && <p className="text-sm text-red-600 mt-3">{error}</p>}
    </Card>
  );
}
