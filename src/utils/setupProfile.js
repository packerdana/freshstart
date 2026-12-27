// First-login setup profile: the answers from the setup flow that do not
// live on a routes row (carrier name, role, lunch/break logging choice,
// NSD, pay period start, overtime list, restriction, and per-route extras
// like collections that have no routes column).
//
// Storage follows the app's existing patterns, no new table:
// - Account home: Supabase auth user_metadata under `routewise_setup`
//   (authStore already refreshes `user` on USER_UPDATED, so the saved
//   profile is readable anywhere the user object is).
// - Device mirror: localStorage `rw-setup-profile:<userId>`, the same
//   device-fallback pattern the weather service uses when a database
//   write is unavailable. The mirror is written first so an answer is
//   never lost to a failed network call.
//
// Route-level answers that DO have routes columns (deliveries, base
// parcels, evaluated times, start time, lunch length, weather ZIP) are
// written to the routes row / route weather location by the setup flow
// itself; this profile only carries what has nowhere else to live.

export const SETUP_PROFILE_KEY = 'routewise_setup';
export const setupMirrorKey = (userId) => `rw-setup-profile:${userId || 'anon'}`;

export function blankSetupRoute() {
  return {
    number: '', zip: '', type: '', mixMounted: '', mixWalking: '', mixCbu: '',
    deliveries: '',
    baseParcels: '', baseUnknown: false,
    // SPR handling (Dec 27, 2026): '' = unanswered, which creates
    // as 'case', today's behavior. 'load' means the SPRs go
    // straight on the truck and are never cased.
    sprHandling: '',
    evalOfficeH: '', evalOfficeM: '', evalStreetH: '', evalStreetM: '',
    collections: '', pickups: '', latestCollection: '',
  };
}

export function blankSetupProfile() {
  return {
    version: 1,
    name: '', role: '', startTime: '', officeZip: '',
    lunch: '', logMode: '', breakNote: '',
    payStart: '', nsdType: '', nsdDay: '', nsdNext: '',
    ot: '', restriction: '', restrictionNote: '',
    // Office directory listing for in-app messaging (Dec 23, 2026;
    // tier 1, Dec 27, 2026). Default TRUE: inside your office you are
    // listed by default (Dana's rule), and a carrier can turn it off
    // in Settings. The directory itself lives in the carrier_profiles
    // table (migration 20261223000000, office groups in
    // 20261227010000); this field is the setup-profile copy of the
    // same answer. The database default flipped the same day; saved
    // answers from before are never rewritten by either default.
    directoryVisible: true,
    // The Hide switch (Dec 27, 2026): absolute scope. A hidden
    // carrier is in no directory and their direct threads freeze.
    // Kept here as the setup-profile copy of the carrier_profiles
    // answer, like directoryVisible above.
    hidden: false,
    // Pay estimator (Dec 23, 2026): all optional, and the estimate
    // exists only when table, step, AND anniversary date are all
    // present (Dana's ruling: no anniversary date, no estimate).
    // payTable is 'table1' | 'table2' | 'cca', payStep a step key
    // from utils/payEstimate, payAnniversary the career appointment
    // date (YYYY-MM-DD), payRole 'carrier' | 'technician'. Rates
    // and math live in utils/payEstimate.
    payTable: '', payStep: '', payAnniversary: '', payRole: '',
    // Office-time basis (board decision, Dec 23, 2026): which basis
    // the morning office estimate runs on. 'standard' is the 18-and-8
    // casing formula the app has always used; 'ownAverage' scales
    // the formula by the carrier's own pace from their route
    // history (utils/departPrediction officePaceFromHistory). Blank
    // or anything else reads as 'standard', and the average only
    // takes over once the route has enough usable days (5), so the
    // standard is the fallback while the average is still learning.
    officeTimeBasis: '',
    // Per-route answers with no routes column, keyed by route number:
    // { collections, pickups, latestCollection, baseUnknown, zip, mix }
    routeExtras: {},
    completedAt: null,
  };
}

export function isSetupComplete(profile) {
  return !!(profile && profile.completedAt);
}

// The carrier's chosen office-time basis, resolved: only the exact
// 'ownAverage' opts out of the standard.
export function officeTimeBasisOf(profile) {
  return profile?.officeTimeBasis === 'ownAverage' ? 'ownAverage' : 'standard';
}

export function loadSetupProfile(user) {
  const fromMeta = user?.user_metadata?.[SETUP_PROFILE_KEY];
  if (fromMeta && typeof fromMeta === 'object') {
    return { ...blankSetupProfile(), ...fromMeta, routeExtras: fromMeta.routeExtras || {} };
  }
  try {
    const raw = localStorage.getItem(setupMirrorKey(user?.id));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { ...blankSetupProfile(), ...parsed, routeExtras: parsed.routeExtras || {} };
      }
    }
  } catch {}
  return null;
}

// Save the profile. Returns 'account' when the metadata write landed,
// 'device' when only the local mirror holds it.
export async function saveSetupProfile(profile, userId) {
  try {
    localStorage.setItem(setupMirrorKey(userId), JSON.stringify(profile));
  } catch {}
  try {
    // Lazy import: this module's pure helpers are unit-tested in Node,
    // where the app's extensionless supabase import does not resolve.
    const { supabase } = await import('../lib/supabase');
    if (supabase) {
      const { error } = await supabase.auth.updateUser({
        data: { [SETUP_PROFILE_KEY]: profile },
      });
      if (!error) return 'account';
    }
  } catch {}
  return 'device';
}

/* ---------- Small formatting helpers (ported from the setup mockup) ---------- */

export function numVal(v) {
  const n = parseFloat(v);
  return isFinite(n) && n > 0 ? n : null;
}

export function fmtNum(n) {
  return Number(n).toLocaleString('en-US');
}

export function minsLabel(m) {
  const r = Math.round(m);
  if (r < 60) return r + ' min';
  const h = Math.floor(r / 60), rest = r % 60;
  return rest ? h + ' hr ' + rest + ' min' : h + ' hr';
}

export function timeLabel(t) {
  if (!t) return '';
  const p = String(t).split(':'), h = parseInt(p[0], 10), m = p[1] || '00';
  const ap = h >= 12 ? 'PM' : 'AM';
  let h12 = h % 12; if (h12 === 0) h12 = 12;
  return h12 + ':' + m + ' ' + ap;
}

export function dateLabel(d) {
  if (!d) return '';
  const p = String(d).split('-');
  const dt = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  if (isNaN(dt)) return '';
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

export function evalLabel(h, m) {
  const hh = parseInt(h, 10), mm = parseInt(m, 10);
  if (!isFinite(hh) && !isFinite(mm)) return '';
  return minsLabel((isFinite(hh) ? hh : 0) * 60 + (isFinite(mm) ? mm : 0));
}

// Evaluated H/M pair to the decimal-hours value the routes columns hold
// (RouteEvaluationModal writes the same shape). null when not provided.
export function evalToDecimalHours(h, m) {
  const hh = parseInt(h, 10), mm = parseInt(m, 10);
  if (!isFinite(hh) && !isFinite(mm)) return null;
  const total = (isFinite(hh) ? hh : 0) * 60 + (isFinite(mm) ? mm : 0);
  return total > 0 ? Math.round((total / 60) * 10000) / 10000 : null;
}

export function logLabel(profile) {
  return {
    both: 'Logging lunch and breaks',
    lunch: 'Logging lunch only',
    breaks: 'Logging breaks only',
    neither: "I don't want to enter my breaks and lunch",
  }[profile?.logMode] || '';
}

export function lunchLabel(profile) {
  return { '30': '30 minutes', none: 'No lunch', varies: 'It varies' }[profile?.lunch] || '';
}

/* ---------- Rotating NSD ----------
   On a Saturday to Friday service week. The NSD moves one weekday later
   each service week, and Sunday is always off. That is why a Friday NSD
   is followed the very next day by a Saturday NSD (the long weekend),
   and why the Saturday is followed nine days later by a Monday: Monday
   to Saturday worked, then Sunday and Monday off. Ported from the
   approved setup mockup, unchanged. */
export function parseISODate(d) {
  if (!d) return null;
  const p = String(d).split('-');
  if (p.length !== 3) return null;
  const dt = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  return isNaN(dt) ? null : dt;
}

export function rotatingNsds(iso, count) {
  const dt = parseISODate(iso);
  if (!dt || dt.getDay() === 0) return [];
  const out = [new Date(dt)];
  while (out.length < count) {
    const last = out[out.length - 1];
    let add;
    if (last.getDay() === 5) add = 1;       /* Fri -> Sat, the long weekend */
    else if (last.getDay() === 6) add = 9;  /* Sat -> Mon, after a full Mon-Sat */
    else add = 8;                           /* Mon -> Tue, Tue -> Wed, and so on */
    const nxt = new Date(last);
    nxt.setDate(nxt.getDate() + add);
    out.push(nxt);
  }
  return out;
}

export function nsdLabel(profile) {
  if (!profile) return '';
  if (profile.nsdType === 'Rotating') return profile.nsdNext ? 'Rotating, next ' + dateLabel(profile.nsdNext) : 'Rotating';
  if (profile.nsdType === 'Fixed') return profile.nsdDay ? 'Fixed, ' + profile.nsdDay : 'Fixed';
  return profile.nsdType || '';
}

// Mockup route type -> the route_type value the app stores. 'Mix' maps to
// the app's existing 'mixed'; CBU is carried as its own value (the column
// is text and RoutesScreen just displays it). No type chosen falls back
// to 'mounted', the same default Create Route uses.
export function setupTypeToRouteType(type) {
  return { Mounted: 'mounted', Walking: 'walking', CBU: 'cbu', Mix: 'mixed' }[type] || 'mounted';
}
