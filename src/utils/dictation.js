/**
 * Dictation helpers (Dana, Dec 24, 2026): speech to text for the
 * Texts composer and the day-note "What happened" field. Talking is
 * easier than typing on the route, so both boxes get a mic that
 * transcribes into the field, on-device in the browser, through the
 * Web Speech API. Only the resulting text is ever saved, by the
 * existing flows; nothing about the audio leaves the phone here.
 *
 * Support is Chrome-family only in practice: where the browser has
 * no SpeechRecognition (iOS Safari, Firefox), callers render no mic
 * at all and the field works exactly as it always has. The phone
 * keyboard's own dictation button still works in every field either
 * way; this mic is a convenience, never a requirement.
 *
 * Pure functions, no I/O, so scripts/test-dictation.mjs can prove
 * the support detection and the text merging.
 */

export function getSpeechRecognitionCtor(win) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  if (!w) return null;
  const ctor = w.SpeechRecognition || w.webkitSpeechRecognition || null;
  return typeof ctor === 'function' ? ctor : null;
}

export function isDictationSupported(win) {
  return getSpeechRecognitionCtor(win) !== null;
}

/**
 * Append one dictated chunk to what is already in the field.
 * - The chunk is trimmed and its internal whitespace collapsed
 *   (recognition results arrive clean, but interim rebuilds and
 *   dictated newlines should never stack up spaces).
 * - Exactly one space joins the chunk to existing text, and only
 *   when the existing text does not already end in whitespace.
 * - After a sentence end (. ! ?, allowing a closing quote or
 *   bracket), the chunk starts capitalized, so talking two
 *   sentences reads like typing two sentences.
 * An empty chunk returns the existing text untouched.
 */
export function mergeDictatedText(existing, dictated) {
  const current = existing == null ? '' : String(existing);
  const chunk = (dictated == null ? '' : String(dictated)).replace(/\s+/g, ' ').trim();
  if (!chunk) return current;
  if (!current) return chunk;
  const trimmedEnd = current.replace(/\s+$/, '');
  const afterSentence = /[.!?]["')\]]?$/.test(trimmedEnd);
  const text = afterSentence ? chunk.charAt(0).toUpperCase() + chunk.slice(1) : chunk;
  return current + (/\s$/.test(current) ? '' : ' ') + text;
}

/**
 * Quiet inline words for a recognition error, or null when the
 * error should say nothing at all (no-speech and aborted are
 * normal stops, not problems). Permission failures are the one
 * case worth words: without them the carrier just sees a mic
 * that does nothing.
 */
export function dictationErrorMessage(error) {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Mic is blocked. Allow microphone access for this site in the browser settings, or just type.';
    case 'audio-capture':
      return 'No microphone found on this device.';
    case 'network':
      return 'Dictation stopped. It needs a connection to hear you.';
    default:
      return null;
  }
}
