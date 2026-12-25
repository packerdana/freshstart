import { Mic } from 'lucide-react';

/**
 * DictationButton (Dana, Dec 24, 2026): the one mic button for
 * every dictation field, driven by useDictation. The same button,
 * same place (right beside the box), same states in the Texts
 * composer and in the day-note "What happened" field, so a carrier
 * learns it once.
 *
 * Design's pass (Dec 24, 2026):
 * - Glove-sized: the target is 56px tall minimum, the Glove Mode
 *   floor the street bar and the volume drum already use.
 * - The listening state cannot be missed in sunlight: solid red,
 *   white bold type, the word Listening, and a pulsing dot. A
 *   subtle tint would wash out; this does not (Sunlight Mode
 *   flattens pastel backgrounds only, solid red survives it).
 * - Errors are one quiet note under the button, never a modal.
 *
 * Renders only where useDictation says speech recognition exists;
 * the caller's `{supported && ...}` guard is the whole fallback.
 * Where there is no mic, there is no button, and the field works
 * exactly as it did before this existed.
 */
export default function DictationButton({ listening, error, toggle }) {
  return (
    <span className="relative inline-flex flex-shrink-0">
      <button
        type="button"
        onClick={toggle}
        aria-label="Dictate"
        aria-pressed={listening}
        className={
          listening
            ? 'inline-flex items-center gap-2 min-h-[56px] px-4 rounded-lg bg-red-600 border-2 border-red-800 text-white font-bold text-sm shadow'
            : 'inline-flex items-center gap-2 min-h-[56px] px-4 rounded-lg bg-white border border-gray-300 text-gray-700 font-medium text-sm'
        }
      >
        <Mic className="w-6 h-6 flex-shrink-0" />
        {listening ? (
          <>
            <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse flex-shrink-0" />
            <span>Listening<span className="font-normal">, tap to stop</span></span>
          </>
        ) : (
          <span>Dictate</span>
        )}
      </button>
      {error && (
        <span className="absolute right-0 top-full mt-1 w-60 z-10 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-2">
          {error}
        </span>
      )}
    </span>
  );
}
