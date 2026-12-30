import { DollarSign } from 'lucide-react';
import Card from '../Card';
import useAuthStore from '../../../stores/authStore';
import { loadSetupProfile } from '../../../utils/setupProfile';
import {
  isPayConfigured, estimateDayForProfile, estimateWeekSoFar, formatMoney, dayPaidMinutes,
} from '../../../utils/payEstimate';

/** Estimated pay (Dana, Dec 23, 2026). Standalone card: delete this
 *  file + its line in EndOfDayReport to remove it.
 *  Shows only when the carrier set up pay in full: pay table, step,
 *  AND anniversary date (Dana's ruling: no anniversary date, no
 *  estimate, no line, exactly as if pay were never set up). Every
 *  figure is labeled an estimated amount, before taxes. */
export default function EstimatedPayCard({ reportData }) {
  const user = useAuthStore((state) => state.user);
  const profile = loadSetupProfile(user);
  if (!isPayConfigured(profile)) return null;

  // Today's paid minutes run through the SAME shared computation
  // as every history day (dayPaidMinutes, Dec 27, 2026 pay
  // alignment), on a today-shaped entry built from the report's
  // own totals: raw 722 + raw 721 + 744, today's daily log (the
  // marks saved with the day, read from the day details block,
  // which also carries this route's lunch length). Lunch comes
  // out under the one rule and a leave mark on today's log fills
  // or not exactly as it will tomorrow, when today is a history
  // row: tonight's figure and tomorrow's cannot drift apart. The
  // old card counted the gross sum with the day's assistance
  // backed out of the street figure; the shared rule counts raw
  // street in full (the carrier's own session clock) and takes
  // lunch out, which is the counting Dana aligned on Dec 27,
  // 2026. A today the shared rule cannot count yet (an unmarked
  // day in a forgotten-timer shape) counts 0 tonight and is
  // counted properly once it is marked, in History and Stats.
  const todayEntry = {
    date: reportData.date,
    officeTime: Number(reportData.officeTime722) || 0,
    streetTime: Number(reportData.actualStreetTime) || 0,
    pmOfficeTime: Number(reportData.officeTime744) || 0,
    dailyLog: reportData.dayDetails?.dailyLog || null,
    // The day's recorded clock-out rides along (build .95): the
    // shared paid rule anchors on the day's clock span when both
    // ends are recorded, and the begin already rides inside the
    // daily log's morning capture. Without the clock-out here,
    // tonight's estimate would price off the timer pieces and
    // drift from the figure the same day shows tomorrow as a
    // history row, the drift this card's header promises against.
    actualClockOut: reportData.actualClockOut || null,
  };
  const lunchMinutes = reportData.dayDetails?.lunchMinutes;
  const todayMinutes = dayPaidMinutes(todayEntry, lunchMinutes);
  const today = estimateDayForProfile(profile, todayMinutes, reportData.date);

  const week = estimateWeekSoFar(
    profile,
    reportData.date,
    todayMinutes,
    reportData.insights?.history || [],
    lunchMinutes,
  );

  // The card hides only when there is nothing to say at all: a
  // today that does not count yet must not take the week's real
  // estimate down with it.
  if ((!today || today.gross <= 0) && (!week || week.weekGross <= 0)) return null;

  return (
    <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200">
      <div className="flex items-center gap-2 mb-3">
        <DollarSign className="w-5 h-5 text-green-700" />
        <h3 className="font-bold text-gray-900">Estimated Pay</h3>
      </div>
      {today && today.gross > 0 ? (
        <p className="text-base font-semibold text-gray-900">
          Congratulations, you made an estimated {formatMoney(today.gross)} today (before taxes).
        </p>
      ) : null}
      {week ? (
        <p className="text-sm text-gray-800 mt-1">
          This week so far: an estimated {formatMoney(week.weekGross)} (before taxes).
        </p>
      ) : null}
      <p className="text-xs text-gray-500 mt-2">
        Estimate from your recorded hours and the NALC pay chart effective March 7, 2026:
        straight time for the first 8 hours, time and a half from 8 to 10, double time from 10 to 12,
        and two and a half times past 12. During the December penalty exclusion period there is no
        double time: hours 8 to 12 pay time and a half, and past 12 still pays two and a half times.
        An estimate only, before taxes and deductions. Your real check comes from the Postal Service.
      </p>
    </Card>
  );
}
