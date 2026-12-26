import { useEffect, useRef, useState } from 'react';
import {
  WHEEL_MAX_INDEX,
  formatFeet,
  initialStepIndex,
  jumpStepIndex,
  stepIndexToFeet,
} from '../../utils/volumeWheel.js';

// Drum wheel for the Today footage fields (Dana, Dec 22, 2026;
// design: volume-wheel-design-2026-12-22.md). Tap a footage field's
// Wheel button and this opens: the current value centered and huge,
// roll or flick in quarter-foot steps, it snaps to the quarter, and
// closing it IS the entry — the parent commits through the exact same
// handler a typed value uses, so autosave behavior is identical.
// Opening and closing without rolling changes nothing: the drum may
// OPEN at the route's recent average for an empty field, but that
// average is only committed if the carrier actually rolls or jumps.
//
// Rows are a fixed 56px — the Glove Mode minimum touch height — in
// every mode, so the drum is one big thumb surface with gloves on.
// Sunlight Mode's global rules (white bg, black bold text) apply to
// the panel as-is. Typing on the field itself is untouched; this is
// an addition, not a replacement.
const ROW_H = 56;
const VISIBLE_ROWS = 5;

export default function VolumeWheel({ label, currentValue, averageValue, onCommit, onClose }) {
  const [index, setIndex] = useState(() => initialStepIndex(currentValue, averageValue));
  const scrollRef = useRef(null);
  const dirtyRef = useRef(false);
  const readyRef = useRef(false);

  // Land the drum on its start value before any scroll event counts
  // as the carrier rolling.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = index * ROW_H;
    const raf = requestAnimationFrame(() => {
      readyRef.current = true;
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || !readyRef.current) return;
    const next = Math.min(WHEEL_MAX_INDEX, Math.max(0, Math.round(el.scrollTop / ROW_H)));
    if (next !== index) {
      dirtyRef.current = true;
      setIndex(next);
    }
  };

  const scrollToIndex = (next) => {
    const clamped = Math.min(WHEEL_MAX_INDEX, Math.max(0, next));
    dirtyRef.current = true;
    setIndex(clamped);
    scrollRef.current?.scrollTo({ top: clamped * ROW_H, behavior: 'smooth' });
  };

  const close = () => {
    if (dirtyRef.current) onCommit(stepIndexToFeet(index));
    onClose();
  };

  const values = [];
  for (let i = 0; i <= WHEEL_MAX_INDEX; i += 1) values.push(i);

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
          {formatFeet(stepIndexToFeet(index))}
          <span className="text-2xl font-bold text-gray-500"> ft</span>
        </p>

        <div className="flex items-stretch gap-3">
          <button
            type="button"
            className="btn-secondary flex-1"
            aria-label="Down one foot"
            onClick={() => scrollToIndex(jumpStepIndex(index, -1))}
          >
            −1 ft
          </button>

          <div className="relative flex-[2]">
            {/* Center band: the row inside it is the value. */}
            <div
              className="absolute left-0 right-0 top-1/2 -translate-y-1/2 border-y-4 border-blue-600 rounded pointer-events-none z-10"
              style={{ height: ROW_H }}
            />
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="rw-wheel-scroll overflow-y-auto overscroll-contain"
              style={{ height: ROW_H * VISIBLE_ROWS }}
            >
              <div style={{ height: ROW_H * ((VISIBLE_ROWS - 1) / 2) }} />
              {values.map((i) => (
                <button
                  key={i}
                  type="button"
                  className={`rw-wheel-row w-full block text-center tabular-nums ${
                    i === index ? 'text-3xl font-extrabold text-gray-900' : 'text-xl text-gray-400'
                  }`}
                  style={{ height: ROW_H }}
                  onClick={() => scrollToIndex(i)}
                >
                  {formatFeet(stepIndexToFeet(i))}
                </button>
              ))}
              <div style={{ height: ROW_H * ((VISIBLE_ROWS - 1) / 2) }} />
            </div>
          </div>

          <button
            type="button"
            className="btn-secondary flex-1"
            aria-label="Up one foot"
            onClick={() => scrollToIndex(jumpStepIndex(index, 1))}
          >
            +1 ft
          </button>
        </div>

        <button type="button" className="btn-primary w-full mt-4" onClick={close}>
          Done
        </button>
        <p className="text-xs text-gray-500 text-center mt-2">
          Turn the wheel to the quarter foot. Closing without turning changes nothing.
        </p>
      </div>
    </div>
  );
}
