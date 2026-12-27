import { useState } from 'react';
import { NotebookPen } from 'lucide-react';
import Card from '../Card';
import Button from '../Button';
import { formatMinutesAsTime } from '../../../utils/time';
import {
  LUNCH_FLOOR_MINUTES, SHORT_DAY_MARKS, isNoLunch, withNoLunch,
  shortDayReasonOf, lunchDeduction, isShortDay, markExcludesFromAverages,
} from '../../../utils/dayMarks';
import { patchDayDailyLog, applyShortDayMark } from '../../../services/dataQualityService';
import { createDayNote } from '../../../services/dayNotesService';

/** Day details (Dana, Dec 25, 2026). Standalone card: delete this
 *  file + its line in EndOfDayReport to remove it.
 *
 *  Two jobs, both about the day reading the way a carrier reads it:
 *   - Lunch. Day totals count lunch out (utils/dayMarks.js has the
 *     rule). This card states the day's lunch as a fact, taken first
 *     because taken is the normal case (Dec 27, 2026: Dana read the
 *     old layout as being asked whether he had skipped lunch), and
 *     carries the no-lunch mark for a day where no lunch was taken.
 *   - Short days. When the day lands under eight hours, the card says
 *     so plainly and offers one-tap marks for why: annual leave, sick
 *     leave, LWOP, left early. Sick leave opens a note line (a
 *     doctor's appointment is the example Dana gave) that saves as a
 *     day note. Leave marks take the day out of averages on their own.
 *  Marks and notes are the carrier's private record, on their account
 *  only. Nothing here is sent anywhere. */
export default function DayDetailsCard({ reportData }) {
  const details = reportData?.dayDetails || null;
  const [log, setLog] = useState(() => details?.dailyLog || null);
  const [noLunch, setNoLunch] = useState(() => isNoLunch({ dailyLog: details?.dailyLog }));
  const [mark, setMark] = useState(() => shortDayReasonOf({ dailyLog: details?.dailyLog }));
  const [note, setNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!details || !(Number(details.grossMinutes) > 0)) return null;

  const gross = Number(details.grossMinutes) || 0;
  const lunchMinutes = Number(details.lunchMinutes) || 0;
  const deduction = lunchDeduction({ grossMinutes: gross, lunchMinutes, noLunch });
  const net = gross - deduction;
  const short = isShortDay(net);
  const overFloor = gross > LUNCH_FLOOR_MINUTES;

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e?.message || 'That did not save. Your day itself is saved; try again.');
    } finally {
      setBusy(false);
    }
  };

  const toggleNoLunch = () => run(async () => {
    const next = !noLunch;
    const saved = await patchDayDailyLog({
      routeId: details.routeId,
      date: details.date,
      patch: withNoLunch(log, next),
    });
    setLog(saved?.daily_log || withNoLunch(log, next));
    setNoLunch(next);
  });

  const chooseMark = (id) => run(async () => {
    const next = mark === id ? null : id;
    const result = await applyShortDayMark({ routeId: details.routeId, date: details.date, mark: next });
    setLog(result.dailyLog || log);
    setMark(next);
  });

  const saveNote = () => run(async () => {
    await createDayNote({
      routeId: details.routeId,
      routeLabel: details.routeLabel || null,
      date: details.date,
      tag: 'other',
      body: note,
    });
    setNoteSaved(true);
  });

  const chipClass = (selected) => `px-3 py-2.5 rounded-lg border text-sm font-semibold transition-colors disabled:opacity-50 ${
    selected
      ? 'bg-blue-600 border-blue-600 text-white'
      : 'bg-white border-gray-300 text-gray-800 hover:border-blue-400'}`;

  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <NotebookPen className="w-5 h-5 text-gray-700" />
        <h3 className="font-bold text-gray-900">Day details</h3>
      </div>

      <div className="space-y-2 text-sm text-gray-700">
        {!overFloor && (
          <p>
            No lunch came out of this day. A day of six hours or less never reaches a lunch,
            so the full {formatMinutesAsTime(gross)} counts.
          </p>
        )}
        {overFloor && !noLunch && (
          <p>
            Lunch: taken. {lunchMinutes} minutes came out of today's total, so the day
            reads {formatMinutesAsTime(net)}.
          </p>
        )}
        {overFloor && noLunch && (
          <p>
            Lunch: not taken. Nothing came out of today's total, so the day reads the
            full {formatMinutesAsTime(gross)}.
          </p>
        )}
        {overFloor && (
          <Button onClick={toggleNoLunch} variant="secondary" disabled={busy} className="w-full">
            {noLunch ? 'Undo: I did take a lunch' : 'Mark as no lunch taken'}
          </Button>
        )}
      </div>

      {short && (
        <div className="mt-4 p-3 rounded-lg border border-amber-300 bg-amber-50">
          <p className="text-sm font-bold text-amber-900">
            This day was not an eight hour day. You worked {formatMinutesAsTime(net)}.
          </p>
          <p className="text-xs text-amber-800 mt-1">
            Mark why, if you want it on the record. Marks and notes stay on your account only.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            {SHORT_DAY_MARKS.map((m) => (
              <button
                key={m.id}
                onClick={() => chooseMark(m.id)}
                disabled={busy}
                className={chipClass(mark === m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          {mark && markExcludesFromAverages(mark) && (
            <p className="text-xs text-amber-800 mt-2">
              Marked. This day stays out of your averages.
            </p>
          )}
          {mark === 'sick' && (
            <div className="mt-3">
              <label className="block text-xs font-semibold text-amber-900 mb-1">
                Note for your records (optional)
              </label>
              <textarea
                value={note}
                onChange={(e) => { setNote(e.target.value); setNoteSaved(false); }}
                placeholder="For example: doctor's appointment, left at 11"
                rows={2}
                className="w-full border border-amber-300 rounded-lg p-2 text-sm text-gray-900 bg-white"
              />
              {noteSaved ? (
                <p className="text-xs font-semibold text-green-700 mt-1">Saved to your day notes.</p>
              ) : (
                <Button
                  onClick={saveNote}
                  variant="secondary"
                  disabled={busy || !note.trim()}
                  className="w-full mt-2"
                >
                  Save note
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {error && <p className="text-sm text-red-600 mt-3">{error}</p>}
    </Card>
  );
}
