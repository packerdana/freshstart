import { useEffect, useState } from 'react';
import Button from './Button';
import Input from './Input';
import { checkMissedDay, saveManualDay, REAL_DATA_MESSAGE } from '../../services/manualDayService';
import {
  MANUAL_DAY_KINDS,
  manualDayPaidMinutesFor,
  nsGuaranteeApplies,
} from '../../utils/manualDay';
import { getLocalDateString } from '../../utils/time';

// Add a missed day (checklist item 60, Dec 27, 2026): the entry
// form behind the button in the Paycheck section in Stats. A
// carrier who never opened the app on a day has no history row
// for it, and every pay surface silently undercounts the day;
// this form creates the real row, stamped as added by hand
// (utils/manualDay.js), so the day counts in pay everywhere and
// in nothing else. The guards live in manualDayService: one
// entry per date (saving over one edits it), and a date that
// already has real app data refuses here and points at Fix This
// Day.

function localKey(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function fmtHours(minutes) {
  return String(Number((minutes / 60).toFixed(2)));
}

export default function AddMissedDay({ routeId, onClose, onSaved }) {
  const todayKey = getLocalDateString();
  const [date, setDate] = useState(() => localKey(-1));
  const [kind, setKind] = useState('worked');
  const [hours, setHours] = useState('');
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Every date change re-checks the date: already added by hand
  // (prefill, saving updates it), real app data (refuse), or
  // open.
  useEffect(() => {
    if (!routeId || !date) return undefined;
    let cancelled = false;
    setChecking(true);
    checkMissedDay(routeId, date)
      .then((res) => {
        if (cancelled) return;
        setCheck(res);
        if (res.state === 'manual' && res.stamp) {
          setKind(res.stamp.kind);
          setHours(res.stamp.kind === 'holiday_off' ? '' : String(res.stamp.hours));
        }
      })
      .catch(() => {
        if (!cancelled) setCheck({ state: 'open', record: null });
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => { cancelled = true; };
  }, [routeId, date]);

  const hoursNum = hours === '' ? NaN : Number(hours);
  const paidMinutes = kind === 'holiday_off'
    ? manualDayPaidMinutesFor('holiday_off', 0)
    : manualDayPaidMinutesFor(kind, hoursNum);
  const guarantee = nsGuaranteeApplies(kind, hoursNum);
  const isReal = check?.state === 'real';
  const isManual = check?.state === 'manual';
  const canSave = !checking && !saving && !isReal && paidMinutes != null && date && date <= todayKey;

  const hoursLabel = kind === 'annual' || kind === 'sick'
    ? 'Hours you worked that day (0 if you took the whole day)'
    : 'Hours you worked';

  const handleSave = async () => {
    setError('');
    setSaving(true);
    try {
      await saveManualDay({
        routeId,
        date,
        kind,
        hours: kind === 'holiday_off' ? 0 : hoursNum,
      });
      if (onSaved) await onSaved();
      onClose();
    } catch (e) {
      setError(e?.message || 'That day could not be added.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-6 pb-0 shrink-0">
          <h2 className="text-xl font-bold text-gray-900 mb-1">Add a missed day</h2>
          <p className="text-sm text-gray-600">
            For a day you were paid but never opened the app. The day is added to your
            history and counts in your pay totals. It is marked Added by hand, and it
            never touches your averages, records, or predictions.
          </p>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
          <div className="space-y-3">
            <Input
              label="Date"
              type="date"
              value={date}
              max={todayKey}
              onChange={(e) => setDate(e.target.value)}
            />

            <div className="mb-4">
              <label className="label">What kind of day was it?</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
              >
                {MANUAL_DAY_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>{k.label}</option>
                ))}
              </select>
            </div>

            {kind === 'holiday_off' ? (
              <p className="text-sm text-gray-600">
                A holiday you did not work pays 8 hours of holiday leave pay.
              </p>
            ) : (
              <Input
                label={hoursLabel}
                type="number"
                step="0.25"
                min="0"
                max="16"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                helperText="Enter paid hours, the way your pay stub shows them. No lunch comes out of a day added by hand."
              />
            )}

            {guarantee && (
              <div className="p-3 border border-blue-200 rounded-lg bg-blue-50">
                <p className="text-sm text-blue-900">
                  Day-off guarantee: an NS day pays at least 8 hours, so this day
                  counts 8 paid hours even though you worked {fmtHours(hoursNum * 60)}.
                </p>
              </div>
            )}

            {isReal && (
              <div className="p-3 border border-amber-300 rounded-lg bg-amber-50">
                <p className="text-sm text-amber-900">{REAL_DATA_MESSAGE}</p>
              </div>
            )}

            {isManual && !isReal && (
              <div className="p-3 border border-blue-200 rounded-lg bg-blue-50">
                <p className="text-sm text-blue-900">
                  You already added this day by hand. Saving here updates it.
                </p>
              </div>
            )}

            {paidMinutes != null && !isReal && (
              <p className="text-sm font-semibold text-gray-900">
                This day will count {fmtHours(paidMinutes)} paid hours.
              </p>
            )}

            {error && (
              <div className="p-3 border border-red-300 rounded-lg bg-red-50">
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}
          </div>
        </div>

        <div className="p-6 pt-0 shrink-0 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button className="flex-1" onClick={handleSave} disabled={!canSave}>
            {saving ? 'Saving...' : isManual ? 'Save changes' : 'Add this day'}
          </Button>
        </div>
      </div>
    </div>
  );
}
