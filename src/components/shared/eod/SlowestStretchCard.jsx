import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import Card from '../Card';
import { slowestStretch } from '../../../utils/endOfDayInsights';
import { fetchWaypointHistory } from '../../../services/waypointHistoryService';
import { isSameDecemberPool } from '../../../utils/holidays';

/** Slowest stretch (Dana, Dec 17 2026). Standalone card: delete
 *  this file + its line in EndOfDayReport to remove it. Information
 *  for the 3996, not a grade: no red, no nagging. */
export default function SlowestStretchCard({ reportData }) {
  const i = reportData.insights || {};
  const [result, setResult] = useState(undefined); // undefined=loading, null=none

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!i.routeId || !(i.todayMarks || []).length) { setResult(null); return; }
      try {
        const days = await fetchWaypointHistory(i.routeId, 60);
        // December rule, same as the model: same-pool days when there
        // are enough of them, otherwise the wider pool, labeled.
        const samePool = (days || []).filter((d) => isSameDecemberPool(d.date, reportData.date));
        const useSame = samePool.length >= 4;
        const pool = (useSame ? samePool : days || []).slice(0, 30);
        const r = slowestStretch(i.todayMarks, pool, i.breakEvents || [], { todayDate: reportData.date, offRouteIntervals: i.offRouteIntervals || [] });
        if (!cancelled) setResult(r?.slowest ? { ...r, poolLabel: useSame ? 'this route’s usual, same season' : 'this route’s usual, last 30 days (season pool too thin)' } : null);
      } catch { if (!cancelled) setResult(null); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (result === undefined) return null; // quiet while history loads
  if (!result) return null;
  const s = result.slowest;

  return (
    <Card>
      <div className="flex items-center gap-2 mb-2">
        <MapPin className="w-5 h-5 text-gray-700" />
        <h3 className="font-bold text-gray-900">Slowest Stretch</h3>
      </div>
      {s.over > 0 ? (
        <p className="text-sm text-gray-800">
          <strong>{s.from} → {s.to}</strong> ran <strong>+{s.over} min</strong> over usual:
          {' '}{s.actual} min today vs {s.usual} usual (n={s.n}). That is the stretch to name on a 3996.
        </p>
      ) : (
        <p className="text-sm text-gray-800">No stretch ran over usual today. Closest was {s.from} → {s.to}, {s.actual} min vs {s.usual} usual (n={s.n}).</p>
      )}
      {result.segments.length > 1 && (
        <p className="text-xs text-gray-600 mt-2">
          Rest: {result.segments.slice(1, 4).map((x) => `${x.to} ${x.over > 0 ? '+' : ''}${x.over}`).join(', ')}.
        </p>
      )}
      <p className="text-xs text-gray-500 mt-2">
        Compared to {result.poolLabel}. Stretches with a break or lunch inside
        {result.droppedForBreaks ? ` (${result.droppedForBreaks} today)` : ''} and skipped marks
        {result.skippedMarks ? ` (${result.skippedMarks})` : ''} are left out, so a lunch never reads as a slow stretch.
      </p>
    </Card>
  );
}
