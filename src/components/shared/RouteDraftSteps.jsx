import { Info, Check } from 'lucide-react';
import {
  numVal, fmtNum, minsLabel, evalLabel,
} from '../../utils/setupProfile';

// The route steps of first-login setup, extracted into one shared
// implementation (checklist item 55, team proposal
// add-route-setup-flow-proposal-2026-12-27.md; Dana approved
// Dec 27, 2026). FirstLoginSetup renders these for its steps 3 and
// 4, and the add-a-route flow (AddRouteFlow) renders the same steps,
// so a route is asked for the same way no matter when it is added.
// Before this extraction the app had three divergent route forms
// (CreateRouteModal, EditRouteModal, RouteSetupModal) and none of
// them matched setup.
//
// The steps are controlled: the parent owns the draft (the
// blankSetupRoute shape) and passes setD(key, value), exactly the
// setters FirstLoginSetup already used. The parents keep their own
// titles, Why boxes, error boxes, and navigation; everything about
// the route fields themselves lives here and nowhere else.

export const inputCls = (invalid) =>
  `w-full px-3 py-2.5 border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 ${invalid ? 'border-red-500 ring-2 ring-red-300' : 'border-gray-300'}`;

export function Why({ children }) {
  return (
    <div className="flex gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-3.5 mb-5 text-sm text-gray-700">
      <Info size={18} className="shrink-0 text-blue-600 mt-0.5" />
      <div>{children}</div>
    </div>
  );
}

export function FieldLabel({ htmlFor, children, optional, required }) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-semibold text-gray-800">
      {children}{' '}
      {required ? <span className="text-red-600">*</span> : null}
      {optional ? <span className="text-xs font-normal text-gray-500">optional</span> : null}
    </label>
  );
}

export function Hint({ children }) {
  return <p className="text-xs text-gray-500 mt-1 mb-2">{children}</p>;
}

export function Chips({ options, value, onPick }) {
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

/* ---------- Payoff previews (mockup wording) ---------- */

export function BoxholderPayoff({ draft }) {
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

export function ParcelPayoff({ draft, demoParcels, setDemoParcels }) {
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

/* ---------- Route card (setup steps 5 and 7, and the add flow's
   Done card, mockup wording) ---------- */

export function RouteCard({ route, index, withActions, onEdit, onRemove }) {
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

/* ---------- Step: The route (setup step 3) ----------
   Route number (the only hard stop), route ZIP, type chips
   including CBU with the Mix split, and deliveries with the live
   boxholder payoff. Parents pass their own title, Why box, and
   error box; the fields are identical everywhere. */

export function RouteDraftStep({ draft, setD, title, why, errorBox, invalidId, clearInvalid }) {
  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-3">{title}</h1>
      {why}
      {errorBox}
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
}

/* ---------- Step: Route numbers (setup step 4) ----------
   Base parcels with the "Don't know" button, evaluated office and
   street times. First-login setup also asks collections, pickups,
   and latest collection there; those answers live only in the
   profile's extras and nothing reads them per route, so the add
   flow leaves that section out (showCollections). */

export function RouteNumbersStep({ draft, setD, why, demoParcels, setDemoParcels, showCollections }) {
  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-3">Numbers that pay off.</h1>
      {why}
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
              setD('baseUnknown', next);
              if (next) setD('baseParcels', '');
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
      <div className="mb-6">
        <FieldLabel>Do you case your SPRs, or load them straight to the truck?</FieldLabel>
        <Hint>If you case them in, RouteWise gives you office time for casing them. If they go straight on the truck, it does not, here or in Percent to Standard. You can change this later in Edit Route.</Hint>
        <div className="mt-2">
          <Chips
            options={[['case', 'I case them in'], ['load', 'I load them straight to the truck']]}
            value={draft.sprHandling}
            onPick={(v) => setD('sprHandling', v)}
          />
        </div>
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
      {showCollections ? (
        <>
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
        </>
      ) : null}
    </div>
  );
}
