import { useEffect, useState } from 'react';
import Card from './Card';
import Button from './Button';
import { formatTimeAMPM, getLocalDateString } from '../../utils/time';
import {
  formatStalePmElapsed,
  stalePmStartDayLabel,
} from '../../utils/pmOfficeStale';
import { pmOfficeService } from '../../services/pmOfficeService';

/**
 * The morning card for a PM office timer left running
 * (build .98; checklist item 97, team review
 * team-review-runaway-744-timer-2026-12-30.md).
 *
 * When the Office screen loads and the open PM office session
 * started before today, loadActiveSession does NOT adopt it as
 * today's live timer and does NOT mark the route started; this
 * card is shown instead, at the top of the screen beside the
 * Close Yesterday card, whose shape it follows. Nothing is
 * ever closed by a clock: the carrier answers the card.
 *
 * Throw it away deletes the session on the server (the same
 * pmOfficeService.deleteSession Cancel Route uses) and only
 * then says so; a delete that does not go through leaves the
 * card up with the failure in plain words, because the row is
 * the record and a silent failure recreates the bug. Keep it
 * running is the parent's tap (TodayScreen records the
 * per-session dismiss and adopts the session as today's timer,
 * exactly the pre-.98 behavior): a carrier genuinely working
 * past midnight is the named false positive, and it costs him
 * one glance and no data.
 */
export default function StalePmOfficeCard({ session, onThrownAway, onKeepRunning }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [thrown, setThrown] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(
    () => pmOfficeService.calculateCurrentDuration(session),
  );

  useEffect(() => {
    const interval = setInterval(() => {
      setElapsedSeconds(pmOfficeService.calculateCurrentDuration(session));
    }, 1000);
    return () => clearInterval(interval);
  }, [session]);

  if (!session) return null;

  if (thrown) {
    return (
      <Card className="border-2 border-amber-500 bg-amber-50 shadow-md">
        <p className="text-sm text-gray-800">Thrown away. Today starts clean.</p>
        <Button onClick={onThrownAway} variant="secondary" className="w-full mt-3">
          Got it
        </Button>
      </Card>
    );
  }

  const startedAt = new Date(session.started_at);
  const startTimeLabel = Number.isNaN(startedAt.getTime()) ? '' : formatTimeAMPM(startedAt);
  const dayLabel = stalePmStartDayLabel(session, getLocalDateString());

  const handleThrowAway = async () => {
    setBusy(true);
    setError(null);
    try {
      await pmOfficeService.deleteSession(session.id);
      setThrown(true);
    } catch (e) {
      console.error('[StalePmOfficeCard] Throw away failed:', e?.message || e);
      setError('Still on the server. Try again when you have signal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-2 border-amber-500 bg-amber-50 shadow-md">
      <h3 className="text-lg font-bold text-gray-900">
        Your PM office timer is still running.
      </h3>
      <p className="text-sm text-gray-800 mt-2">
        You started it {dayLabel}{startTimeLabel ? ` at ${startTimeLabel}` : ''}, and it has been
        running {formatStalePmElapsed(elapsedSeconds)}. If it was left on by mistake, throw it
        away. Either way, none of it goes into today unless you end it into today.
      </p>
      {error ? (
        <p className="text-sm text-red-700 mt-2">{error}</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 mt-4">
        <Button onClick={handleThrowAway} disabled={busy} className="w-full">
          Throw it away
        </Button>
        <Button onClick={onKeepRunning} disabled={busy} variant="secondary" className="w-full">
          Keep it running
        </Button>
      </div>
    </Card>
  );
}
