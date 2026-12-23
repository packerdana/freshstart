import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Check, X } from 'lucide-react';
import Button from './Button';
import { findVoiceWaypointMatch } from '../../utils/voiceWaypointMatch';

// Voice waypoint completion (TEST).
//
// PARKED — Director of Engineering decision, Dec 22, 2026 (under Dana's
// cleanup authorization of the same day): KEEP, do not delete. This is a
// finished-quality feature that is simply not wired into any screen yet;
// it costs nothing while parked (not imported, so not in the bundle).
// Finishing takes: render this button in WaypointsScreen with the
// screen's existing waypoint-completion handler, then Dana's on-phone
// check (Android Chrome speech recognition). Publish-time caveat: it
// relies on webkit SpeechRecognition, so store builds may need the
// native wrapper's speech support — a publish-phase question, not a
// reason to delete working code now.
//

// Uses the phone's built-in speech recognition (Web Speech API) — no
// external speech service, no AI, no tokens. The carrier taps the mic,
// says an address, and the transcript is matched locally against
// today's waypoints. Nothing is ever completed silently: a single
// confident match asks "Complete <address>?" with a big confirm, close
// matches offer a short tap-to-pick list, and no match says so.
export default function VoiceWaypointButton({ waypoints = [], onCompleteWaypoint, disabled = false }) {
  const [supported] = useState(
    () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
  const [listening, setListening] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const recognitionRef = useRef(null);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {}
    };
  }, []);

  if (!supported) {
    return (
      <div className="mt-3 p-3 bg-gray-50 border border-gray-200 rounded-lg flex items-start gap-2">
        <MicOff className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
        <p className="text-sm text-gray-600">
          Voice entry isn't available in this browser. Tap a waypoint to complete it.
        </p>
      </div>
    );
  }

  const startListening = () => {
    setError('');
    setResult(null);

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 3;

    recognition.onresult = (event) => {
      const transcripts = [];
      const firstResult = event.results && event.results[0];
      if (firstResult) {
        for (let i = 0; i < firstResult.length; i++) {
          const transcript = firstResult[i]?.transcript;
          if (transcript) transcripts.push(transcript);
        }
      }
      const outcome = findVoiceWaypointMatch(transcripts, waypoints);
      setResult({ ...outcome, heard: transcripts[0] || '' });
    };

    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError('Microphone is blocked. Allow microphone access for this site, then try again.');
      } else if (event.error === 'no-speech') {
        setError("Didn't catch that — no speech was heard. Tap the mic and try again.");
      } else if (event.error !== 'aborted') {
        setError("Didn't catch that. Tap the mic and try again.");
      }
    };

    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;

    try {
      recognition.start();
      setListening(true);
    } catch {
      setError('Could not start the microphone. Try again.');
    }
  };

  const handleMicTap = () => {
    if (listening) {
      try {
        recognitionRef.current?.abort();
      } catch {}
      setListening(false);
      return;
    }
    startListening();
  };

  const handleConfirm = async () => {
    if (!result || result.type !== 'single' || confirming) return;
    try {
      setConfirming(true);
      await onCompleteWaypoint(result.waypoint);
      setResult(null);
    } finally {
      setConfirming(false);
    }
  };

  const pickCandidate = (candidate) => {
    setResult({ type: 'single', waypoint: candidate.waypoint, score: candidate.score, heard: result?.heard || '' });
  };

  return (
    <div className="mt-3">
      <Button
        onClick={handleMicTap}
        variant="secondary"
        className="w-full flex items-center justify-center gap-2 py-3 text-base"
        disabled={disabled || confirming}
      >
        <Mic className="w-5 h-5" />
        {listening ? 'Listening… tap to cancel' : 'Complete a Stop by Voice'}
      </Button>
      <p className="text-xs text-gray-500 mt-1">
        {listening ? 'Say an address, like "1909 Sunset Street".' : 'Tap, say the address, then confirm the match.'}
      </p>

      {error && (
        <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
          <p className="text-sm text-amber-800">{error}</p>
        </div>
      )}

      {result && result.type === 'single' && (
        <div className="mt-2 p-3 bg-blue-50 border-2 border-blue-300 rounded-lg">
          <p className="text-sm text-blue-800">Complete this stop?</p>
          <p className="text-lg font-bold text-gray-900 mt-0.5">{result.waypoint.address}</p>
          {result.heard && <p className="text-xs text-gray-500 mt-1">Heard: "{result.heard}"</p>}
          <div className="flex gap-2 mt-3">
            <Button onClick={handleConfirm} disabled={confirming} className="flex-1 flex items-center justify-center gap-2 py-3 text-base">
              <Check className="w-5 h-5" />
              {confirming ? 'Completing…' : 'Yes, Complete It'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => setResult(null)}
              disabled={confirming}
              className="flex-1 flex items-center justify-center gap-2 py-3 text-base"
            >
              <X className="w-5 h-5" />
              Cancel
            </Button>
          </div>
        </div>
      )}

      {result && result.type === 'multiple' && (
        <div className="mt-2 p-3 bg-blue-50 border-2 border-blue-300 rounded-lg">
          <p className="text-sm text-blue-800 font-medium">Did you mean one of these?</p>
          {result.heard && <p className="text-xs text-gray-500 mt-1">Heard: "{result.heard}"</p>}
          <div className="flex flex-col gap-2 mt-3">
            {result.candidates.map((candidate) => (
              <button
                key={candidate.waypoint.id}
                onClick={() => pickCandidate(candidate)}
                className="px-3 py-3 rounded-lg border-2 border-blue-300 bg-white text-blue-900 text-base font-semibold text-left active:bg-blue-100"
              >
                {candidate.waypoint.address}
              </button>
            ))}
            <Button variant="secondary" onClick={() => setResult(null)} className="w-full py-3 text-base">
              None of these — cancel
            </Button>
          </div>
        </div>
      )}

      {result && result.type === 'already-completed' && (
        <div className="mt-2 p-3 bg-green-50 border border-green-200 rounded-lg flex items-start justify-between gap-3">
          <p className="text-sm text-green-800">
            <span className="font-semibold">{result.waypoint.address}</span> is already completed.
          </p>
          <button onClick={() => setResult(null)} className="text-green-800 text-sm font-semibold">
            OK
          </button>
        </div>
      )}

      {result && result.type === 'none' && (
        <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start justify-between gap-3">
          <div>
            <p className="text-sm text-amber-800 font-medium">Didn't catch that as one of today's stops.</p>
            {result.heard && <p className="text-xs text-amber-700 mt-1">Heard: "{result.heard}" — tap the mic and try again.</p>}
          </div>
          <button onClick={() => setResult(null)} className="text-amber-800 text-sm font-semibold">
            OK
          </button>
        </div>
      )}
    </div>
  );
}
