import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * App Help text box pin (checklist item 50; Dana reported it
 * himself through App Help on Dec 27, 2026: the text box sat too
 * low on the screen and users had to scroll down to find it).
 *
 * Cause, measured in the code: the thread panel sized itself
 * with a magic subtraction, height: calc(100dvh - 8.5rem), but
 * the chrome actually around it adds up to more than 8.5rem
 * (app header about 82px, the TEST banner about 28px on this
 * branch, the screen wrapper's 16px top padding, the fixed
 * bottom nav's 64px), so the panel overran the visible area by
 * roughly 54px and the composer, its last row, landed below
 * the fold. The screen (main) scrolled to reveal it, which is
 * the scroll Dana described. Every thread kind shared it; they
 * all render this same ThreadView.
 *
 * The fix is structural, not a better constant: the app shell
 * is exactly the dynamic viewport tall (h-dvh in App.tsx) with
 * main as the one scroller, the open-thread wrapper hands the
 * panel main's full height (h-full), the panel fills it
 * (h-full, min-h-0), the message list is the only scroller
 * (flex-1, min-h-0, overflow-y-auto), and the composer renders
 * after the list, at the panel's bottom, always on screen.
 * These pins hold that shape. Whether the box is truly in
 * reach on a phone, keyboard open included, is Dana's phone
 * check; no unit test can see a screen.
 */

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const screen = read('../src/components/screens/MessagesScreen.jsx');
const app = read('../src/App.tsx');

/* The magic height is gone from the code, for good. (The header
   comment still names it in prose, as history; these pins aim at
   the attribute itself.) */
assert.ok(
  !screen.includes("style={{ height: 'calc(100dvh - 8.5rem)' }}"),
  'thread panel no longer sizes itself off the viewport'
);
assert.ok(!screen.includes("style={{ height:"), 'thread panel carries no inline height at all');

/* The panel fills the height the shell hands it. */
assert.ok(screen.includes('flex flex-col h-full min-h-0'), 'thread panel fills its parent height');
{
  // The open-thread wrapper is what hands the panel that height.
  const openAt = screen.indexOf('if (openThread)');
  assert.ok(openAt !== -1, 'the open-thread branch exists');
  const wrapperAt = screen.indexOf('w-full h-full', openAt);
  const threadAt = screen.indexOf('<ThreadView', openAt);
  assert.ok(wrapperAt !== -1 && wrapperAt < threadAt, 'open-thread wrapper carries h-full into ThreadView');
}

/* The message list is the only scroller, and it can shrink. */
assert.ok(screen.includes('ref={scrollRef}'), 'the list keeps its scroll ref');
assert.ok(
  screen.includes('flex-1 min-h-0 overflow-y-auto'),
  'list scrolls internally and can shrink below its content'
);

/* The composer renders outside (after) the scrolling list. */
{
  const listAt = screen.indexOf('ref={scrollRef}');
  const composerAt = screen.indexOf('placeholder={isHelp', listAt);
  assert.ok(composerAt > listAt, 'composer sits after the scrolling list, not inside it');
  assert.ok(screen.includes('DictationButton'), 'dictation button still beside the composer');
  assert.ok(screen.includes('w-12 h-12 rounded-full'), 'round send button keeps its 48px target');
  assert.ok(screen.includes('rounded-full text-[15px]'), 'composer field keeps the Concept 1 pill');
}

/* The shell hands screens the dynamic viewport height. */
assert.ok(app.includes('h-dvh flex flex-col'), 'app shell is exactly the dynamic viewport tall');
assert.ok(app.includes('flex-1 min-h-0 overflow-auto'), 'main is the one scroller and sizes its children');

/* The fix has its What's New entry. */
assert.ok(read('../src/whatsNew.js').includes("id: '2026.12.35'"), 'What\u2019s New 2026.12.35 is present');

console.log('thread-composer-pin ok');
