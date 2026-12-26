import { useRef, useState } from 'react';
import {
  FILL_LEVELS,
  bucketCountsToFeet,
  feetToBucketCounts,
  normalizeBucketCounts,
} from '../../utils/bucketCount.js';
import { formatFeet } from '../../utils/volumeWheel.js';

// Bucket counting for the Today flats footage fields (board
// meeting decision 5, Dana, Dec 23, 2026). Tap a flats field's
// Buckets button and this opens: count full, three-quarter, half,
// and quarter buckets with big steppers, the footage total shows
// live, and Done commits through the exact same handler a typed
// value uses, so autosave behavior is identical and the stored
// number is the same footage typing would have produced. Flats
// fields only: letters come in trays, not buckets, so the letters
// fields never open this panel (Dana's catch, Dec 23, 2026).
//
// The panel opens seeded from the field's current value, split into
// full buckets plus one partial. Opening and closing without
// changing a count commits nothing, same contract as the drum
// wheel: the seed can never move a value by itself.
//
// Steppers are a fixed 56px, the Glove Mode minimum touch height.
// Sunlight Mode's global rules (white bg, black bold text) apply to
// the panel as-is. Typing and the Wheel drum are untouched; this is
// an addition, not a replacement.
export default function BucketCounter({ label, currentValue, onCommit, onClose }) {
  const [counts, setCounts] = useState(() => feetToBucketCounts(currentValue));
  const dirtyRef = useRef(false);

  const bump = (key, delta) => {
    dirtyRef.current = true;
    setCounts((prev) => normalizeBucketCounts({ ...prev, [key]: (prev[key] || 0) + delta }));
  };

  const clear = () => {
    dirtyRef.current = true;
    setCounts({ full: 0, threeQuarter: 0, half: 0, quarter: 0 });
  };

  const close = () => {
    if (dirtyRef.current) onCommit(bucketCountsToFeet(counts));
    onClose();
  };

  const feet = bucketCountsToFeet(counts);

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-end sm:items-center justify-center z-[60]"
      onClick={close}
    >
      <div
        className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-4 pb-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="label text-center">{label}</p>
        <p className="text-center text-6xl font-extrabold tabular-nums leading-none mb-3">
          {formatFeet(feet)}
          <span className="text-2xl font-bold text-gray-500"> ft</span>
        </p>

        <p className="text-sm text-gray-600 text-center mb-4">
          One full bucket is one foot of mail. Stack the mail into full buckets, then judge just
          the last one. Between two marks, call it the higher one.
        </p>

        <div className="space-y-2">
          {FILL_LEVELS.map(({ key, label: fillLabel, steps }) => (
            <div key={key} className="flex items-center gap-3">
              <div className="flex-1">
                <p className="font-semibold text-gray-900">{fillLabel}</p>
                <p className="text-xs text-gray-500">{formatFeet(steps * 0.25)} ft each</p>
              </div>
              <button
                type="button"
                className="btn-secondary px-4"
                style={{ height: 56 }}
                aria-label={`One fewer ${fillLabel} bucket`}
                onClick={() => bump(key, -1)}
              >
                −
              </button>
              <span className="w-10 text-center text-2xl font-extrabold tabular-nums">
                {counts[key]}
              </span>
              <button
                type="button"
                className="btn-secondary px-4"
                style={{ height: 56 }}
                aria-label={`One more ${fillLabel} bucket`}
                onClick={() => bump(key, 1)}
              >
                +
              </button>
            </div>
          ))}
        </div>

        <button type="button" className="btn-primary w-full mt-4" onClick={close}>
          Done
        </button>
        <div className="flex items-center justify-between mt-2">
          <p className="text-xs text-gray-500">Counts as footage, same as typing it.</p>
          <button type="button" className="text-xs text-gray-500 underline" onClick={clear}>
            Set to 0
          </button>
        </div>
      </div>
    </div>
  );
}
