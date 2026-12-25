import { useMemo } from 'react';
import Card from './Card';
import Button from './Button';
import { buildReasons3996 } from '../../utils/reasons3996';

// The reason wording itself lives in utils/reasons3996.js (pure, unit
// tested): the 40-reason list's form language fed by the carrier's
// logged day, including curtailed mail, cased boxholder and its size,
// day flags by name, assistance minutes, and the day's weather.
export default function Reason3996Modal({
  todayInputs,
  prediction,
  history,
  baseParcels = null,
  dayFlagDefs = [],
  weatherToday = null,
  weatherYesterday = null,
  assistanceToday = null,
  onClose,
}) {
  const reasons = useMemo(
    () => buildReasons3996({ todayInputs, prediction, history, baseParcels, dayFlagDefs, weatherToday, weatherYesterday, assistanceToday }),
    [todayInputs, prediction, history, baseParcels, dayFlagDefs, weatherToday, weatherYesterday, assistanceToday]
  );

  const text = useMemo(() => reasons.map(r => `• ${r}`).join('\n'), [reasons]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      alert('Copied 3996 reasons to clipboard');
    } catch (e) {
      // Fallback: show prompt
      window.prompt('Copy these 3996 reasons:', text);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
      <div className="w-full max-w-lg">
        <Card>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <h3 className="text-lg font-bold text-gray-900">3996 Reason Builder</h3>
              <p className="text-xs text-gray-600 mt-1">
                Suggested reasons based on today’s inputs. Edit as needed and keep it factual.
              </p>
            </div>
            <button
              onClick={onClose}
              className="text-gray-500 hover:text-gray-700 text-xl leading-none"
              aria-label="Close"
            >
              ×
            </button>
          </div>

          <div className="bg-gray-50 rounded-lg p-3 text-sm text-gray-800 whitespace-pre-line">
            {text}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button onClick={handleCopy} className="w-full">Copy</Button>
            <Button onClick={onClose} variant="secondary" className="w-full">Close</Button>
          </div>

          <p className="text-xs text-gray-500 mt-3">
            Reminder: RouteWise is a personal planning/log tool. Follow local instructions and use accurate reasons.
          </p>
        </Card>
      </div>
    </div>
  );
}
