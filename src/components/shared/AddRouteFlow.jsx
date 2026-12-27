import { useEffect, useState } from 'react';
import { X, Check } from 'lucide-react';
import Button from './Button';
import { RouteDraftStep, RouteNumbersStep, RouteCard, Why } from './RouteDraftSteps';
import useRouteStore from '../../stores/routeStore';
import useAuthStore from '../../stores/authStore';
import {
  blankSetupRoute, loadSetupProfile, saveSetupProfile,
} from '../../utils/setupProfile';
import { saveRouteLocation } from '../../services/weatherService';
import { hasDayStartedToday } from '../../services/addRouteService';
import {
  routeDraftToCreateInput, routeDraftExtras, routeNumberError,
  routeDraftGaps, defaultDoneChoice,
} from '../../utils/addRoute';

// Add a route, guided (checklist item 55, team proposal
// add-route-setup-flow-proposal-2026-12-27.md; Dana approved
// Dec 27, 2026). Three short steps, opened from the Routes screen
// Add button and from Settings Add route:
//
// 1. The route: the shared setup route step (RouteDraftStep). The
//    route number is the only hard stop.
// 2. Numbers that pay off: the shared setup numbers step
//    (RouteNumbersStep), without the collections section (those
//    answers live only in the profile's extras and nothing reads
//    them per route). Every field optional, with a Skip all link.
// 3. Done: the setup RouteCard for the new route, what it still
//    needs and where to add it, and the switch choice.
//
// The steps and the draft-to-create mapping are first-login setup's
// own (RouteDraftSteps, utils/addRoute): this is an extraction, not
// a fourth route form. Station ZIP is never asked (a carrier-level
// fact that decides the Texts office group), pay inputs stay
// carrier-level, and the flow never asks own route vs cover route.
//
// The route is created with makeCurrent: false. Until this flow,
// creating a route switched the carrier onto it silently; here the
// Done card asks, and Stay is preselected when today is already
// started on another route.

const STEP_NAMES = { 0: 'The route', 1: 'Numbers that pay off', 2: 'Done' };

export default function AddRouteFlow({ isOpen, onClose }) {
  const user = useAuthStore((s) => s.user);
  const createRoute = useRouteStore((s) => s.createRoute);
  const setCurrentRoute = useRouteStore((s) => s.setCurrentRoute);
  const currentRouteId = useRouteStore((s) => s.currentRouteId);
  const routes = useRouteStore((s) => s.routes);

  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState(blankSetupRoute);
  const [demoParcels, setDemoParcels] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [invalidId, setInvalidId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [created, setCreated] = useState(null);
  const [createdDraft, setCreatedDraft] = useState(null);
  const [todayStarted, setTodayStarted] = useState(false);
  const [choice, setChoice] = useState('switch');

  const currentRoute = currentRouteId ? routes?.[currentRouteId] : null;
  const currentNumber = currentRoute?.routeNumber || currentRoute?.route_number || '';

  useEffect(() => {
    if (!isOpen) return;
    const p = loadSetupProfile(user);
    setProfile(p);
    // Route ZIP prefilled from the office ZIP, labeled as the
    // office's in the field hint; the carrier can clear or change it.
    setDraft({ ...blankSetupRoute(), zip: (p?.officeZip || '').trim() });
    setDemoParcels(null);
    setStep(0);
    setErrorMsg('');
    setInvalidId(null);
    setCreateError('');
    setCreated(null);
    setCreatedDraft(null);
    setTodayStarted(false);
    setChoice('switch');
    let cancelled = false;
    if (currentRouteId) {
      hasDayStartedToday(currentRouteId).then((started) => {
        if (!cancelled) setTodayStarted(!!started);
      }).catch(() => {});
    }
    return () => { cancelled = true; };
    // Reset once per open; the profile and current route are read at
    // open time on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const setD = (key, value) => setDraft((d) => ({ ...d, [key]: value }));

  const clearInvalid = (id) => {
    if (invalidId === id) { setInvalidId(null); setErrorMsg(''); }
  };

  const errBox = errorMsg ? (
    <div id="errBox" role="alert" className="rounded-xl border border-red-300 bg-red-50 text-red-800 text-sm font-medium px-4 py-3 mb-5">
      {errorMsg}
    </div>
  ) : null;

  const nextFromRoute = () => {
    const err = routeNumberError(draft);
    if (err) {
      setErrorMsg('A route number is the other required answer. The rest of this screen is optional.');
      setInvalidId('fRoute');
      try { document.getElementById('fRoute')?.focus(); } catch {}
      return;
    }
    setDraft((d) => ({ ...d, number: d.number.trim().toUpperCase() }));
    setErrorMsg('');
    setInvalidId(null);
    setStep(1);
    try { window.scrollTo(0, 0); } catch {}
  };

  const create = async () => {
    if (creating) return;
    if (created) { setStep(2); return; }
    setCreating(true);
    setCreateError('');
    try {
      const input = routeDraftToCreateInput(draft, profile);
      const row = await createRoute(input, { makeCurrent: false });
      const zip = (draft.zip || profile?.officeZip || '').trim();
      if (zip) {
        // Best effort, same as first-login setup: saveRouteLocation
        // itself falls back to this device if the write is unavailable.
        try { await saveRouteLocation(row.id, { zip }); } catch {}
      }
      if (profile) {
        // The per-route extras with no routes column, recorded in
        // the same shape first-login setup records (best effort).
        const nextProfile = {
          ...profile,
          routeExtras: {
            ...(profile.routeExtras || {}),
            [input.routeNumber]: routeDraftExtras(draft),
          },
        };
        try { await saveSetupProfile(nextProfile, user?.id); } catch {}
        setProfile(nextProfile);
      }
      setCreated(row);
      setCreatedDraft({ ...draft, number: input.routeNumber });
      setChoice(defaultDoneChoice(todayStarted && !!currentRouteId));
      setStep(2);
      try { window.scrollTo(0, 0); } catch {}
    } catch (e) {
      setCreateError(e?.message || 'Could not create that route. Check the number and try again.');
    } finally {
      setCreating(false);
    }
  };

  const finishSwitch = () => {
    if (created) { try { setCurrentRoute(created.id); } catch {} }
    onClose();
  };

  const finishStay = () => {
    onClose();
  };

  const gaps = createdDraft ? routeDraftGaps(createdDraft, profile) : [];

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-start sm:items-center justify-center p-4 z-[60] overflow-y-auto">
      <div className="bg-gray-50 rounded-2xl w-full max-w-2xl my-auto shadow-xl">
        <div className="max-w-2xl mx-auto px-4 py-6 w-full">
          <div className="flex items-start justify-between gap-3 mb-6">
            <div className="flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold text-gray-700">{STEP_NAMES[step]}</span>
                <span className="text-xs text-gray-500">Step {step + 1} of 3</span>
              </div>
              <div className="h-1.5 rounded-full bg-gray-200 mt-2" role="progressbar" aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={3} aria-label={'Add route progress, step ' + (step + 1) + ' of 3'}>
                <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: ((step + 1) / 3) * 100 + '%' }} />
              </div>
            </div>
            {step < 2 ? (
              <button
                type="button"
                onClick={() => { if (!creating) onClose(); }}
                disabled={creating}
                className="text-gray-400 hover:text-gray-600 disabled:opacity-50 shrink-0"
                aria-label="Cancel adding a route"
              >
                <X size={24} />
              </button>
            ) : null}
          </div>

          {step === 0 ? (
            <>
              <RouteDraftStep
                draft={draft}
                setD={setD}
                title="What route are you adding?"
                why={<Why><strong>The route number is the only answer you have to give.</strong> Deliveries are how RouteWise knows what a cased boxholder is worth, so add them if you know them. Everything else can be skipped and added later.</Why>}
                errorBox={errBox}
                invalidId={invalidId}
                clearInvalid={clearInvalid}
              />
              <div className="flex items-center gap-3 mt-8">
                <Button variant="secondary" onClick={onClose}>Cancel</Button>
                <span className="flex-1" />
                <Button onClick={nextFromRoute}>Continue</Button>
              </div>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <RouteNumbersStep
                draft={draft}
                setD={setD}
                why={<Why><strong>All optional.</strong> Each one unlocks something specific for {draft.number || 'this route'}, and "don't know" is a fine answer.</Why>}
                demoParcels={demoParcels}
                setDemoParcels={setDemoParcels}
                showCollections={false}
              />
              {createError ? (
                <div role="alert" className="rounded-xl border border-red-300 bg-red-50 text-red-800 text-sm font-medium px-4 py-3 mb-5">
                  {createError}
                </div>
              ) : null}
              <div className="flex items-center gap-3 mt-8">
                <Button variant="secondary" onClick={() => { setStep(0); setCreateError(''); }} disabled={creating}>Back</Button>
                <button type="button" className="text-sm text-gray-500 underline px-2" onClick={create} disabled={creating}>Skip all of this</button>
                <span className="flex-1" />
                <Button onClick={create} disabled={creating}>{creating ? 'Adding...' : 'Add route'}</Button>
              </div>
            </>
          ) : null}

          {step === 2 && createdDraft ? (
            <div>
              <h1 className="text-2xl font-bold text-gray-900 mb-3">Route {createdDraft.number} is in.</h1>
              <RouteCard route={createdDraft} />
              {gaps.length ? (
                <div className="space-y-2 mb-5">
                  <h2 className="text-base font-bold text-gray-900">What it still needs</h2>
                  {gaps.map((g) => (
                    <div key={g.key} className="rounded-xl border border-gray-200 bg-white p-3.5">
                      <b className="text-sm text-gray-900">{g.text}</b>
                      <p className="text-xs text-gray-600 mt-0.5">{g.where}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex gap-3 items-start rounded-xl border border-green-200 bg-green-50 p-3.5 mb-5">
                  <span className="mt-0.5 h-6 w-6 shrink-0 rounded-full bg-green-600 text-white flex items-center justify-center"><Check size={14} /></span>
                  <p className="text-sm text-gray-800">This route has everything the setup asks for. Waypoints come later: the first time you open the route, RouteWise explains them and you add them as you run it.</p>
                </div>
              )}
              {todayStarted && currentRouteId ? (
                <p className="text-sm text-gray-700 mb-4">Today is already started on Route {currentNumber}. Staying keeps you on it; you can switch to Route {createdDraft.number} any time from the Routes screen.</p>
              ) : null}
              <div className="space-y-2">
                <Button className="w-full" variant={choice === 'switch' ? 'primary' : 'secondary'} onClick={finishSwitch}>
                  Switch to this route
                </Button>
                {currentRouteId ? (
                  <Button className="w-full" variant={choice === 'stay' ? 'primary' : 'secondary'} onClick={finishStay}>
                    Stay on {currentNumber ? 'Route ' + currentNumber : 'my current route'}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
