import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getSpeechRecognitionCtor,
  isDictationSupported,
  mergeDictatedText,
  dictationErrorMessage,
} from '../src/utils/dictation.js';

/**
 * Dictation in the Texts composer and the day-note "What happened"
 * field (Dana, Dec 24, 2026). These tests pin the pure logic: the
 * support detection (the no-render fallback where the browser has
 * no SpeechRecognition), the text merging (dictated words append
 * to what is already typed with sane spacing and sentence
 * capitalization, and an empty chunk changes nothing, so typed
 * text can never be lost), the quiet error wording, and the
 * source-level wiring (both fields use the one button and the
 * hook, the button renders nothing unsupported, interim results
 * preview through displayValue and never commit).
 */

// --- Support detection: no constructor, no mic ---------------------------
function FakeRecognition() {}
assert.equal(getSpeechRecognitionCtor({}), null);
assert.equal(isDictationSupported({}), false);
assert.equal(getSpeechRecognitionCtor({ SpeechRecognition: FakeRecognition }), FakeRecognition);
assert.equal(isDictationSupported({ SpeechRecognition: FakeRecognition }), true);
assert.equal(getSpeechRecognitionCtor({ webkitSpeechRecognition: FakeRecognition }), FakeRecognition);
assert.equal(isDictationSupported({ webkitSpeechRecognition: FakeRecognition }), true);
// The standard name wins when both exist.
function StandardRecognition() {}
assert.equal(
  getSpeechRecognitionCtor({ SpeechRecognition: StandardRecognition, webkitSpeechRecognition: FakeRecognition }),
  StandardRecognition,
);
// A non-function value is not a constructor.
assert.equal(getSpeechRecognitionCtor({ SpeechRecognition: 'yes' }), null);
assert.equal(isDictationSupported(null), false);

// --- Merging: spacing ----------------------------------------------------
assert.equal(mergeDictatedText('', 'hello'), 'hello');
assert.equal(mergeDictatedText('Hello', 'world'), 'Hello world');
assert.equal(mergeDictatedText('Hello ', 'world'), 'Hello world'); // no double space
assert.equal(mergeDictatedText('Hello  ', 'world'), 'Hello  world'); // typed spacing kept, one join rule
assert.equal(mergeDictatedText('Hello', '  spaced   out  '), 'Hello spaced out'); // chunk whitespace collapsed
assert.equal(mergeDictatedText(null, 'hello'), 'hello');
assert.equal(mergeDictatedText(undefined, 'hello'), 'hello');

// --- Merging: sentence capitalization ------------------------------------
assert.equal(mergeDictatedText('Hello.', 'next one'), 'Hello. Next one');
assert.equal(mergeDictatedText('Hello. ', 'next one'), 'Hello. Next one');
assert.equal(mergeDictatedText('What?', 'really'), 'What? Really');
assert.equal(mergeDictatedText('Stop!', 'he left'), 'Stop! He left');
assert.equal(mergeDictatedText('He said "stop."', 'then left'), 'He said "stop." Then left');
assert.equal(mergeDictatedText('Hello,', 'world'), 'Hello, world'); // no capital after a comma

// --- Merging: an empty chunk never touches typed text --------------------
assert.equal(mergeDictatedText('Hello', ''), 'Hello');
assert.equal(mergeDictatedText('Hello', '   '), 'Hello');
assert.equal(mergeDictatedText('Hello', null), 'Hello');
assert.equal(mergeDictatedText('', ''), '');

// --- Errors: quiet words for real problems, silence for normal stops -----
assert.match(dictationErrorMessage('not-allowed'), /blocked/i);
assert.match(dictationErrorMessage('service-not-allowed'), /blocked/i);
assert.match(dictationErrorMessage('audio-capture'), /microphone/i);
assert.match(dictationErrorMessage('network'), /connection/i);
assert.equal(dictationErrorMessage('no-speech'), null);
assert.equal(dictationErrorMessage('aborted'), null);
assert.equal(dictationErrorMessage('something-else'), null);
assert.equal(dictationErrorMessage(undefined), null);

// --- Source wiring ---------------------------------------------------------
const buttonSource = readFileSync(new URL('../src/components/shared/DictationButton.jsx', import.meta.url), 'utf8');
const hookSource = readFileSync(new URL('../src/hooks/useDictation.js', import.meta.url), 'utf8');
const messagesSource = readFileSync(new URL('../src/components/screens/MessagesScreen.jsx', import.meta.url), 'utf8');
const dayNotesSource = readFileSync(new URL('../src/components/shared/DayNotes.jsx', import.meta.url), 'utf8');

// The button is glove-sized and its listening state is the strong
// one (solid red, the word Listening), per Design's pass.
assert.match(buttonSource, /min-h-\[56px\]/);
assert.match(buttonSource, /bg-red-600/);
assert.match(buttonSource, /Listening/);
assert.match(buttonSource, /aria-label="Dictate"/);

// The hook: interim previews through displayValue only, the
// committed value changes on final results, restart is capped.
assert.match(hookSource, /interimResults = true/);
assert.match(hookSource, /displayValue/);
assert.match(hookSource, /MAX_RAPID_RESTARTS/);
assert.match(hookSource, /isFinal/);

// Both fields wire the same hook and button, and render the
// field from displayValue so interim words stream in visibly.
assert.match(messagesSource, /useDictation\(\{ value: draft, onChange: setDraft \}\)/);
assert.match(messagesSource, /value=\{dictation\.displayValue\}/);
assert.match(messagesSource, /dictation\.supported &&/);
assert.match(dayNotesSource, /useDictation\(/);
assert.match(dayNotesSource, /value=\{bodyDictation\.displayValue\}/);
assert.match(dayNotesSource, /bodyDictation\.supported &&/);

console.log('dictation ok: support detection, merging, error wording, wiring');
