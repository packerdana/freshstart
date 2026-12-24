import { DollarSign } from 'lucide-react';
import Card from '../Card';
import useAuthStore from '../../../stores/authStore';
import { loadSetupProfile } from '../../../utils/setupProfile';
import {
  isPayConfigured, estimateDayForProfile, estimateWeekSoFar, formatMoney, paidStreetMinutes,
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

  // The day's paid minutes are the app's own recorded totals, the
  // same three numbers the report's operation table shows:
  // 722 AM office + 721 street + 744 PM office. The street figure
  // is net of any assistance received today: the recorded street
  // total includes the helper's minutes, and pay counts only the
  // carrier's own time (the same rule dayPaidMinutes applies to
  // history days, so today and the week total cannot drift apart).
  const todayMinutes = (Number(reportData.officeTime722) || 0)
    + paidStreetMinutes(reportData.actualStreetTime, reportData.assistanceMinutes)
    + (Number(reportData.officeTime744) || 0);
  const today = estimateDayForProfile(profile, todayMinutes, reportData.date);
  if (!today || today.gross <= 0) return null;

  const week = estimateWeekSoFar(
    profile,
    reportData.date,
    todayMinutes,
    reportData.insights?.history || [],
  );

  return (
    <Card className="bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200">
      <div className="flex items-center gap-2 mb-3">
        <DollarSign className="w-5 h-5 text-green-700" />
        <h3 className="font-bold text-gray-900">Estimated Pay</h3>
      </div>
      <p className="text-base font-semibold text-gray-900">
        Congratulations, you made an estimated {formatMoney(today.gross)} today (before taxes).
      </p>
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
