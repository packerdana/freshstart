import { getDayType } from '../utils/holidays.js';
import { helpAdjustedStreetMinutes } from '../utils/assistance.js';
import { isManualDay } from '../utils/manualDay.js';

export function calculateRouteAverages(history) {
  if (!history || history.length === 0) {
    return {};
  }

  // Help-adjusted (Dana, Dec 17, 2026): assistance minutes back at the
  // fixed pooled 1.15x, excluded / blank-minutes help / sanity-gate
  // days out. Same cleaning as the prediction model, so the averages
  // on screen stop disagreeing with the morning number.
  // Days added by hand (checklist item 60) are pay-only and
  // never enter an average: drop them BEFORE the help adjustment
  // so its per-day indexes stay aligned with the list below.
  const ownDays = history.filter((day) => !isManualDay(day));
  const adjusted = helpAdjustedStreetMinutes(ownDays);
  const validHistory = ownDays
    .map((d, i) => ({ day: d, street: adjusted[i] }))
    .filter(({ street }) => street != null);

  // G4 fix: include all four day types so saturday and day-after-holiday
  // don't contaminate the normal average in StatsScreen.
  const byDayType = {
    normal: [],
    monday: [],
    saturday: [],
    'day-after-holiday': [],
  };

  validHistory.forEach(({ day, street: streetTimeMinutes }) => {

    // G4 fix: use getDayType() (the same classifier used for predictions) instead of
    // a raw dayOfWeek === 1 check.  This ensures day-after-holiday and saturday are
    // classified correctly and don't bleed into the normal/monday buckets.
    const dayType = day.dayType || getDayType(day.date);
    const bucket = Object.prototype.hasOwnProperty.call(byDayType, dayType) ? dayType : 'normal';
    byDayType[bucket].push(streetTimeMinutes);
  });

  const averages = {};

  Object.keys(byDayType).forEach((type) => {
    if (byDayType[type].length > 0) {
      const avgMinutes = byDayType[type].reduce((a, b) => a + b, 0) / byDayType[type].length;
      // Store minutes to avoid confusing decimals like "7.6 hrs".
      averages[type] = Math.round(avgMinutes);
    }
  });

  return averages;
}

