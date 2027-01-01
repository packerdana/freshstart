import { useState } from 'react';
import { formatMinutesAsTime, getLocalDateString } from '../../utils/time';
import { canExceedStreetTimeLimit } from '../../utils/holidays';
import {
  EXAMINATION_PAUSES_HEADING,
  EXAMINATION_PAUSES_SCOPE_NOTE,
  EXAMINATION_BREAKS_QUESTION,
  EXAMINATION_LUNCH_QUESTION,
} from '../../utils/examinationDay';
import Card from './Card';
import Input from './Input';
import Button from './Button';

export default function RouteCompletionDialog({
  prediction,
  todayInputs,
  calculatedStreetTime = null,
  initialAuxiliaryAssistance = false,
  initialAssistanceMinutes = 0,
  review = null,
  examinationQuestions = null,
  onComplete,
  onCancel
}) {
  // FIXED: Keep street time in MINUTES and convert to hours/minutes for display
  const initialMinutes = calculatedStreetTime || 0;
  const initialHours = Math.floor(initialMinutes / 60);
  const initialMins = Math.round(initialMinutes % 60);
  
  const [streetTimeHours, setStreetTimeHours] = useState(initialHours.toString());
  const [streetTimeMinutes, setStreetTimeMinutes] = useState(initialMins.toString());
  // Default to right now, local time, so End Tour is just a tap
  // (Dana, Dec 19 2026: he was typing 5:49 PM by hand). This dialog
  // only mounts when opened, so the initializer runs at open time.
  // Still editable if he clocked out earlier.
  const [actualClockOut, setActualClockOut] = useState(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });
  const [auxiliaryAssistance, setAuxiliaryAssistance] = useState(!!initialAuxiliaryAssistance);
  const [assistanceMinutes, setAssistanceMinutes] = useState(String(initialAssistanceMinutes || ''));
  const [mailNotDelivered, setMailNotDelivered] = useState(false);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [showError, setShowError] = useState(false);
  // 30-Second End-of-Day Review: when TodayScreen passes a review, it
  // is this dialog's FIRST step (same modal, no stacked dialog). "Day
  // looks right" advances to the unchanged End Tour form below, whose
  // submit is the existing save; "Fix something" is onCancel, which
  // closes the dialog without saving anything.
  const [step, setStep] = useState(review ? 'review' : 'details');
  // The 3999 breaks/lunch questions (build .118, checklist item
  // 132): on a no-waypoints examination day there are no recorded
  // pauses and no anchor completions to read, so between the
  // review and the End Tour form the flow asks the carrier what
  // he actually took out on the route — counts only, no times,
  // scoped to the examination window. TodayScreen passes
  // examinationQuestions only for such a day, seeded with
  // whatever the recorded state already says; the answers ride
  // onComplete and become the day's pause accounting.
  const [examBreaks, setExamBreaks] = useState(
    examinationQuestions ? (examinationQuestions.breaksTaken ?? 0) : 0
  );
  const [examLunch, setExamLunch] = useState(
    examinationQuestions ? !!examinationQuestions.lunchTaken : false
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setShowError(false);

    // Convert hours and minutes to total minutes
    const hours = parseInt(streetTimeHours) || 0;
    const mins = parseInt(streetTimeMinutes) || 0;
    const totalStreetMinutes = (hours * 60) + mins;

    // VALIDATION: Hard limits to prevent unrealistic data entry
    const MAX_STREET_TIME = 720; // 12 hours (normal days)
    const MAX_STREET_TIME_PEAK = 840; // 14 hours (day-after-holiday or peak season)
    const MAX_PM_OFFICE = 60; // 1 hour
    const MAX_AM_OFFICE = 180; // 3 hours

    const validationWarnings = [];
    const today = getLocalDateString();
    const isExceptionalDay = canExceedStreetTimeLimit(today);
    const maxStreetTime = isExceptionalDay ? MAX_STREET_TIME_PEAK : MAX_STREET_TIME;
    const streetTimeLabel = isExceptionalDay ? '14-hour' : '12-hour';

    // Check street time
    if (totalStreetMinutes <= 0) {
      setShowError(true);
      return;
    }
    if (totalStreetMinutes > maxStreetTime) {
      validationWarnings.push(
        `⚠️ Street time ${hours}h ${mins}m (${totalStreetMinutes} min) exceeds ${streetTimeLabel} limit for this day.\n`
      );
    }

    // Check PM office time from prediction
    if (prediction && prediction.pmOfficeTime) {
      const pmOffice = Math.round(prediction.pmOfficeTime);
      if (pmOffice > MAX_PM_OFFICE) {
        validationWarnings.push(
          `⚠️ PM Office time ${pmOffice}m exceeds 1-hour limit.\n`
        );
      }
    }

    // Check AM office time from prediction
    if (prediction && prediction.officeTime) {
      const amOffice = Math.round(prediction.officeTime);
      if (amOffice > MAX_AM_OFFICE) {
        validationWarnings.push(
          `⚠️ AM Office time ${amOffice}m exceeds 3-hour limit.\n`
        );
      }
    }

    // If there are validation warnings, ask user to confirm
    if (validationWarnings.length > 0) {
      const message = `Data validation warnings:\n\n${validationWarnings.join('')}\nThese values will be REJECTED by the system.\n\nPlease fix them before saving.`;
      alert(message);
      return;
    }

    setLoading(true);

    try {
      await onComplete({
        streetTime: totalStreetMinutes,
        actualClockOut,
        auxiliaryAssistance,
        assistanceMinutes: auxiliaryAssistance ? (parseInt(assistanceMinutes) || 0) : 0,
        mailNotDelivered,
        notes: notes.trim() || null,
        // The 3999 answers (build .118, item 132), present only
        // when the questions were asked: TodayScreen writes them
        // onto the day's examination stamp in the same save, and
        // they drive the day's break/lunch crediting.
        ...(examinationQuestions
          ? { examinationPauses: { breaksTaken: examBreaks, lunchTaken: examLunch } }
          : {}),
      });
    } catch (error) {
      console.error('Error completing route:', error);
      console.error('Error details:', {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
        full: error
      });
      alert(`Failed to save route data: ${error.message || 'Unknown error'}. Check console for details.`);
    } finally {
      setLoading(false);
    }
  };

  if (step === 'review' && review) {
    const takenLine = (item) =>
      !item.taken ? 'Not taken' : item.minutes != null ? `Taken · ${item.minutes} min` : 'Taken';
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
        <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
          <div className="p-6 pb-0 shrink-0">
            <h2 className="text-2xl font-bold text-gray-900 mb-2">30-Second Review</h2>
            <p className="text-sm text-gray-600">
              The day as recorded. Check it before you end the tour.
            </p>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6 space-y-4">
            <div className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-gray-100 pb-3">
                <span className="text-lg font-semibold text-gray-700">Parcels</span>
                <span className="text-3xl font-extrabold text-gray-900 tabular-nums">{review.parcels}</span>
              </div>
              <div className="flex items-baseline justify-between border-b border-gray-100 pb-3">
                <span className="text-lg font-semibold text-gray-700">Street time</span>
                <span className="text-3xl font-extrabold text-gray-900 tabular-nums">
                  {formatMinutesAsTime(review.streetMinutes || 0)}
                </span>
              </div>
              {!(review.streetMinutes > 0) && (
                <p className="text-sm text-blue-600">
                  No street time recorded from the 721 timer. You can enter it on the next screen.
                </p>
              )}
              {(review.breaks || []).map((item) => (
                <div key={item.label} className="flex items-baseline justify-between border-b border-gray-100 pb-3">
                  <span className="text-lg font-semibold text-gray-700">{item.label}</span>
                  <span className={`text-xl font-bold ${item.taken ? 'text-gray-900' : 'text-gray-400'}`}>
                    {takenLine(item)}
                  </span>
                </div>
              ))}
              <div className="flex items-baseline justify-between border-b border-gray-100 pb-3">
                <span className="text-lg font-semibold text-gray-700">Lunch</span>
                <span className={`text-xl font-bold ${review.lunch?.taken ? 'text-gray-900' : 'text-gray-400'}`}>
                  {takenLine(review.lunch || {})}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 bg-white shrink-0">
            <Button
              type="button"
              onClick={() => setStep(examinationQuestions ? 'pauses' : 'details')}
              className="w-full text-lg py-4"
            >
              Day looks right
            </Button>
            <Button
              type="button"
              onClick={onCancel}
              variant="secondary"
              className="w-full"
            >
              Fix something
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'pauses' && examinationQuestions) {
    const breakOptions = [
      { value: 0, label: 'None' },
      { value: 1, label: 'One' },
      { value: 2, label: 'Two' },
    ];
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
        <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
          <div className="p-6 pb-0 shrink-0">
            <h2 className="text-2xl font-bold text-gray-900 mb-2">{EXAMINATION_PAUSES_HEADING}</h2>
            <p className="text-sm text-gray-600">{EXAMINATION_PAUSES_SCOPE_NOTE}</p>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6 space-y-6">
            <div>
              <p className="text-lg font-semibold text-gray-700 mb-3">{EXAMINATION_BREAKS_QUESTION}</p>
              <div className="grid grid-cols-3 gap-2">
                {breakOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setExamBreaks(opt.value)}
                    className={`py-3 rounded-lg border-2 text-base font-bold ${
                      examBreaks === opt.value
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-gray-300 bg-white text-gray-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-lg font-semibold text-gray-700 mb-3">{EXAMINATION_LUNCH_QUESTION}</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: true, label: 'Yes' },
                  { value: false, label: 'No' },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setExamLunch(opt.value)}
                    className={`py-3 rounded-lg border-2 text-base font-bold ${
                      examLunch === opt.value
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-gray-300 bg-white text-gray-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 bg-white shrink-0">
            <Button
              type="button"
              onClick={() => setStep('details')}
              className="w-full text-lg py-4"
            >
              Continue
            </Button>
            <Button
              type="button"
              onClick={() => setStep(review ? 'review' : 'details')}
              variant="secondary"
              className="w-full"
            >
              Back
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-6 pb-0 shrink-0">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">End Tour</h2>
          <p className="text-sm text-gray-600">
            Record your actual route completion data for better future predictions
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6 space-y-4">
            {prediction && prediction.streetTime && prediction.clockOutTime && (
              <Card className="bg-blue-50 border border-blue-200">
                <h3 className="text-sm font-bold text-blue-900 mb-3">Predicted vs. Actual</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-blue-700">Predicted Street Time:</span>
                    <span className="font-semibold text-blue-900">
                      {formatMinutesAsTime(Math.round(prediction.streetTime))}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-700">Predicted Clock Out:</span>
                    <span className="font-semibold text-blue-900">
                      {prediction.clockOutTime.toLocaleTimeString('en-US', {
                        hour: 'numeric',
                        minute: '2-digit',
                        hour12: true
                      })}
                    </span>
                  </div>
                </div>
              </Card>
            )}

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Actual Street Time *
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Input
                    label="Hours"
                    type="number"
                    value={streetTimeHours}
                    onChange={(e) => {
                      setStreetTimeHours(e.target.value);
                      setShowError(false);
                    }}
                    placeholder="0"
                    min="0"
                    max="12"
                    className={showError ? 'border-red-500' : ''}
                  />
                </div>
                <div>
                  <Input
                    label="Minutes"
                    type="number"
                    value={streetTimeMinutes}
                    onChange={(e) => {
                      setStreetTimeMinutes(e.target.value);
                      setShowError(false);
                    }}
                    placeholder="0"
                    min="0"
                    max="59"
                    className={showError ? 'border-red-500' : ''}
                  />
                </div>
              </div>
              {calculatedStreetTime > 0 ? (
                <p className="text-green-600 text-xs mt-2 flex items-center gap-1">
                  <span>✓</span> Auto-ended and calculated from 721 timer: {Math.floor(calculatedStreetTime / 60)}h {Math.round(calculatedStreetTime % 60)}m
                </p>
              ) : (
                <p className="text-blue-600 text-xs mt-2">
                  REQUIRED: Enter the actual time spent on the street (manual backup)
                </p>
              )}
              {calculatedStreetTime > 0 && (
                <p className="text-green-600 text-xs mt-1 flex items-center gap-1">
                  <span>✓</span> Street time was automatically stopped when completing route
                </p>
              )}
              {showError && (
                <p className="text-red-600 text-sm mt-1 font-semibold">
                  ⚠ Street time is required! Please enter your actual street time.
                </p>
              )}
            </div>

            <Input
              label="Actual Clock Out Time"
              type="time"
              value={actualClockOut}
              onChange={(e) => setActualClockOut(e.target.value)}
              helperText="Filled in with the current time. Change it only if you clocked out earlier."
            />

            <div className="space-y-3">
              <label className="flex items-center gap-3 p-3 border border-gray-300 rounded-lg cursor-pointer hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={auxiliaryAssistance}
                  onChange={(e) => setAuxiliaryAssistance(e.target.checked)}
                  className="w-5 h-5 text-blue-600"
                />
                <div>
                  <span className="font-semibold text-gray-900">Assistance / Gave Away Part of Route</span>
                  <p className="text-xs text-gray-600">I got help or gave away part of my route. With the minutes, this day still counts, help-adjusted.</p>
                </div>
              </label>

              {auxiliaryAssistance && (
                <Input
                  label="Minutes of your street work someone else delivered"
                  type="number"
                  value={assistanceMinutes}
                  onChange={(e) => setAssistanceMinutes(e.target.value)}
                  placeholder="60"
                  min="0"
                  helperText="All helpers combined. Street work only, not office help. Blank minutes = this day is left out of the model and averages."
                />
              )}

              <label className="flex items-center gap-3 p-3 border border-gray-300 rounded-lg cursor-pointer hover:bg-gray-50">
                <input
                  type="checkbox"
                  checked={mailNotDelivered}
                  onChange={(e) => setMailNotDelivered(e.target.checked)}
                  className="w-5 h-5 text-blue-600"
                />
                <div>
                  <span className="font-semibold text-gray-900">Mail Not Delivered</span>
                  <p className="text-xs text-gray-600">I brought mail back to the office</p>
                </div>
              </label>
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">
                Notes (Optional)
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any additional notes about today's route..."
                rows="3"
                className="w-full px-4 py-3 border border-gray-300 rounded-lg text-base focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              />
            </div>

          </div>

          <div className="flex gap-3 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 bg-white shrink-0">
            <Button
              type="button"
              onClick={onCancel}
              variant="secondary"
              className="flex-1"
              disabled={loading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="flex-1"
              disabled={loading}
            >
              {loading ? 'Saving...' : 'End Tour'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
