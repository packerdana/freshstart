import { useEffect, useRef, useState } from 'react';
import { Info, Clock, KeyRound, SkipForward, Check, Plus } from 'lucide-react';
import Button from '../shared/Button';
import useRouteStore from '../../stores/routeStore';
import { saveRouteLocation } from '../../services/weatherService';
import {
  blankSetupProfile, blankSetupRoute, saveSetupProfile,
  numVal, fmtNum, minsLabel, timeLabel, dateLabel, evalLabel,
  evalToDecimalHours, logLabel, lunchLabel, rotatingNsds, parseISODate,
  nsdLabel, setupTypeToRouteType,
} from '../../utils/setupProfile';
import {
  payStepOptions, hourlyRateFor, isPayConfigured, paySummaryLabel, formatMoney,
} from '../../utils/payEstimate';

// First-login setup: the seven-step flow from the approved setup mockup
// (routewise-setup-mockup space, approved by Dana Dec 18, 2026 and
// approved for the real app Dec 22, 2026). Flow and wording follow the
// mockup; styling follows the app.
//
// Where the answers land:
// - Name, role, start time, office ZIP: the setup profile (see
//   utils/setupProfile) — office ZIP also becomes each route's weather
//   ZIP below. Start time also goes on every route created here.
// - Route number / type / deliveries / base parcels / evaluated times:
//   the routes row, through the same createRoute path as Create Route.
//   Deliveries are written to the routes `stops` column: that is the
//   per-route count the app already reads for cased boxholder credit
//   (predictionService adds one piece per count), and the settled design
//   says deliveries, not stops, are what count.
// - Route ZIP / office ZIP: the route's weather location, through
//   saveRouteLocation (weather_zip / weather_lat / weather_lon).
// - Base parcels "Don't know": base_parcels stays null, so no average is
//   ever put on a 3996 as a base (Reason3996Modal only fires with a real
//   base). The choice itself is kept in the profile's routeExtras.
// - Collections, pickups, latest collection, mix split: no routes
//   columns exist, so they are kept in the profile's routeExtras.
// - Lunch choice: on the profile; routes keep the app's lunch length
//   (the setup passes 0 for "No lunch", which routeManagementService
//   normalizes to its 30-minute default, and the lunch timer itself is
//   a fixed 30 minutes in breakStore).
// Drafts live in memory until Finish, exactly like the mockup: nothing
// is written to the account until the carrier taps Finish setup.

const STEP_NAMES = { 1: 'About you', 2: 'Your day', 3: 'Your route', 4: 'Route numbers', 5: 'Your routes', 6: 'Schedule', 7: 'Review' };

const inputCls = (invalid) =>
  `w-full px-3 py-2.5 border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 ${invalid ? 'border-red-500 ring-2 ring-red-300' : 'border-gray-300'}`;

function Why({ children }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-3.5 mb-5 text-sm text-gray-700">
      <Info size={18} className="shrink-0 text-blue-600 mt-0.5" />
      <div>{children}</div>
    </div>
  );
}

function FieldLabel({ htmlFor, children, optional, required }) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-semibold text-gray-800">
      {children}{' '}
      {required ? <span className="text-red-600">*</span> : null}
      {optional ? <span className="text-xs font-normal text-gray-500">optional</span> : null}
    </label>
  );
}

function Hint({ children }) {
  return <p className="text-xs text-gray-500 mt-1 mb-2">{children}</p>;
}

function Chips({ options, value, onPick }) {
  return (
    <div className="flex flex-wrap gap-2" role="group">
      {options.map((o) => {
        const v = Array.isArray(o) ? o[0] : o;
        const l = Array.isArray(o) ? o[1] : o;
        const on = value === v;
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? '' : v)}
            className={`px-4 py-2.5 rounded-full border text-sm font-medium transition-colors ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-blue-400'}`}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}

function OptionCards({ options, value, onPick }) {
  return (
    <div className="space-y-2">
      {options.map((o) => {
        const on = value === o[0];
        return (
          <button
            key={o[0]}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? '' : o[0])}
            className={`w-full flex gap-3 text-left p-3.5 rounded-xl border transition-colors ${on ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-gray-300 bg-white hover:border-blue-400'}`}
          >
            <span className={`mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 flex items-center justify-center ${on ? 'border-blue-600' : 'border-gray-400'}`}>
              {on ? <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> : null}
            </span>
            <span>
              <span className="block text-sm font-semibold text-gray-900">{o[1]}</span>
              {o[2] ? <span className="block text-xs text-gray-600 mt-0.5">{o[2]}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Payoff previews (mockup wording) ---------- */

function BoxholderPayoff({ draft }) {
  const d = numVal(draft.deliveries);
  if (!d) {
    return (
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">What this unlocks</p>
        <p className="text-sm text-gray-700 mt-1">Enter your deliveries and RouteWise will know exactly what one cased boxholder is worth, in pieces and in time. No more guessing on a heavy coverage day.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-blue-700">Boxholder credit</p>
      <p className="text-base font-semibold text-gray-900 mt-1">One cased boxholder = <span className="font-mono">{fmtNum(d)}</span> pieces</p>
      <div className="grid grid-cols-2 gap-3 mt-3">
        <div className="rounded-lg bg-white border border-blue-100 p-3">
          <p className="text-lg font-bold text-gray-900">{minsLabel(d / 18)}</p>
          <p className="text-xs text-gray-600">Letter-size, at 18 a minute</p>
        </div>
        <div className="rounded-lg bg-white border border-blue-100 p-3">
          <p className="text-lg font-bold text-gray-900">{minsLabel(d / 8)}</p>
          <p className="text-xs text-gray-600">Flat-size, at 8 a minute</p>
        </div>
      </div>
      <p className="text-sm text-gray-700 mt-3">Standard casing credit. RouteWise can also learn your actual casing pace from real days, so the morning number fits you.</p>
    </div>
  );
}

function ParcelPayoff({ draft, demoParcels, setDemoParcels }) {
  const base = numVal(draft.baseParcels);
  if (draft.baseUnknown) {
    return (
      <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-blue-700">Your average, not a base</p>
        <p className="text-base font-semibold text-gray-900 mt-1">Two weeks of real days, then we will tell you your average.</p>
        <p className="text-sm text-gray-700 mt-2">RouteWise averages the parcels you actually carry on this route, shows you the number, and goes by that to judge a light day from a heavy one. It will call it your <b>average</b>, never your base, and it will not put it on a 3996 as a base. Only a real evaluated base belongs there.</p>
        <p className="text-sm text-gray-700 mt-2">Find your base on your evaluation later? Drop it in any time and the 3996 line switches on.</p>
      </div>
    );
  }
  if (!base) {
    return (
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">What this unlocks</p>
        <p className="text-sm text-gray-700 mt-1">Parcels over base is one of the cleanest lines on a 3996, but only with a real evaluated base. Do not know yours? Tap "Don't know" and the app will learn your average instead. You do not have to ask your supervisor.</p>
      </div>
    );
  }
  const demo = demoParcels == null ? base + 27 : demoParcels;
  const today = parseFloat(demo);
  const diff = isFinite(today) ? today - base : null;
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-blue-700">Your 3996 line, try it</p>
      <p className="text-base font-semibold text-gray-900 mt-1">Base is <span className="font-mono">{fmtNum(base)}</span> parcels</p>
      <div className="flex items-center gap-3 mt-3">
        <label htmlFor="demoParcels" className="text-sm text-gray-700">Parcels today</label>
        <input
          id="demoParcels"
          type="number"
          inputMode="numeric"
          min="0"
          value={demo}
          onChange={(e) => setDemoParcels(e.target.value)}
          className="w-24 px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {diff != null && diff > 0 ? <span className="text-sm font-bold text-red-600">+{fmtNum(diff)} over base</span> : null}
        {diff != null && diff < 0 ? <span className="text-sm font-bold text-green-700">{fmtNum(Math.abs(diff))} under base</span> : null}
        {diff === 0 ? <span className="text-sm font-bold text-gray-700">Right at base</span> : null}
      </div>
      {diff != null && diff > 0 ? <p className="text-sm text-gray-700 mt-2">RouteWise can put that straight on your 3996: {fmtNum(today)} parcels, {fmtNum(diff)} over a base of {fmtNum(base)}.</p> : null}
      {diff != null && diff < 0 ? <p className="text-sm text-gray-700 mt-2">A light parcel day. Nothing for the 3996, and the morning number comes down to match.</p> : null}
      {diff === 0 ? <p className="text-sm text-gray-700 mt-2">Exactly the evaluated day, at least for parcels.</p> : null}
    </div>
  );
}

/* ---------- Route card (steps 5 and 7, mockup wording) ---------- */

function RouteCard({ route, index, withActions, onEdit, onRemove }) {
  const facts = [];
  if (numVal(route.deliveries)) facts.push(<span key="d"><b>{fmtNum(numVal(route.deliveries))}</b> deliveries</span>);
  if (numVal(route.baseParcels)) facts.push(<span key="b">base <b>{fmtNum(numVal(route.baseParcels))}</b> parcels</span>);
  if (route.zip) facts.push(<span key="z">ZIP <b>{route.zip}</b></span>);
  const eo = evalLabel(route.evalOfficeH, route.evalOfficeM);
  const es = evalLabel(route.evalStreetH, route.evalStreetM);
  if (eo || es) facts.push(<span key="e">evaluated <b>{[eo && eo + ' office', es && es + ' street'].filter(Boolean).join(', ')}</b></span>);

  const mixText = route.type === 'Mix' && (route.mixMounted || route.mixWalking || route.mixCbu)
    ? ' · ' + [route.mixMounted && route.mixMounted + '% mounted', route.mixWalking && route.mixWalking + '% walking', route.mixCbu && route.mixCbu + '% CBU'].filter(Boolean).join(', ')
    : '';

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 mb-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-lg font-bold font-mono text-gray-900">{route.number || 'Route'}</span>
          {route.type ? <span className="text-sm text-gray-500">{route.type}{mixText}</span> : null}
        </div>
        {withActions ? (
          <span className="flex gap-3 shrink-0">
            <button type="button" className="text-sm font-medium text-blue-700" onClick={() => onEdit(index)}>Edit</button>
            <button type="button" className="text-sm font-medium text-red-600" onClick={() => onRemove(index)}>Remove</button>
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-700 mt-2">
        {facts.length ? facts : <span>Route number only for now. That is enough to start.</span>}
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        {numVal(route.deliveries)
          ? <span className="inline-flex items-center gap-1 text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-full px-2.5 py-1"><Check size={12} /> Boxholder credit exact</span>
          : <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 bg-gray-50 border border-gray-200 rounded-full px-2.5 py-1">Boxholder credit needs deliveries</span>}
        {numVal(route.baseParcels)
          ? <span className="inline-flex items-center gap-1 text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-full px-2.5 py-1"><Check size={12} /> 3996 parcels ready</span>
          : <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 bg-gray-50 border border-gray-200 rounded-full px-2.5 py-1">{route.baseUnknown ? 'Parcel average after two weeks, not a base' : 'No base parcels yet'}</span>}
        {route.zip ? <span className="inline-flex items-center gap-1 text-xs font-medium text-green-800 bg-green-50 border border-green-200 rounded-full px-2.5 py-1"><Check size={12} /> Route weather</span> : null}
      </div>
    </div>
  );
}

/* Waypoint explanation shown on the routes step, as the mockup presents
   it. The live version of this teaching also fires on the Waypoints
   screen the first time a route is opened there (per-route flag the
   setup never touches), so the carrier meets it again in context. */
function WaypointPreview({ route, onDismiss }) {
  const name = route && route.number ? 'route ' + route.number : 'a new route';
  return (
    <section className="rounded-xl border-2 border-blue-200 bg-blue-50 p-4 mt-5" aria-label="Preview of the waypoint explanation">
      <p className="text-xs font-bold uppercase tracking-wide text-blue-700">Preview: first time you open {name}</p>
      <h2 className="text-lg font-bold text-gray-900 mt-1">Waypoints tell you how your day is going.</h2>
      <p className="text-sm text-gray-700 mt-2">A waypoint is a place you pass every time you run the route. Tap it as you get there. After a few days RouteWise knows how long each stretch usually takes, so out on the street it can tell you whether you are <b>ahead or behind</b>, and when you should finish.</p>
      <ul className="mt-3 space-y-2">
        {[['Leave the office', 'street time starts'], ['First box', 'drive out'], ['The apartments', 'about halfway'], ['Collection', 'the one with a deadline'], ['Last box', 'then back in']].map(([a, b]) => (
          <li key={a} className="flex items-baseline gap-2 text-sm">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600 shrink-0 translate-y-0.5" />
            <b className="text-gray-900">{a}</b><span className="text-gray-600">{b}</span>
          </li>
        ))}
      </ul>
      <div className="rounded-lg bg-white border border-blue-100 p-3 mt-3 text-sm text-gray-700">
        <b>Example:</b> you reached the apartments at 12:40, <span className="text-green-700 font-semibold">15 minutes ahead of usual</span> for a day this heavy. On this pace you finish around 4:20, and the collection is in no danger.
      </div>
      <div className="rounded-lg bg-white border border-blue-100 p-3 mt-2 text-sm text-gray-700">
        <b>Did not case today?</b> Start on the street. If you came in to mail somebody else cased, RouteWise captures your street time only and counts no office time against you. That is the whole day for a lot of CCAs, and it still counts.
      </div>
      <p className="text-sm text-gray-700 mt-3"><b>You do not set these up now.</b> Add a waypoint as you pass it, one tap and a name you will recognize. Three or four is plenty, and you can skip them altogether. The route still works, it just cannot tell you how the day is going until it is over.</p>
      <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 mt-2 text-sm text-gray-700">
        <b>Tip for walking routes:</b> try to put a waypoint at a parkpoint, not in the middle of a loop. You are back at the truck with your hands free, so you are not messing with your phone with your hands full.
      </div>
      <div className="flex gap-2 mt-4">
        <Button className="flex-1" onClick={onDismiss}>Add them as I go</Button>
        <Button variant="secondary" className="flex-1" onClick={onDismiss}>Not now</Button>
      </div>
    </section>
  );
}

export default function FirstLoginSetup({ user, onComplete, onSkip }) {
  const createRoute = useRouteStore((s) => s.createRoute);
  const setCurrentRoute = useRouteStore((s) => s.setCurrentRoute);

  const [step, setStep] = useState(0); // 0 welcome 1 about 2 day 3 route 4 numbers 5 routes 6 schedule 7 review 8 done
  const [profile, setProfile] = useState(blankSetupProfile);
  const [routes, setRoutes] = useState([]);
  const [draft, setDraft] = useState(blankSetupRoute);
  const [draftActive, setDraftActive] = useState(true);
  const [editingIndex, setEditingIndex] = useState(null);
  const [returnToReviewFrom, setReturnToReviewFrom] = useState(null);
  const [demoParcels, setDemoParcels] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [invalidId, setInvalidId] = useState(null);
  const [toastMsg, setToastMsg] = useState('');
  const [wpDismissed, setWpDismissed] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState('');
  const [createdIds, setCreatedIds] = useState({});
  const [savedTo, setSavedTo] = useState(null);
  const toastTimer = useRef(null);

  const toast = (msg) => {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 2400);
  };

  const setP = (key, value) => setProfile((p) => ({ ...p, [key]: value }));
  const setD = (key, value) => setDraft((d) => ({ ...d, [key]: value }));

  const go = (n) => {
    setStep(n);
    setErrorMsg('');
    setInvalidId(null);
    try { window.scrollTo(0, 0); } catch {}
  };

  /* A blocked Continue must never look like a dead button: show the
     message, scroll to it, mark the field, put the cursor in it, and
     say so. (Carried over from the mockup review.) */
  const fail = (msg, fieldId, shortMsg) => {
    setErrorMsg(msg);
    setInvalidId(fieldId || null);
    toast(shortMsg || msg);
  };

  useEffect(() => {
    if (!errorMsg) return;
    const field = invalidId ? document.getElementById(invalidId) : null;
    const box = document.getElementById('errBox');
    const target = box || field;
    if (target) { try { target.scrollIntoView({ block: 'center' }); } catch {} }
    if (field) { try { field.focus({ preventScroll: true }); } catch { try { field.focus(); } catch {} } }
  }, [errorMsg, invalidId, step]);

  const clearInvalid = (id) => {
    if (invalidId === id) { setInvalidId(null); setErrorMsg(''); }
  };

  const saveDraft = () => {
    const d = { ...draft, number: (draft.number || '').trim().toUpperCase() };
    setRoutes((prev) => {
      const next = [...prev];
      if (editingIndex != null && next[editingIndex]) next[editingIndex] = d;
      else next.push(d);
      return next;
    });
    setEditingIndex(null);
    setDraftActive(false);
    setDemoParcels(null);
  };

  const next = () => {
    if (step === 1) {
      if (!profile.name.trim()) return fail('Your name is one of the only two required answers. Everything after this can be skipped.', 'fName', 'Add your name first');
      if (returnToReviewFrom != null) { setReturnToReviewFrom(null); return go(7); }
      return go(2);
    }
    if (step === 2) {
      if (returnToReviewFrom != null) { setReturnToReviewFrom(null); return go(7); }
      if (routes.length && !draftActive) return go(5);
      return go(3);
    }
    if (step === 3) {
      if (!draft.number.trim()) return fail('A route number is the other required answer. The rest of this screen is optional.', 'fRoute', 'Add a route number first');
      setDraft((d) => ({ ...d, number: d.number.trim().toUpperCase() }));
      return go(4);
    }
    if (step === 4) { saveDraft(); return go(5); }
    if (step === 5) {
      if (!routes.length) return fail('Add at least one route to keep going. A route number alone is enough.', 'addRouteBtn', 'Add one route first');
      if (returnToReviewFrom != null) { setReturnToReviewFrom(null); return go(7); }
      return go(6);
    }
    if (step === 6) { setReturnToReviewFrom(null); return go(7); }
    if (step === 7) { return finish(); }
  };

  const back = () => {
    if (step === 1) return go(0);
    if (step === 2) return go(1);
    if (step === 3) return routes.length ? go(5) : go(2);
    if (step === 4) return go(3);
    if (step === 5) return go(2);
    if (step === 6) return go(5);
    if (step === 7) return go(6);
  };

  const gotoStep = (n) => {
    setReturnToReviewFrom(n);
    // Jumping from Review to a route step edits the first route: load
    // it into the draft so saving updates it instead of adding a
    // duplicate. (The mockup's single-draft model never had to say
    // which route an "Add" meant; with several routes, the first one
    // is the target.)
    if ((n === 3 || n === 4) && routes.length) {
      setDraft({ ...routes[0] });
      setEditingIndex(0);
      setDraftActive(true);
      setDemoParcels(null);
      return go(n);
    }
    if (n === 5 && !routes.length) {
      setDraft(blankSetupRoute());
      setEditingIndex(null);
      setDraftActive(true);
      return go(3);
    }
    go(n);
  };

  const editRoute = (i) => {
    setDraft({ ...routes[i] });
    setEditingIndex(i);
    setDraftActive(true);
    setDemoParcels(null);
    go(3);
  };

  const removeRoute = (i) => {
    const gone = routes[i] ? routes[i].number : '';
    setRoutes((prev) => prev.filter((_, x) => x !== i));
    toast(gone ? 'Route ' + gone + ' removed' : 'Route removed');
  };

  const addRoute = () => {
    setDraft(blankSetupRoute());
    setEditingIndex(null);
    setDraftActive(true);
    setDemoParcels(null);
    go(3);
  };

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    setFinishError('');
    const ids = { ...createdIds };
    const failures = [];
    for (let i = 0; i < routes.length; i++) {
      if (ids[i]) continue;
      const r = routes[i];
      try {
        const created = await createRoute({
          routeNumber: (r.number || '').trim().toUpperCase(),
          routeType: setupTypeToRouteType(r.type),
          startTime: profile.startTime || '07:30',
          // Deliveries go to the routes `stops` column, the count the
          // app reads for cased boxholder credit. See the header note.
          stops: numVal(r.deliveries) ? Math.round(numVal(r.deliveries)) : null,
          // "Don't know" leaves base_parcels null on purpose: an average
          // is never a base, and never lands on a 3996.
          baseParcels: r.baseUnknown ? null : (numVal(r.baseParcels) ? Math.round(numVal(r.baseParcels)) : null),
          tourLength: 8.5,
          lunchDuration: profile.lunch === 'none' ? 0 : 30,
          comfortStopDuration: 10,
          evaluatedOfficeTime: evalToDecimalHours(r.evalOfficeH, r.evalOfficeM),
          evaluatedStreetTime: evalToDecimalHours(r.evalStreetH, r.evalStreetM),
        });
        ids[i] = created.id;
        const zip = (r.zip || profile.officeZip || '').trim();
        if (zip) {
          // Best effort: saveRouteLocation itself falls back to this
          // device if the database write is unavailable.
          try { await saveRouteLocation(created.id, { zip }); } catch {}
        }
      } catch (e) {
        failures.push('Route ' + (r.number || '') + ': ' + (e?.message || 'could not be created'));
      }
    }
    setCreatedIds(ids);
    if (failures.length) {
      setFinishError(failures.join(' '));
      setFinishing(false);
      try { window.scrollTo(0, 0); } catch {}
      return;
    }

    const routeExtras = {};
    routes.forEach((r) => {
      routeExtras[(r.number || '').trim().toUpperCase()] = {
        collections: r.collections || '',
        pickups: r.pickups || '',
        latestCollection: r.latestCollection || '',
        baseUnknown: !!r.baseUnknown,
        zip: r.zip || '',
        mix: r.type === 'Mix'
          ? { mounted: r.mixMounted || '', walking: r.mixWalking || '', cbu: r.mixCbu || '' }
          : null,
      };
    });
    const finalProfile = {
      ...profile,
      name: profile.name.trim(),
      routeExtras,
      completedAt: new Date().toISOString(),
    };
    const landed = await saveSetupProfile(finalProfile, user?.id);
    setProfile(finalProfile);
    setSavedTo(landed);
    if (ids[0]) { try { setCurrentRoute(ids[0]); } catch {} }
    setFinishing(false);
    go(8);
  };

  const errBox = errorMsg ? (
    <div id="errBox" role="alert" className="rounded-xl border border-red-300 bg-red-50 text-red-800 text-sm font-medium px-4 py-3 mb-5">
      {errorMsg}
    </div>
  ) : null;

  const firstName = (profile.name || '').trim().split(/\s+/)[0] || 'carrier';

  /* ---------- Step 0: Welcome ---------- */
  const vWelcome = () => (
    <div>
      <h1 className="text-3xl font-bold text-gray-900">Set up RouteWise your way.</h1>
      <p className="text-base text-gray-600 mt-2">A few questions so the app can credit your work right, from a cased boxholder to parcels over base on a 3996.</p>
      <div className="rounded-2xl overflow-hidden mt-5 border border-blue-900" aria-hidden="true">
        <svg viewBox="0 0 520 190" className="w-full block">
          <rect width="520" height="190" fill="#0f2a44" />
          <g stroke="rgba(143,195,234,.22)" strokeWidth="7">
            <path d="M0 48 H520 M0 108 H520 M0 162 H520" />
            <path d="M78 0 V190 M178 0 V190 M292 0 V190 M402 0 V190" />
          </g>
          <g fill="rgba(255,255,255,.10)">
            <rect x="92" y="60" width="30" height="18" rx="3" /><rect x="130" y="60" width="20" height="18" rx="3" />
            <rect x="196" y="14" width="34" height="20" rx="3" /><rect x="240" y="14" width="22" height="20" rx="3" />
            <rect x="310" y="120" width="30" height="18" rx="3" /><rect x="350" y="120" width="20" height="18" rx="3" />
            <rect x="420" y="60" width="32" height="18" rx="3" /><rect x="16" y="120" width="28" height="18" rx="3" />
            <rect x="196" y="120" width="26" height="18" rx="3" /><rect x="420" y="14" width="26" height="18" rx="3" />
          </g>
          <path d="M38 162 H178 V108 H292 V48 H402 V108 H478" fill="none" stroke="#8fc3ea" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 9" />
          <g fill="#fff"><circle cx="38" cy="162" r="6" /><circle cx="178" cy="108" r="5" /><circle cx="292" cy="48" r="5" /><circle cx="402" cy="108" r="5" /></g>
          <circle cx="478" cy="108" r="9" fill="#e63950" stroke="#fff" strokeWidth="3" />
          <g fontFamily="monospace" fontSize="12" fontWeight="600" fill="#b9ccdd">
            <text x="30" y="184">OFFICE</text><text x="430" y="88">LAST BOX</text>
          </g>
        </svg>
      </div>
      <div className="space-y-3 mt-5">
        <div className="flex gap-3 items-start">
          <span className="rounded-full bg-blue-100 text-blue-700 p-2"><Clock size={19} /></span>
          <div><b className="text-gray-900">About two minutes</b><p className="text-sm text-gray-600">The basics go fast. The detail is there when you want it.</p></div>
        </div>
        <div className="flex gap-3 items-start">
          <span className="rounded-full bg-blue-100 text-blue-700 p-2"><KeyRound size={19} /></span>
          <div><b className="text-gray-900">Only two things required</b><p className="text-sm text-gray-600">Your name and one route number. That is the whole list.</p></div>
        </div>
        <div className="flex gap-3 items-start">
          <span className="rounded-full bg-blue-100 text-blue-700 p-2"><SkipForward size={19} /></span>
          <div><b className="text-gray-900">Skip anything</b><p className="text-sm text-gray-600">Do not know a number? Skip it. You can add it later, and the app learns as you go.</p></div>
        </div>
      </div>
      <div className="mt-6 space-y-2">
        <Button className="w-full" onClick={() => go(1)}>Start setup</Button>
        {onSkip ? (
          <button type="button" className="w-full text-sm text-gray-500 underline py-2" onClick={onSkip}>
            Skip setup for now
          </button>
        ) : null}
      </div>
    </div>
  );

  /* ---------- Step 1: About you ---------- */
  const vAbout = () => (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-3">First, who are we setting up?</h1>
      <Why><strong>Why we ask:</strong> your name goes on your day and your 3996. The rest just tunes the app to how you work.</Why>
      {errBox}
      <div className="mb-5">
        <FieldLabel htmlFor="fName" required>Your name</FieldLabel>
        <Hint>The way you want it on your 3996.</Hint>
        <input id="fName" type="text" autoComplete="name" placeholder="e.g. Jordan Miller"
          value={profile.name}
          onChange={(e) => { setP('name', e.target.value); if (e.target.value.trim()) clearInvalid('fName'); }}
          className={inputCls(invalidId === 'fName')} />
      </div>
      <div className="mb-5">
        <FieldLabel optional>You are a</FieldLabel>
        <Hint>This decides how routes get added, nothing more.</Hint>
        <div className="space-y-2">
          {[
            ['Regular', 'Regular', 'Your own route, most days'],
            ['Swing (T-6)', 'Swing (T-6)', 'A set of routes on rotation'],
            ['CCA', 'CCA', 'Wherever the day sends you'],
            ['PTF', 'PTF', 'Part-time flexible'],
          ].map((r) => {
            const on = profile.role === r[0];
            return (
              <button key={r[0]} type="button" aria-pressed={on} onClick={() => setP('role', on ? '' : r[0])}
                className={`w-full flex gap-3 text-left p-3.5 rounded-xl border transition-colors ${on ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-gray-300 bg-white hover:border-blue-400'}`}>
                <span className={`mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 flex items-center justify-center ${on ? 'border-blue-600' : 'border-gray-400'}`}>
                  {on ? <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> : null}
                </span>
                <span><span className="block text-sm font-semibold text-gray-900">{r[1]}</span>
                  <span className="block text-xs text-gray-600 mt-0.5">{r[2]}</span></span>
              </button>
            );
          })}
        </div>
        {profile.role === 'Swing (T-6)' ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 mt-3 text-sm text-gray-700">
            <b>Swing carriers:</b> add one route now and the rest as you work them, or put all five in today. Your call.
          </div>
        ) : null}
        {profile.role === 'CCA' ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 mt-3 text-sm text-gray-700">
            <b>CCAs:</b> start with the route you are on today. RouteWise will ask about a new route the first time you work it, not all at once. Come in and the mail is already cased? You can start on the street and capture street time only.
          </div>
        ) : null}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <FieldLabel htmlFor="fStart" optional>Start time</FieldLabel>
          <Hint>Your usual report time.</Hint>
          <input id="fStart" type="time" value={profile.startTime}
            onChange={(e) => setP('startTime', e.target.value)} className={inputCls(false)} />
        </div>
        <div>
          <FieldLabel htmlFor="fOfficeZip">ZIP code of your office</FieldLabel>
          <Hint>This is what weather uses. A station name will not pull a forecast. If your office has more than one ZIP, enter the ZIP of the side you work out of. You will see carriers from your whole office.</Hint>
          <input id="fOfficeZip" type="text" inputMode="numeric" maxLength={5} placeholder="54601" autoComplete="postal-code"
            value={profile.officeZip}
            onChange={(e) => setP('officeZip', e.target.value)} className={`${inputCls(false)} font-mono`} />
        </div>
      </div>
    </div>
  );

  /* ---------- Step 2: Your day ---------- */
  const vDay = () => {
    const logsBreaks = profile.logMode === 'both' || profile.logMode === 'breaks';
    return (
      <div>
        <h1 className="text-2xl font-bold text-gray-900 mb-3">Lunch and breaks, your call.</h1>
        <Why><strong>Why we ask:</strong> some carriers log every minute so street time stays clean. Some want the app to leave them alone. Both work, and you pick.</Why>
        <div className="mb-5">
          <FieldLabel>Lunch</FieldLabel>
          <div className="mt-2">
            <Chips options={[['30', '30 minutes'], ['none', 'No lunch'], ['varies', 'It varies']]} value={profile.lunch} onPick={(v) => setP('lunch', v)} />
          </div>
        </div>
        <div className="mb-5">
          <FieldLabel>Want to log lunch and breaks in the app?</FieldLabel>
          <Hint>Logging keeps breaks out of your street time. Not logging keeps the app out of your way.</Hint>
          <OptionCards
            options={[
              ['both', 'Log both', 'Tap start and end. Cleanest street time, and your breaks are on the record.'],
              ['lunch', 'Lunch only', 'The half hour is accounted for. Breaks are your business.'],
              ['breaks', 'Breaks only', 'Useful if you take no lunch but still want your breaks counted right.'],
              ['neither', "I don't want to enter my breaks and lunch", 'No prompts at all. The day just runs.'],
            ]}
            value={profile.logMode}
            onPick={(v) => setP('logMode', v)}
          />
        </div>
        {logsBreaks ? (
          <div>
            <FieldLabel htmlFor="fBreak" optional>Where do you usually take your breaks?</FieldLabel>
            <Hint>RouteWise can nudge you near your usual spot instead of in the middle of a loop.</Hint>
            <input id="fBreak" type="text" placeholder="e.g. First break after the apartments, second at Kwik Trip"
              value={profile.breakNote}
              onChange={(e) => setP('breakNote', e.target.value)} className={inputCls(false)} />
          </div>
        ) : null}
        {profile.logMode === 'neither' ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-gray-700">
            <b>Done.</b> No lunch or break prompts, ever. If you change your mind, it is one switch in Settings.
          </div>
        ) : null}
      </div>
    );
  };

  /* ---------- Step 3: Your route ---------- */
  const routeTitle = () => {
    if (editingIndex != null && routes[editingIndex]) return 'Route ' + (draft.number || routes[editingIndex].number || '');
    if (routes.length === 0) return profile.role === 'CCA' ? 'The route you are on today' : 'Your route';
    return 'Add another route';
  };

  const vRoute = () => (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-3">{routeTitle()}</h1>
      <Why><strong>The big one here is deliveries.</strong> That is how the app knows what a cased boxholder is worth, down to the piece.</Why>
      {errBox}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
        <div>
          <FieldLabel htmlFor="fRoute" required>Route number</FieldLabel>
          <Hint>The way your office writes it.</Hint>
          <input id="fRoute" type="text" placeholder="C025" autoCapitalize="characters" autoComplete="off"
            value={draft.number}
            onChange={(e) => { setD('number', e.target.value); if (e.target.value.trim()) clearInvalid('fRoute'); }}
            className={`${inputCls(invalidId === 'fRoute')} font-mono text-lg`} />
        </div>
        <div>
          <FieldLabel htmlFor="fZip" optional>ZIP</FieldLabel>
          <Hint>Only if this route runs in different weather than the office.</Hint>
          <input id="fZip" type="text" inputMode="numeric" maxLength={5} placeholder="54601" autoComplete="postal-code"
            value={draft.zip}
            onChange={(e) => setD('zip', e.target.value)} className={`${inputCls(false)} font-mono text-lg`} />
        </div>
      </div>
      <div className="mb-5">
        <FieldLabel optional>What kind of route is it?</FieldLabel>
        <div className="mt-2">
          <Chips options={['Mounted', 'Walking', 'CBU', 'Mix']} value={draft.type} onPick={(v) => setD('type', v)} />
        </div>
      </div>
      {draft.type === 'Mix' ? (
        <div className="mb-5">
          <FieldLabel optional>Rough split</FieldLabel>
          <Hint>Close is fine. This helps the app judge a snowy or heavy day. Percent of deliveries.</Hint>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="mM" className="block text-xs font-medium text-gray-600 mb-1">Mounted %</label>
              <input id="mM" type="number" inputMode="numeric" min="0" max="100" placeholder="60"
                value={draft.mixMounted} onChange={(e) => setD('mixMounted', e.target.value)} className={`${inputCls(false)} font-mono`} />
            </div>
            <div>
              <label htmlFor="mW" className="block text-xs font-medium text-gray-600 mb-1">Walking %</label>
              <input id="mW" type="number" inputMode="numeric" min="0" max="100" placeholder="25"
                value={draft.mixWalking} onChange={(e) => setD('mixWalking', e.target.value)} className={`${inputCls(false)} font-mono`} />
            </div>
            <div>
              <label htmlFor="mC" className="block text-xs font-medium text-gray-600 mb-1">CBU %</label>
              <input id="mC" type="number" inputMode="numeric" min="0" max="100" placeholder="15"
                value={draft.mixCbu} onChange={(e) => setD('mixCbu', e.target.value)} className={`${inputCls(false)} font-mono`} />
            </div>
          </div>
        </div>
      ) : null}
      <div className="mb-3">
        <FieldLabel htmlFor="fDel">Deliveries</FieldLabel>
        <Hint>Possible deliveries: boxes and units. That is the only count we need, and it drives boxholder credit.</Hint>
        <input id="fDel" type="number" inputMode="numeric" min="0" placeholder="642"
          value={draft.deliveries}
          onChange={(e) => setD('deliveries', e.target.value)} className={`${inputCls(false)} font-mono max-w-[240px]`} />
      </div>
      <p className="text-xs text-gray-600 mb-4">Do not work out stops. One CBU may be a single stop, but every unit in it still gets a boxholder, so deliveries are what count. The number is on your route evaluation if you want it exact, and close is fine to start.</p>
      <div className="mb-5"><BoxholderPayoff draft={draft} /></div>
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 mb-5">
        <p className="text-sm text-gray-800"><b>Do not add the boxholder to your volume.</b> On the Office screen there are two boxholder options. Pick the one that matches how you handled it that day.</p>
        <div className="space-y-3 mt-3">
          <div className="flex gap-3">
            <span className="h-6 w-6 shrink-0 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center">1</span>
            <div className="text-sm text-gray-700"><b className="text-gray-900">Boxholder <span className="font-normal">(3rd bundle)</span></b>
              <p>You took it to the street without casing it. RouteWise records that day separately, so it <strong>learns how much time a boxholder adds to your street time.</strong></p></div>
          </div>
          <div className="flex gap-3">
            <span className="h-6 w-6 shrink-0 rounded-full bg-blue-600 text-white text-sm font-bold flex items-center justify-center">2</span>
            <div className="text-sm text-gray-700"><b className="text-gray-900">Cased boxholder</b>
              <p>You cased it in. RouteWise gives you <strong>office time credit</strong> for casing it.</p></div>
          </div>
        </div>
        <p className="text-sm text-gray-700 mt-3">Either way, do not count those pieces in your letters or flats. If you do, you get credit twice and your estimate will run late.</p>
      </div>
      <p className="text-xs text-gray-600">Waypoints come later, not here. The first time you open this route, RouteWise explains them and you add them as you run it.</p>
    </div>
  );

  /* ---------- Step 4: Route numbers ---------- */
  const vNumbers = () => (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-3">Numbers that pay off.</h1>
      <Why><strong>All optional.</strong> Each one unlocks something specific for {draft.number || 'this route'}, and "don't know" is a fine answer.</Why>
      <div className="mb-4">
        <FieldLabel htmlFor="fBase" optional>Base parcels</FieldLabel>
        <Hint>Your evaluated parcel count, only if you know it for sure. It may be on your evaluation. If you would have to ask your supervisor, tap "Don't know" instead.</Hint>
        <div className="grid grid-cols-2 gap-3 items-stretch">
          <input id="fBase" type="number" inputMode="numeric" min="0" placeholder="18" disabled={draft.baseUnknown}
            value={draft.baseUnknown ? '' : draft.baseParcels}
            onChange={(e) => { setD('baseParcels', e.target.value); setDemoParcels(null); }}
            className={`${inputCls(false)} font-mono disabled:bg-gray-100`} />
          <button type="button" aria-pressed={draft.baseUnknown}
            onClick={() => {
              const next = !draft.baseUnknown;
              setDraft((d) => ({ ...d, baseUnknown: next, baseParcels: next ? '' : d.baseParcels }));
              setDemoParcels(null);
            }}
            className={`rounded-xl border px-4 text-sm font-semibold min-h-[54px] ${draft.baseUnknown ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>
            Don't know
          </button>
        </div>
      </div>
      <div className="mb-5">
        <ParcelPayoff draft={draft} demoParcels={demoParcels} setDemoParcels={setDemoParcels} />
      </div>
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-gray-700 mb-6">
        <b>Not asked, on purpose:</b> typical parcels and boxholders a week. RouteWise figures both out from your real days, so you are not guessing them here.
      </div>
      <h2 className="text-lg font-bold text-gray-900">Evaluated time <span className="text-xs font-normal text-gray-500">optional, only if you know it</span></h2>
      <p className="text-sm text-gray-600 mt-1 mb-4">Skip it if you do not know it. Nothing breaks. When it is in, the app can show your day against the evaluation, not against a supervisor's guess.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <div>
          <FieldLabel>Office</FieldLabel>
          <div className="flex items-center gap-2 mt-2">
            <input type="number" inputMode="numeric" min="0" placeholder="1" aria-label="Evaluated office hours"
              value={draft.evalOfficeH} onChange={(e) => setD('evalOfficeH', e.target.value)} className={`${inputCls(false)} font-mono`} />
            <span className="text-sm text-gray-600">hr</span>
            <input type="number" inputMode="numeric" min="0" max="59" placeholder="50" aria-label="Evaluated office minutes"
              value={draft.evalOfficeM} onChange={(e) => setD('evalOfficeM', e.target.value)} className={`${inputCls(false)} font-mono`} />
            <span className="text-sm text-gray-600">min</span>
          </div>
        </div>
        <div>
          <FieldLabel>Street</FieldLabel>
          <div className="flex items-center gap-2 mt-2">
            <input type="number" inputMode="numeric" min="0" placeholder="5" aria-label="Evaluated street hours"
              value={draft.evalStreetH} onChange={(e) => setD('evalStreetH', e.target.value)} className={`${inputCls(false)} font-mono`} />
            <span className="text-sm text-gray-600">hr</span>
            <input type="number" inputMode="numeric" min="0" max="59" placeholder="40" aria-label="Evaluated street minutes"
              value={draft.evalStreetM} onChange={(e) => setD('evalStreetM', e.target.value)} className={`${inputCls(false)} font-mono`} />
            <span className="text-sm text-gray-600">min</span>
          </div>
        </div>
      </div>
      <h2 className="text-lg font-bold text-gray-900">Collections and pickups <span className="text-xs font-normal text-gray-500">optional</span></h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
        <div>
          <FieldLabel htmlFor="fColl">Collections</FieldLabel>
          <input id="fColl" type="number" inputMode="numeric" min="0" placeholder="2"
            value={draft.collections} onChange={(e) => setD('collections', e.target.value)} className={`${inputCls(false)} font-mono mt-2`} />
        </div>
        <div>
          <FieldLabel htmlFor="fPick">Regular pickups</FieldLabel>
          <input id="fPick" type="number" inputMode="numeric" min="0" placeholder="1"
            value={draft.pickups} onChange={(e) => setD('pickups', e.target.value)} className={`${inputCls(false)} font-mono mt-2`} />
        </div>
      </div>
      <div className="mt-4">
        <FieldLabel htmlFor="fLatest" optional>Latest collection time</FieldLabel>
        <Hint>The app can warn you before a heavy day puts a collection at risk.</Hint>
        <input id="fLatest" type="time" value={draft.latestCollection}
          onChange={(e) => setD('latestCollection', e.target.value)} className={inputCls(false)} />
      </div>
    </div>
  );

  /* ---------- Step 5: Your routes ---------- */
  const vRoutes = () => (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-3">Your routes</h1>
      <Why><strong>Each route keeps its own numbers.</strong> Deliveries, base parcels, and evaluated time never get blended together.</Why>
      {errBox}
      {routes.map((r, i) => (
        <RouteCard key={i} route={r} index={i} withActions onEdit={editRoute} onRemove={removeRoute} />
      ))}
      <button type="button" id="addRouteBtn" onClick={addRoute}
        className={`w-full border-2 border-dashed rounded-xl py-3.5 text-sm font-semibold flex items-center justify-center gap-1 ${invalidId === 'addRouteBtn' ? 'border-red-500 text-red-700' : 'border-gray-300 text-blue-700 hover:border-blue-400'}`}>
        <Plus size={14} /> Add another route
      </button>
      {profile.role === 'Swing (T-6)' && routes.length < 5 ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 mt-4 text-sm text-gray-700">
          <b>Swing carriers:</b> you have {routes.length} of your routes in. Add the rest now, or add each one the first day you work it. Either way the app keeps them separate, because no two routes run the same.
        </div>
      ) : null}
      {profile.role === 'CCA' ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 mt-4 text-sm text-gray-700">
          <b>CCAs:</b> this list grows as you work. The first time you land on a new route, RouteWise asks these same few questions for that route, and you can still start on the street if you did not case.
        </div>
      ) : null}
      {profile.role !== 'Swing (T-6)' && profile.role !== 'CCA' && routes.length === 1 ? (
        <p className="text-xs text-gray-600 mt-4">Cover another route now and then? You can add it here, or the first day you work it.</p>
      ) : null}
      {!wpDismissed ? <WaypointPreview route={routes[0]} onDismiss={() => setWpDismissed(true)} /> : null}
    </div>
  );

  /* Pay estimator status inside the step 6 pay section: either the
     carrier is fully set up (table, step, and anniversary date, per
     Dana's ruling) or the section says plainly what is still missing
     and that no estimate appears until then. */
  const payStatusLine = () => {
    if (isPayConfigured(profile)) {
      return (
        <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2 mt-4">
          You are set: {paySummaryLabel(profile)} at {formatMoney(hourlyRateFor(profile))} an hour on the March 7, 2026 chart. Your End of Day Report will end with an estimated pay line.
        </p>
      );
    }
    const started = profile.payTable || profile.payStep || profile.payAnniversary;
    if (!started) return null;
    const missing = [];
    if (!profile.payTable) missing.push('your pay table');
    if (profile.payTable && !profile.payStep) missing.push('your step');
    if (!profile.payAnniversary) missing.push('your anniversary date');
    if (!missing.length) return null;
    return (
      <p className="text-sm text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 mt-4">
        Almost there. Add {missing.join(' and ')} and the estimated pay line switches on. Until then, no estimate appears.
      </p>
    );
  };

  /* ---------- Step 6: Schedule ---------- */
  const nsdPreview = () => {
    if (!profile.nsdNext) return null;
    const dt = parseISODate(profile.nsdNext);
    if (dt && dt.getDay() === 0) {
      return (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 mt-3 text-sm text-gray-700">
          <b>Sunday is already off.</b> Pick your next non-scheduled day besides Sunday, and RouteWise will roll it from there.
        </div>
      );
    }
    const days = rotatingNsds(profile.nsdNext, 6);
    if (!days.length) return null;
    return (
      <div>
        <p className="text-sm text-gray-600 mt-4"><b className="text-gray-900">Check the roll.</b> From that one date, your NSDs run:</p>
        <div className="flex flex-wrap gap-2 mt-2">
          {days.map((d, i) => {
            const longWeekend = (d.getDay() === 5 && days[i + 1] && days[i + 1].getDay() === 6)
              || (d.getDay() === 6 && days[i - 1] && days[i - 1].getDay() === 5);
            return (
              <span key={i} className={`inline-flex flex-col items-center rounded-lg border px-3 py-1.5 text-sm ${longWeekend ? 'border-amber-400 bg-amber-50' : 'border-gray-300 bg-white'}`}>
                <b className="text-gray-900">{d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</b>
                <small className="text-xs text-gray-500">{longWeekend ? 'long weekend' : i === 0 ? 'you picked this' : 'NSD'}</small>
              </span>
            );
          })}
        </div>
        <p className="text-xs text-gray-600 mt-2">A day later each week. When Friday and Saturday line up you get Friday, Saturday, and Sunday off, then Monday to Saturday worked, then Sunday and Monday off. Wrong by a day? Change the date above and the whole roll moves with it.</p>
      </div>
    );
  };

  const vSchedule = () => (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-3">Schedule and limits</h1>
      <Why><strong>All optional.</strong> This is for pay period totals, your NSD, and not planning overtime you should not be given.</Why>
      <div className="mb-5">
        <FieldLabel htmlFor="fPay">Pay period start</FieldLabel>
        <Hint>Pick the Saturday your current pay period started. RouteWise rolls it forward every 14 days from there.</Hint>
        <input id="fPay" type="date" value={profile.payStart}
          onChange={(e) => setP('payStart', e.target.value)} className={inputCls(false)} />
      </div>
      <div className="mb-5">
        <FieldLabel>Non-scheduled day</FieldLabel>
        <div className="mt-2">
          <Chips options={['Rotating', 'Fixed', 'No set NSD', "Don't know"]} value={profile.nsdType} onPick={(v) => setP('nsdType', v)} />
        </div>
      </div>
      {profile.nsdType === 'Rotating' ? (
        <div className="mb-5">
          <FieldLabel htmlFor="fNsdNext">Your next NSD</FieldLabel>
          <Hint>Just the next one. RouteWise rolls it a day later each week from there, long weekends included, so you never enter a rotation.</Hint>
          <input id="fNsdNext" type="date" value={profile.nsdNext}
            onChange={(e) => setP('nsdNext', e.target.value)} className={inputCls(false)} />
          {nsdPreview()}
        </div>
      ) : null}
      {profile.nsdType === 'Fixed' ? (
        <div className="mb-5">
          <FieldLabel>Your NSD</FieldLabel>
          <Hint>Same day every week.</Hint>
          <div className="mt-2">
            <Chips options={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']} value={profile.nsdDay} onPick={(v) => setP('nsdDay', v)} />
          </div>
        </div>
      ) : null}
      <div className="mb-5">
        <FieldLabel optional>Overtime list</FieldLabel>
        <Hint>So the app reads a long day the way you do.</Hint>
        <div className="mt-2">
          <Chips options={['OTDL', 'Work assignment', '8 hours only', 'Prefer not to say']} value={profile.ot} onPick={(v) => setP('ot', v)} />
        </div>
      </div>
      <div className="mb-5">
        <FieldLabel optional>Medical restriction</FieldLabel>
        <div className="mt-2">
          <Chips options={['None', 'Yes', 'Prefer not to say']} value={profile.restriction} onPick={(v) => setP('restriction', v)} />
        </div>
      </div>
      {profile.restriction === 'Yes' ? (
        <div>
          <FieldLabel htmlFor="fRestr" optional>What should the app watch for?</FieldLabel>
          <Hint>Plain words are fine. Leave the medical details out if you would rather. This only flags a day that runs past it.</Hint>
          <input id="fRestr" type="text" placeholder="e.g. No overtime off my route"
            value={profile.restrictionNote}
            onChange={(e) => setP('restrictionNote', e.target.value)} className={inputCls(false)} />
        </div>
      ) : null}
      <div className="rounded-xl border border-gray-200 bg-white p-4 mt-6">
        <h2 className="text-base font-bold text-gray-900">Your pay <span className="text-xs font-normal text-gray-500">optional</span></h2>
        <p className="text-sm text-gray-600 mt-1">Only if you want your pay calculated. Add your pay table, your step, and your anniversary date, and RouteWise ends each day with an estimated pay line, figured from your recorded hours and the NALC pay chart. The anniversary date is required: without it, no estimate appears. Skip this whole section and nothing else changes.</p>
        <div className="mt-4 mb-4">
          <FieldLabel>Pay table</FieldLabel>
          <Hint>Table 1 is a career appointment before January 12, 2013. Table 2 is January 12, 2013 or later. CCAs are on Table 3.</Hint>
          <div className="mt-1">
            <Chips
              options={[['table1', 'Table 1'], ['table2', 'Table 2'], ['cca', 'CCA (Table 3)']]}
              value={profile.payTable}
              onPick={(v) => { setP('payTable', v); setP('payStep', ''); }}
            />
          </div>
        </div>
        {profile.payTable ? (
          <div className="mb-4">
            <FieldLabel>Your step</FieldLabel>
            <div className="mt-2">
              <Chips options={payStepOptions(profile.payTable)} value={profile.payStep} onPick={(v) => setP('payStep', v)} />
            </div>
          </div>
        ) : null}
        <div className="mb-4">
          <FieldLabel>Your job on the chart</FieldLabel>
          <Hint>Carrier Technicians get the chart's extra 2.1 percent.</Hint>
          <div className="mt-1">
            <Chips
              options={[['carrier', 'City Carrier'], ['technician', 'Carrier Technician']]}
              value={profile.payRole}
              onPick={(v) => setP('payRole', v)}
            />
          </div>
        </div>
        <div>
          <FieldLabel htmlFor="fAnniv">Anniversary date</FieldLabel>
          <Hint>Your career appointment date, the date your step increases roll from. Required for the estimate.</Hint>
          <input id="fAnniv" type="date" value={profile.payAnniversary}
            onChange={(e) => setP('payAnniversary', e.target.value)} className={inputCls(false)} />
        </div>
        {payStatusLine()}
      </div>
    </div>
  );

  /* ---------- Step 7: Review ---------- */
  const capabilities = () => {
    const hasDel = routes.some((r) => numVal(r.deliveries));
    const hasBase = routes.some((r) => numVal(r.baseParcels));
    const allUnknown = routes.length && routes.every((r) => r.baseUnknown);
    const hasEval = routes.some((r) => evalLabel(r.evalOfficeH, r.evalOfficeM) || evalLabel(r.evalStreetH, r.evalStreetM));
    const hasZip = routes.some((r) => r.zip) || profile.officeZip;
    const rows = [];
    rows.push({ on: true, t: 'Morning estimate and projected return', s: 'From your route and the mail you enter each day', add: null });
    rows.push(hasDel
      ? { on: true, t: 'Exact boxholder credit', s: 'One cased boxholder counted in pieces and time', add: null }
      : { on: false, t: 'Exact boxholder credit', s: 'Boxholder (3rd bundle) is recorded separately and Cased boxholder gets office credit either way. Add deliveries and the piece count is exact.', add: 3, addLabel: 'Add deliveries' });
    rows.push(hasBase
      ? { on: true, t: '3996 parcels over base', s: 'The clean line, with a real evaluated base', add: null }
      : { on: false, t: allUnknown ? 'Parcels judged against your average' : '3996 parcels over base', s: allUnknown ? 'After two weeks of real days the app shows you your average and judges days by it. It stays an average, not a base, and never lands on a 3996.' : 'Needs an evaluated base. Do not know yours? Use the average instead, and find the base on your evaluation whenever you like.', add: 4, addLabel: allUnknown ? 'Use my base instead' : "I don't know it" });
    rows.push(hasEval
      ? { on: true, t: 'Day measured against your evaluation', s: 'Not against a guess', add: null }
      : { on: false, t: 'Day measured against your evaluation', s: 'Optional, and only if you know it. Skip it if you would have to ask.', add: 4, addLabel: 'Add evaluated time' });
    rows.push(hasZip
      ? { on: true, t: 'Route weather', s: 'From the ZIP you gave', add: null }
      : { on: false, t: 'Route weather', s: 'Needs a ZIP, yours or the office one', add: 1, addLabel: 'Add ZIP' });
    if (profile.logMode === 'neither') rows.push({ on: true, t: 'No lunch or break prompts', s: 'Like you asked', add: null });
    if (profile.nsdType === 'Rotating') rows.push({ on: true, t: 'NSD rotation', s: 'Rolls a day later each week, long weekends included', add: null });
    if (isPayConfigured(profile)) rows.push({ on: true, t: 'Estimated pay at the end of the day', s: 'From your recorded hours and the NALC pay chart, always labeled an estimate', add: null });
    return rows;
  };

  const vReview = () => {
    const caps = capabilities();
    const offH = routes.reduce((a, r) => a + (numVal(r.evalOfficeH) * 60 + numVal(r.evalOfficeM)), 0);
    const stH = routes.reduce((a, r) => a + (numVal(r.evalStreetH) * 60 + numVal(r.evalStreetM)), 0);
    const rowsKv = [
      { label: 'Name', value: profile.name || <span className="text-red-600">Missing</span>, step: 1 },
      { label: 'Role', value: profile.role || 'Not answered', step: 1 },
      { label: 'Start', value: timeLabel(profile.startTime) || 'Not answered', step: 1 },
      { label: 'Office ZIP', value: profile.officeZip || 'Not answered', step: 1 },
      { label: 'Lunch', value: (lunchLabel(profile) + (profile.lunch === 'varies' && profile.logMode === 'lunch' ? ', lunch logged' : '')) || 'Not answered', step: 2 },
      { label: 'Logging', value: logLabel(profile) || 'Not answered', step: 2 },
      { label: 'Routes', value: routes.length + ' (' + routes.map((r) => r.number).join(', ') + ')', step: 5 },
      { label: 'Deliveries', value: routes.map((r) => fmtNum(numVal(r.deliveries))).join(', ') || 'Not answered', step: 3 },
      { label: 'Base parcels', value: routes.map((r) => (r.baseUnknown ? 'Average (not a base)' : fmtNum(numVal(r.baseParcels)))).join(', ') || 'Not answered', step: 4 },
      { label: 'Evaluated', value: offH || stH ? [offH && minsLabel(offH) + ' office', stH && minsLabel(stH) + ' street'].filter(Boolean).join(', ') : 'Not answered', step: 4 },
      { label: 'NSD', value: nsdLabel(profile) || 'Not answered', step: 6 },
      { label: 'Overtime', value: profile.ot || 'Not answered', step: 6 },
      { label: 'Pay estimate', value: isPayConfigured(profile) ? paySummaryLabel(profile) : ((profile.payTable || profile.payStep || profile.payAnniversary) ? 'Not finished, no estimate yet' : 'Not answered'), step: 6 },
    ];
    return (
      <div>
        <h1 className="text-2xl font-bold text-gray-900 mb-3">Check it over{profile.name ? ', ' + firstName : ''}.</h1>
        <Why>Finish puts this in the app. Everything here can be changed later in Settings.</Why>
        {finishError ? (
          <div role="alert" className="rounded-xl border border-red-300 bg-red-50 text-red-800 text-sm font-medium px-4 py-3 mb-5">
            {finishError} Tap Finish setup to try again; routes that already saved will not be duplicated.
          </div>
        ) : null}
        <h2 className="text-base font-bold text-gray-900">What RouteWise can do for you now</h2>
        <div className="space-y-2 mt-2 mb-6">
          {caps.map((c, i) => (
            <div key={i} className={`flex gap-3 items-start rounded-xl border p-3.5 ${c.on ? 'border-green-200 bg-green-50' : 'border-gray-200 bg-white'}`}>
              <span className={`mt-0.5 h-6 w-6 shrink-0 rounded-full flex items-center justify-center ${c.on ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-500'}`}>
                {c.on ? <Check size={14} /> : <Plus size={14} />}
              </span>
              <div className="flex-1">
                <b className="text-sm text-gray-900">{c.t}</b>
                <p className="text-xs text-gray-600 mt-0.5">{c.s}</p>
              </div>
              {c.add != null ? (
                <button type="button" className="shrink-0 text-sm font-medium text-blue-700" onClick={() => gotoStep(c.add)}>{c.addLabel}</button>
              ) : null}
            </div>
          ))}
        </div>
        <h2 className="text-base font-bold text-gray-900">What you told us</h2>
        <div className="divide-y divide-gray-100 mt-1">
          {rowsKv.map((r, i) => (
            <div key={i} className="flex items-baseline gap-3 py-2.5 text-sm">
              <span className="w-28 shrink-0 text-gray-500">{r.label}</span>
              <span className="flex-1 font-semibold text-gray-900">{r.value}</span>
              <button type="button" className="shrink-0 text-blue-700 font-medium" onClick={() => gotoStep(r.step)}>Edit</button>
            </div>
          ))}
        </div>
      </div>
    );
  };

  /* ---------- Step 8: Done ---------- */
  const vDone = () => {
    const primary = routes[0];
    const rowsDone = [];
    rowsDone.push({ t: 'First', d: profile.name + ' cases ' + (primary ? primary.number : 'their route') + (profile.startTime ? ', in by ' + timeLabel(profile.startTime) : ''), time: timeLabel(profile.startTime) });
    rowsDone.push({ t: 'Morning', d: 'One number: when you should be back, from the mail you enter that day', time: 'After casing' });
    if (primary && numVal(primary.deliveries)) rowsDone.push({ t: 'Coverage day', d: 'One cased boxholder = ' + fmtNum(numVal(primary.deliveries)) + ' pieces, credited in full', time: 'On Today' });
    if (primary && numVal(primary.baseParcels)) rowsDone.push({ t: 'Heavy day', d: 'Parcels over base ' + fmtNum(numVal(primary.baseParcels)) + ', ready for the 3996', time: 'On Today' });
    if (primary && primary.baseUnknown) rowsDone.push({ t: 'Two weeks in', d: 'Your parcel average appears, labeled an average and never a base', time: 'Day 14' });
    rowsDone.push({ t: 'On the street', d: 'Add waypoints as you pass them. Three or four and the day starts talking back', time: 'First run' });
    return (
      <div>
        <h1 className="text-2xl font-bold text-gray-900">You are set{profile.name ? ', ' + firstName : ''}.</h1>
        <p className="text-base text-gray-600 mt-2">
          {savedTo === 'device'
            ? 'Your setup is saved on this device. RouteWise could not reach your account just now; nothing is lost, and your routes are ready below.'
            : 'Your setup is saved. Here is your first morning, the way the app sees it now.'}
        </p>
        <div className="space-y-2 mt-5">
          {rowsDone.map((r, i) => (
            <div key={i} className="flex gap-3 items-start rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm">
              <span className="w-10 shrink-0 text-xs font-bold uppercase tracking-wide text-blue-700 pt-0.5">{r.t}</span>
              <span className="flex-1 text-sm text-gray-800">{r.d}</span>
              <span className="shrink-0 text-xs text-gray-500 pt-0.5">{r.time}</span>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 mt-5 text-sm text-gray-700">
          <b>Anything skipped is not gone.</b> Settings has every one of these, and RouteWise will offer to learn the rest from your real days.
        </div>
        <Button className="w-full mt-6" onClick={onComplete}>Start using RouteWise</Button>
      </div>
    );
  };

  /* ---------- Shell ---------- */
  const primaryLabel = step === 7 ? (finishing ? 'Saving...' : 'Finish setup')
    : step === 4 ? 'Save route'
    : 'Continue';
  const showSkip = step === 2 || step === 4 || step === 6;
  const showNav = step >= 1 && step <= 7;

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-2xl mx-auto px-4 py-6 sm:py-10">
        {step >= 1 && step <= 7 ? (
          <div className="mb-6">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-semibold text-gray-700">{STEP_NAMES[step]}</span>
              <span className="text-xs text-gray-500">Step {step} of 7</span>
            </div>
            <div className="h-1.5 rounded-full bg-gray-200 mt-2" role="progressbar" aria-valuenow={step} aria-valuemin={1} aria-valuemax={7} aria-label={'Setup progress, step ' + step + ' of 7'}>
              <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: (step / 7) * 100 + '%' }} />
            </div>
          </div>
        ) : null}

        {step === 0 && vWelcome()}
        {step === 1 && vAbout()}
        {step === 2 && vDay()}
        {step === 3 && vRoute()}
        {step === 4 && vNumbers()}
        {step === 5 && vRoutes()}
        {step === 6 && vSchedule()}
        {step === 7 && vReview()}
        {step === 8 && vDone()}

        {showNav ? (
          <div className="flex items-center gap-3 mt-8">
            <Button variant="secondary" onClick={back} disabled={finishing}>Back</Button>
            {showSkip ? (
              <button type="button" className="text-sm text-gray-500 underline px-2" onClick={next} disabled={finishing}>Skip</button>
            ) : <span className="flex-1" />}
            <span className="flex-1" />
            <Button onClick={next} disabled={finishing}>{primaryLabel}</Button>
          </div>
        ) : null}

        {toastMsg ? (
          <div role="status" className="fixed left-1/2 -translate-x-1/2 bottom-6 bg-gray-900 text-white text-sm font-medium px-4 py-2.5 rounded-full shadow-lg z-50">
            {toastMsg}
          </div>
        ) : null}
      </div>
    </div>
  );
}
