import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getSpeechRecognitionCtor,
  isDictationSupported,
  mergeDictatedText,
  dictationErrorMessage,
} from '../utils/dictation';

/**
 * useDictation (Dana, Dec 24, 2026): drives one SpeechRecognition
 * session for a controlled text field.
 *
 *   const dictation = useDictation({ value, onChange });
 *   <input value={dictation.displayValue} onChange={...} />
 *   {dictation.supported && <DictationButton {...dictation} />}
 *
 * `supported` is false where the browser has no SpeechRecognition;
 * callers render no mic at all then, and the field is untouched.
 *
 * Committed vs preview (Engineering's rule): final results commit
 * through onChange via mergeDictatedText. Interim results NEVER
 * touch the committed value; they ride `displayValue` only, so an
 * autosave can never persist half a sentence as final text, and
 * stopping mid-guess drops the preview and leaves exactly the
 * typed text plus the finished sentences. The typed text already
 * in the field is the base every merge builds on, so a dead mic
 * or a dead zone can never lose it.
 *
 * Chrome ends a session on its own after a pause in speech or a
 * network hiccup, so while the carrier has the mic on, onend
 * restarts it: the toggle is the only off switch, like the
 * dictation Dana uses outside the app. The restart is capped: a
 * session that keeps dying within RAPID_END_MS counts toward
 * MAX_RAPID_RESTARTS, and past the cap dictation gives up with
 * one quiet inline note instead of spinning forever on a dead
 * mic. A 'network' or 'not-allowed' error ends listening at
 * once, also with one quiet inline note, never a modal.
 *
 * Honest limit: Chrome's recognition runs through Google's
 * speech service, so dictation needs a data connection. Rural
 * dead zones will fail; the failure is graceful and typing
 * always still works. This is a browser capability, not an app
 * guarantee: an enhancement, never a dependency of sending a
 * text or saving a note.
 */

const RAPID_END_MS = 1500;
const MAX_RAPID_RESTARTS = 5;

export default function useDictation({ value, onChange }) {
  const [supported] = useState(() => isDictationSupported());
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [interim, setInterim] = useState('');
  const recognitionRef = useRef(null);
  const wantsListeningRef = useRef(false);
  const rapidEndsRef = useRef(0);
  const sessionStartRef = useRef(0);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const endListening = useCallback((note) => {
    wantsListeningRef.current = false;
    setListening(false);
    setInterim('');
    if (note) setError(note);
  }, []);

  const stop = useCallback(() => {
    endListening('');
    const rec = recognitionRef.current;
    if (rec) {
      try { rec.stop(); } catch { /* already stopped */ }
    }
  }, [endListening]);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    setError('');
    setInterim('');
    rapidEndsRef.current = 0;
    let rec = recognitionRef.current;
    if (!rec) {
      rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (event) => {
        rapidEndsRef.current = 0; // a hearing session is a healthy one
        let committed = valueRef.current || '';
        let committedChanged = false;
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = (result && result[0] && result[0].transcript) || '';
          if (result.isFinal) {
            committed = mergeDictatedText(committed, text);
            committedChanged = true;
          } else {
            interimText += text;
          }
        }
        if (committedChanged) {
          valueRef.current = committed;
          onChangeRef.current(committed);
        }
        setInterim(interimText);
      };
      rec.onerror = (event) => {
        const message = dictationErrorMessage(event && event.error);
        if (message) endListening(message);
      };
      rec.onend = () => {
        if (!wantsListeningRef.current) {
          setListening(false);
          setInterim('');
          return;
        }
        // The browser ended the session on its own. Restart, but
        // count sessions that die almost immediately: a dead mic
        // or a dead zone must not spin the restart forever.
        const livedMs = Date.now() - sessionStartRef.current;
        rapidEndsRef.current = livedMs < RAPID_END_MS ? rapidEndsRef.current + 1 : 0;
        if (rapidEndsRef.current >= MAX_RAPID_RESTARTS) {
          endListening('Dictation keeps stopping. Tap the mic to try again, or just type.');
          return;
        }
        sessionStartRef.current = Date.now();
        try {
          rec.start();
        } catch {
          endListening('');
        }
      };
      recognitionRef.current = rec;
    }
    wantsListeningRef.current = true;
    sessionStartRef.current = Date.now();
    try {
      rec.start();
    } catch { /* already running */ }
    setListening(true);
  }, [endListening]);

  const toggle = useCallback(() => {
    if (listening) stop();
    else start();
  }, [listening, start, stop]);

  useEffect(() => () => {
    wantsListeningRef.current = false;
    const rec = recognitionRef.current;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.abort(); } catch { /* nothing to abort */ }
    }
  }, []);

  // What the field should show: the committed value, with the
  // live interim guess previewed over it while listening. The
  // preview is display only; it is never the saved value.
  const displayValue = interim ? mergeDictatedText(value || '', interim) : value;

  return { supported, listening, error, toggle, displayValue };
}
