// Voice waypoint matching (TEST).
//
// PARKED with VoiceWaypointButton (Director of Engineering, Dec 22,
// 2026): kept deliberately, not wired into any screen yet. See the
// header note in src/components/shared/VoiceWaypointButton.jsx.
//

// Pure helpers that turn a spoken address (from the phone's built-in
// speech recognition) into a match against today's waypoints. Matching
// runs locally against the known waypoint list, so a fuzzy transcript
// only has to be close to one of today's stops — nothing is guessed:
// callers get a single confident match, a short candidate list, or no
// match at all.

const SUFFIX_MAP = {
  st: 'street', street: 'street',
  rd: 'road', road: 'road',
  ln: 'lane', lane: 'lane',
  ct: 'court', court: 'court',
  dr: 'drive', drive: 'drive',
  ave: 'avenue', avenue: 'avenue',
  blvd: 'boulevard', boulevard: 'boulevard',
  cir: 'circle', circle: 'circle',
  pl: 'place', place: 'place',
  trl: 'trail', trail: 'trail',
  hwy: 'highway', highway: 'highway',
  ter: 'terrace', terrace: 'terrace',
  pkwy: 'parkway', parkway: 'parkway',
  way: 'way',
};

const DIRECTION_MAP = {
  n: 'north', north: 'north',
  s: 'south', south: 'south',
  e: 'east', east: 'east',
  w: 'west', west: 'west',
};

const DIGIT_WORDS = {
  zero: 0, oh: 0, o: 0, one: 1, two: 2, three: 3, four: 4,
  five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};

const SMALL_WORDS = {
  ...DIGIT_WORDS,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};

const TENS_WORDS = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const ORDINAL_WORDS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
  seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11,
  twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15,
  sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19,
};

const ORDINAL_TENS_WORDS = {
  twentieth: 20, thirtieth: 30, fortieth: 40, fiftieth: 50,
  sixtieth: 60, seventieth: 70, eightieth: 80, ninetieth: 90,
};

function isNumberWord(token) {
  return (
    token in SMALL_WORDS ||
    token in TENS_WORDS ||
    token === 'hundred' ||
    token === 'thousand'
  );
}

// Standard English number parse: "one thousand nine hundred nine" -> 1909,
// "nineteen hundred nine" -> 1909, "twenty three" -> 23.
function parseNumberWords(words) {
  let total = 0;
  let current = 0;
  for (const word of words) {
    if (word in SMALL_WORDS) {
      current += SMALL_WORDS[word];
    } else if (word in TENS_WORDS) {
      current += TENS_WORDS[word];
    } else if (word === 'hundred') {
      current = (current || 1) * 100;
    } else if (word === 'thousand') {
      total += (current || 1) * 1000;
      current = 0;
    }
    // 'and' and anything else is ignored.
  }
  return total + current;
}

// If every word is a single-digit word, read them as a digit string:
// "one nine zero nine" -> "1909", "oh nine" -> "09". Otherwise null.
function digitSequence(words) {
  if (!words.length) return null;
  if (!words.every((w) => w in DIGIT_WORDS)) return null;
  return words.map((w) => String(DIGIT_WORDS[w])).join('');
}

// All plausible house numbers for a leading run of number words.
// Speech recognition may return digits, digit words, or chunked numbers
// ("nineteen oh nine"), so we generate every reasonable reading and let
// the waypoint list decide which one is real.
function houseNumberCandidates(words) {
  const clean = words.filter((w) => w !== 'and');
  const candidates = new Set();
  if (!clean.length) return [];

  const seq = digitSequence(clean);
  if (seq && clean.length >= 2) candidates.add(seq.replace(/^0+(?=\d)/, ''));

  const standard = parseNumberWords(clean);
  if (standard > 0) candidates.add(String(standard));

  // Two-chunk readings: "nineteen oh nine" -> 19 | 09 -> 1909,
  // "twenty three forty five" -> 23 | 45 -> 2345, and a lone hundreds
  // digit: "five twenty five" -> 5 | 25 -> 525.
  for (let i = 1; i < clean.length; i++) {
    const left = clean.slice(0, i);
    const right = clean.slice(i);
    const leftSeq = digitSequence(left);
    const rightSeq = digitSequence(right);
    const leftVal = leftSeq && left.length > 1 ? parseInt(leftSeq, 10) : parseNumberWords(left);
    const rightVal = rightSeq ? parseInt(rightSeq, 10) : parseNumberWords(right);
    if (leftVal >= 10 && leftVal < 100 && rightVal >= 0 && rightVal < 100) {
      candidates.add(String(leftVal * 100 + rightVal));
    }
    if (left.length === 1 && leftVal >= 1 && leftVal <= 9 && rightVal >= 0 && rightVal < 100) {
      candidates.add(String(leftVal * 100 + rightVal));
    }
  }

  return [...candidates];
}

// Normalize the street-name part of an address: expand suffixes and
// directions, and turn ordinal words ("twenty eighth", "28th") into
// plain numbers so spoken and typed forms line up.
function normalizeStreetTokens(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];

    // "twenty eighth" / "thirtieth third" -> 28 / 33
    if ((token in TENS_WORDS || token in ORDINAL_TENS_WORDS) && next && next in ORDINAL_WORDS && ORDINAL_WORDS[next] < 10) {
      const base = token in TENS_WORDS ? TENS_WORDS[token] : ORDINAL_TENS_WORDS[token];
      out.push(String(base + ORDINAL_WORDS[next]));
      i++;
      continue;
    }
    if (token in ORDINAL_TENS_WORDS) {
      out.push(String(ORDINAL_TENS_WORDS[token]));
      continue;
    }
    if (token in ORDINAL_WORDS) {
      out.push(String(ORDINAL_WORDS[token]));
      continue;
    }
    // A number word in street-name position ("Twenty Eighth Street",
    // "Five Mile Road") becomes its number. The same normalization runs
    // on stored waypoint addresses, so both sides line up.
    if (token in TENS_WORDS) {
      out.push(String(TENS_WORDS[token]));
      continue;
    }
    if (token in SMALL_WORDS) {
      out.push(String(SMALL_WORDS[token]));
      continue;
    }
    const ordinalNumeric = token.match(/^(\d+)(st|nd|rd|th)$/);
    if (ordinalNumeric) {
      out.push(ordinalNumeric[1]);
      continue;
    }
    if (SUFFIX_MAP[token]) {
      out.push(SUFFIX_MAP[token]);
      continue;
    }
    if (DIRECTION_MAP[token]) {
      out.push(DIRECTION_MAP[token]);
      continue;
    }
    out.push(token);
  }
  return out;
}

// Split any address (spoken transcript or stored waypoint) into a house
// number candidate list plus normalized street tokens.
export function parseSpokenAddress(text) {
  return parseSpokenAddressVariants(text)[0];
}

// Spoken house numbers are ambiguous ("five twenty five twenty eighth"
// is 525 + 28th), so produce one parse per plausible house-number span,
// longest first. Matching tries them all and lets the waypoint list
// decide which reading is real.
export function parseSpokenAddressVariants(text) {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (!tokens.length) return [{ houseCandidates: [], streetTokens: [], suffix: null }];

  if (/^\d+$/.test(tokens[0])) {
    return [buildParse([tokens[0].replace(/^0+(?=\d)/, '')], tokens.slice(1))];
  }

  // Collect the leading run of number words ("nineteen oh nine ...").
  let end = 0;
  while (end < tokens.length) {
    const token = tokens[end];
    if (isNumberWord(token)) {
      end++;
    } else if (token === 'and' && end > 0 && isNumberWord(tokens[end + 1])) {
      end++;
    } else {
      break;
    }
  }
  if (end === 0) return [buildParse([], tokens)];

  const parses = [];
  for (let span = end; span >= 1; span--) {
    const houseCandidates = houseNumberCandidates(tokens.slice(0, span));
    if (houseCandidates.length) {
      parses.push(buildParse(houseCandidates, tokens.slice(span)));
    }
  }
  return parses.length ? parses : [buildParse([], tokens)];
}

function buildParse(houseCandidates, restTokens) {
  const normalized = normalizeStreetTokens(restTokens);
  const suffix = normalized.length && SUFFIX_MAP[normalized[normalized.length - 1]]
    ? normalized[normalized.length - 1]
    : null;
  const streetTokens = suffix ? normalized.slice(0, -1) : normalized;

  return { houseCandidates, streetTokens, suffix };
}

function arraysEqual(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function tokensOverlap(a, b) {
  if (!a.length || !b.length) return false;
  const setB = new Set(b);
  const shared = a.filter((t) => setB.has(t)).length;
  return shared === Math.min(a.length, b.length) || shared / Math.max(a.length, b.length) >= 0.5;
}

// Score one parsed spoken address against one parsed waypoint address.
// 100 = same address, 0 = no relation. See findVoiceWaypointMatch for
// how scores become a decision.
function scoreAddress(spoken, waypoint) {
  // Non-numeric waypoint names ("Leave Post Office") only match on a
  // full normalized-string equality.
  if (!waypoint.houseCandidates.length) {
    const spokenText = [...spoken.houseCandidates, ...spoken.streetTokens, spoken.suffix].filter(Boolean).join(' ');
    const waypointText = [...waypoint.streetTokens, waypoint.suffix].filter(Boolean).join(' ');
    return spokenText && spokenText === waypointText ? 100 : 0;
  }
  if (!spoken.houseCandidates.length) return 0;

  const houseMatch = spoken.houseCandidates.includes(waypoint.houseCandidates[0]);
  const streetEqual = arraysEqual(spoken.streetTokens, waypoint.streetTokens);
  const overlap = tokensOverlap(spoken.streetTokens, waypoint.streetTokens);

  if (houseMatch && streetEqual) {
    // Suffix disagreement ("Street" vs "Road") lowers confidence a bit;
    // a missing suffix on either side is fine.
    if (spoken.suffix && waypoint.suffix && spoken.suffix !== waypoint.suffix) return 90;
    return 98;
  }
  if (houseMatch && overlap) return 82;
  if (houseMatch && spoken.streetTokens.length === 0) return 55;
  if (!houseMatch && streetEqual && spoken.streetTokens.length > 0) return 45;
  return 0;
}

// Match one or more recognition transcripts against a waypoint list.
// Returns one of:
//   { type: 'single', waypoint, score }
//   { type: 'multiple', candidates: [{ waypoint, score }] }  (pick one)
//   { type: 'already-completed', waypoint, score }
//   { type: 'none' }
export function findVoiceWaypointMatch(transcripts, waypoints) {
  const texts = (Array.isArray(transcripts) ? transcripts : [transcripts]).filter(Boolean);
  const list = Array.isArray(waypoints) ? waypoints : [];
  const pending = list.filter((w) => w && (w.status === 'pending' || !w.status));
  const completed = list.filter((w) => w && w.status === 'completed');

  let best = null;

  for (const text of texts) {
    for (const spoken of parseSpokenAddressVariants(text)) {
      const scoredPending = pending
        .map((waypoint) => ({ waypoint, score: scoreAddress(spoken, parseSpokenAddress(waypoint.address)) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);

      let outcome = { type: 'none' };
      if (scoredPending.length) {
        const [top, second] = scoredPending;
        if (top.score >= 88 && (!second || top.score - second.score >= 15)) {
          outcome = { type: 'single', waypoint: top.waypoint, score: top.score };
        } else if (top.score >= 45) {
          outcome = {
            type: 'multiple',
            candidates: scoredPending.filter((entry) => entry.score >= 45).slice(0, 4),
          };
        }
      }

      if (outcome.type === 'none') {
        const scoredCompleted = completed
          .map((waypoint) => ({ waypoint, score: scoreAddress(spoken, parseSpokenAddress(waypoint.address)) }))
          .filter((entry) => entry.score >= 88)
          .sort((a, b) => b.score - a.score);
        if (scoredCompleted.length) {
          outcome = { type: 'already-completed', waypoint: scoredCompleted[0].waypoint, score: scoredCompleted[0].score };
        }
      }

      if (outcome.type === 'single') return outcome;
      if (!best || (best.type === 'none' && outcome.type !== 'none')) best = outcome;
      // A candidate list beats an "already completed" note if both show up.
      if (best && best.type === 'already-completed' && outcome.type === 'multiple') best = outcome;
    }
  }

  return best || { type: 'none' };
}
