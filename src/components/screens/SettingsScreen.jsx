import { useState, useEffect, useMemo } from 'react';
import { format } from 'date-fns';
import { LogOut, User, Mail, Clock, Database, Info, Settings as SettingsIcon, Bell, Shield, Download, MapPin, Plus, CreditCard as Edit, Trash2, FileText, AlertTriangle, Bug, CloudSun, Hand, Sun, Flag, MessageCircle, DollarSign, RefreshCw, EyeOff } from 'lucide-react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import RouteSetupModal from '../shared/RouteSetupModal';
import AddRouteFlow from '../shared/AddRouteFlow';
import RouteEvaluationModal from '../shared/RouteEvaluationModal';
import DeleteTestDataModal from '../shared/DeleteTestDataModal';
import DiagnosticsModal from '../shared/DiagnosticsModal';
import RouteWaypointSetupModal from '../shared/RouteWaypointSetupModal';
import useAuthStore from '../../stores/authStore';
import useRouteStore from '../../stores/routeStore';
import { updateRoute } from '../../services/routeHistoryService';
import DeleteRouteDialog from '../shared/DeleteRouteDialog';
import RouteChangedDialog from '../shared/RouteChangedDialog';
import { formatRouteChangeDate } from '../../utils/routeChange';
import { getRouteLocation, saveRouteLocation } from '../../services/weatherService';
import { listDayFlags, createDayFlag, updateDayFlag, countFlagDays, deleteDayFlag } from '../../services/dayFlagsService';
import { getStreetTimeSummaryByDate } from '../../services/streetTimeHistoryService';
import { MIN_FLAG_DAYS } from '../../services/perRouteModelService';
import { activeDayFlags, canAddDayFlag, WEEKDAY_LABELS, DAY_FLAG_NAME_MAX, MAX_DAY_FLAGS_PER_ROUTE } from '../../utils/dayFlags';
import { backfillWeatherForRoute } from '../../services/weatherBackfillService';
import {
  getMyCarrierProfile,
  getProfilesByIds,
  listMyBlockedIds,
  saveMyCarrierProfile,
  unblockCarrier,
} from '../../services/messagingService';
import { currentBuildStamp } from '../../utils/buildInfo';
import { loadSetupProfile, saveSetupProfile, blankSetupProfile, officeTimeBasisOf } from '../../utils/setupProfile';
import { officePaceFromHistory } from '../../utils/departPrediction';
import { payStepOptions, hourlyRateFor, isPayConfigured, paySummaryLabel, formatMoney } from '../../utils/payEstimate';
import { WhatsNewModal } from '../shared/WhatsNew';
import { NotificationsPage, ExportDataPage, PrivacySecurityPage } from '../shared/SettingsInfoPages';
import { useDisplayPref } from '../../utils/displayPrefs';

// On/off row for a display mode, rendered as a real switch so it is
// usable with gloves on. State lives in utils/displayPrefs (localStorage).
function DisplayModeToggle({ icon: Icon, title, description, checked, onChange }) {
  return (
    <div className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-lg">
      <div className="flex items-center gap-3">
        <Icon className="w-5 h-5 text-gray-600" />
        <div>
          <p className="text-sm font-semibold text-gray-900">{title}</p>
          <p className="text-xs text-gray-600">{description}</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={() => onChange(!checked)}
        className={`relative flex-shrink-0 w-14 h-9 rounded-full transition-colors ${checked ? 'bg-blue-600' : 'bg-gray-300'}`}
      >
        <span
          className={`absolute top-1 w-7 h-7 bg-white rounded-full shadow transition-all ${checked ? 'left-6' : 'left-1'}`}
        />
      </button>
    </div>
  );
}

// Day flags for one route (Dana, Dec 22, 2026): rename, set the usual
// weekday (a hint tag only — it never checks the box by itself),
// archive a flag that stopped happening, or add a new one. History
// follows the flag's id, so a rename never orphans past days. The
// morning check-off itself lives on Today, next to the boxholder.
// Dec 27, 2026: adding a flag asks whether it is a boxholder (the
// answer rides the definition; checking a boxholder flag on Today
// checks the day's boxholder too), and a flag can be deleted for
// good next to Archive. Deleting a boxholder flag rolls its days
// into normal boxholder days; a flag that never answered the
// question gets asked it at delete time.
function DayFlagsManager({ routeId }) {
  const [flags, setFlags] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [newWeekday, setNewWeekday] = useState('');
  const [newBoxholder, setNewBoxholder] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteCount, setDeleteCount] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await listDayFlags(routeId);
      if (!cancelled) {
        setFlags(list);
        setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [routeId]);

  const applyPatch = async (flagId, patch) => {
    setBusy(true);
    try {
      const updated = await updateDayFlag(routeId, flagId, patch);
      if (updated) {
        setFlags((prev) => prev.map((f) => (f.id === flagId ? updated : f)));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async () => {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      const flag = await createDayFlag(routeId, {
        name,
        usualWeekday: newWeekday === '' ? null : parseInt(newWeekday, 10),
        isBoxholder: newBoxholder === '' ? null : newBoxholder === 'yes',
      });
      if (flag) {
        setFlags((prev) => [...prev, flag]);
        setNewName('');
        setNewWeekday('');
        setNewBoxholder('');
      }
    } finally {
      setBusy(false);
    }
  };

  const startDelete = async (flag) => {
    setDeleteTarget(flag);
    setDeleteCount(null);
    const count = await countFlagDays(routeId, flag.id);
    setDeleteCount(count);
  };

  const confirmDelete = async (rollIntoBoxholder) => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const result = await deleteDayFlag(routeId, deleteTarget.id, { rollIntoBoxholder });
      if (result) {
        setFlags((prev) => prev.filter((f) => f.id !== deleteTarget.id));
        setDeleteTarget(null);
        setDeleteCount(null);
      }
    } finally {
      setDeleteBusy(false);
    }
  };

  if (!loaded) {
    return <p className="text-xs text-gray-500 mt-3">Loading day flags…</p>;
  }

  return (
    <div className="mt-3 pt-3 border-t border-gray-200">
      <p className="text-xs font-semibold text-gray-700 mb-1">Day flags for this route</p>
      <p className="text-xs text-gray-500 mb-2">
        Your own named day markers (a weekly newspaper, ADVO days). Check them off on
        Today next to the boxholder; after {MIN_FLAG_DAYS} flagged days the app learns what the
        day costs in street time. The usual day is only a reminder tag — it never
        checks the box for you. If a flag is itself a boxholder, say so when you add
        it: checking that flag on Today then checks the day's boxholder too, so the
        second check cannot be missed.
      </p>

      {flags.length === 0 && (
        <p className="text-xs text-gray-500 mb-2">No flags yet on this route.</p>
      )}

      <div className="space-y-2">
        {flags.map((flag) => (
          <div key={flag.id} className={`flex flex-wrap items-center gap-2 ${flag.archived ? 'opacity-50' : ''}`}>
            <input
              type="text"
              defaultValue={flag.name}
              maxLength={DAY_FLAG_NAME_MAX}
              disabled={busy || flag.archived}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== flag.name) applyPatch(flag.id, { name });
              }}
              className="flex-1 min-w-[120px] px-2 py-1.5 border border-gray-300 rounded-lg text-sm"
              aria-label="Flag name"
            />
            <select
              value={flag.usualWeekday == null ? '' : String(flag.usualWeekday)}
              disabled={busy || flag.archived}
              onChange={(e) => applyPatch(flag.id, { usualWeekday: e.target.value === '' ? null : parseInt(e.target.value, 10) })}
              className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm"
              aria-label="Usually on"
            >
              <option value="">No set day</option>
              {WEEKDAY_LABELS.map((label, i) => (
                <option key={label} value={i}>{label}</option>
              ))}
            </select>
            {flag.isBoxholder === true && (
              <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">boxholder</span>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => applyPatch(flag.id, { archived: !flag.archived })}
              className="text-xs text-gray-600 font-medium hover:text-gray-800"
            >
              {flag.archived ? 'Restore' : 'Archive'}
            </button>
            <button
              type="button"
              disabled={busy || deleteBusy}
              onClick={() => startDelete(flag)}
              className="text-xs text-red-600 font-medium hover:text-red-800"
            >
              Delete
            </button>
          </div>
        ))}
      </div>

      {deleteTarget && (
        <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-sm font-semibold text-red-900">Delete {deleteTarget.name} for good?</p>
          <p className="text-xs text-red-800 mt-1">
            {deleteCount == null
              ? 'Counting the days that carry this flag…'
              : deleteCount === 0
                ? 'No days carry this flag. '
                : `${deleteCount} ${deleteCount === 1 ? 'day carries' : 'days carry'} this flag. `}
            {deleteCount != null && deleteTarget.isBoxholder === true
              ? 'Those days will become normal boxholder days.'
              : deleteCount != null && deleteTarget.isBoxholder === false
                ? 'Those days will become plain days.'
                : ''}
          </p>
          {deleteTarget.isBoxholder == null && deleteCount != null ? (
            <>
              <p className="text-xs text-red-800 mt-2">
                This flag was made before RouteWise asked: was it a door-to-door boxholder?
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                <Button size="sm" onClick={() => confirmDelete(true)} disabled={deleteBusy}>
                  Yes, make them boxholder days
                </Button>
                <Button size="sm" variant="secondary" onClick={() => confirmDelete(false)} disabled={deleteBusy}>
                  No, just delete it
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-2 mt-2">
              <Button size="sm" onClick={() => confirmDelete(deleteTarget.isBoxholder === true)} disabled={deleteBusy || deleteCount == null}>
                {deleteBusy ? 'Deleting…' : 'Delete flag'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}

      {canAddDayFlag(flags) ? (
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New flag — Newspaper, ADVO…"
            maxLength={DAY_FLAG_NAME_MAX}
            className="flex-1 min-w-[140px] px-2 py-1.5 border border-gray-300 rounded-lg text-sm"
          />
          <select
            value={newWeekday}
            onChange={(e) => setNewWeekday(e.target.value)}
            className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm"
            aria-label="Usually on"
          >
            <option value="">No set day</option>
            {WEEKDAY_LABELS.map((label, i) => (
              <option key={label} value={i}>{label}</option>
            ))}
          </select>
          <label className="text-xs text-gray-600" htmlFor="new-flag-boxholder">Is this a boxholder?</label>
          <select
            id="new-flag-boxholder"
            value={newBoxholder}
            onChange={(e) => setNewBoxholder(e.target.value)}
            className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm"
            aria-label="Is this a boxholder?"
          >
            <option value="">Not answered</option>
            <option value="yes">Yes, a boxholder</option>
            <option value="no">No</option>
          </select>
          <Button size="sm" onClick={handleAdd} disabled={!newName.trim() || busy}>
            Add flag
          </Button>
        </div>
      ) : (
        <p className="text-xs text-gray-500 mt-2">
          {activeDayFlags(flags).length} active flags — the limit is {MAX_DAY_FLAGS_PER_ROUTE} per route. Archive one to add another.
        </p>
      )}
    </div>
  );
}

// Office directory & messaging (Dec 23, 2026; tier 1, Dec 27,
// 2026): the directory covers the carrier's whole office (an office
// can span several ZIPs) and a carrier is listed by default; the
// listing toggle below is the opt-out. The Hide switch at the top
// is the absolute way out: nobody can find or text a hidden
// carrier, App Help excepted. The name and ZIP start from the setup
// profile (name / officeZip); saving writes the carrier_profiles
// row the directory reads, and mirrors the same answers back into
// the setup profile.
function StationMessagesSettings() {
  const user = useAuthStore((state) => state.user);
  const [loaded, setLoaded] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [stationZip, setStationZip] = useState('');
  const [visible, setVisible] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [wasHidden, setWasHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [blocked, setBlocked] = useState([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user?.id) { setLoaded(true); return; }
      const profile = await getMyCarrierProfile(user);
      if (cancelled) return;
      if (profile) {
        setDisplayName(profile.displayName || '');
        setStationZip(profile.stationZip || '');
        setVisible(!!profile.directoryVisible);
        setHidden(!!profile.hidden);
        setWasHidden(!!profile.hidden);
      }
      const ids = await listMyBlockedIds(user);
      if (!cancelled && ids.size > 0) {
        const byId = await getProfilesByIds(user, [...ids]);
        if (!cancelled) {
          setBlocked([...ids].map((id) => ({ id, name: byId.get(id)?.displayName || 'A carrier' })));
        }
      }
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [user]);

  const handleSave = async () => {
    if (!user?.id || busy) return;
    // Hiding is the one answer on this card that changes what other
    // carriers can do right away, so it gets one plain confirmation
    // when it is newly turned on (the app's window.confirm pattern,
    // same as block and leave). Turning it back off needs none.
    if (hidden && !wasHidden) {
      const ok = window.confirm(
        'While you are hidden, other carriers cannot find you or send you messages, including in threads you already have. You can turn this off any time.'
      );
      if (!ok) return;
    }
    setBusy(true);
    setMsg('');
    try {
      const saved = await saveMyCarrierProfile(user, {
        displayName,
        stationZip,
        directoryVisible: visible,
        hidden,
      });
      if (saved) {
        setDisplayName(saved.displayName);
        setStationZip(saved.stationZip);
        setVisible(saved.directoryVisible);
        // Until the Hide migration is applied the saved row cannot
        // carry a hidden column back (it reads false), while the
        // setup mirror does hold the answer; keep the switch as the
        // carrier just set it rather than flipping it back off.
        const savedHidden = !!saved.hidden || hidden;
        setHidden(savedHidden);
        setWasHidden(savedHidden);
        setMsg(savedHidden
          ? 'Saved. You are hidden. Other carriers cannot find or text you.'
          : saved.directoryVisible
            ? 'Saved. You are listed in your office directory now.'
            : 'Saved. You are not listed in the office directory.');
      } else {
        setMsg('That did not save to the account. Your answers are kept in your setup on this device; try again when you have signal.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUnblock = async (id) => {
    if (!user?.id) return;
    const done = await unblockCarrier(user, id);
    if (done) setBlocked((prev) => prev.filter((b) => b.id !== id));
  };

  return (
    <Card>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
          <MessageCircle className="w-5 h-5 text-green-600" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-gray-900">Station Messages</h3>
          <p className="text-xs text-gray-600">Text carriers at your office, and App Help</p>
        </div>
      </div>

      {!loaded ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <div className="space-y-3">
          <DisplayModeToggle
            icon={EyeOff}
            title="Hide me from all carriers"
            description="Nobody can find you or text you: not your office, not by ZIP, not by request. App Help still works."
            checked={hidden}
            onChange={setHidden}
          />
          <p className="text-sm text-gray-700">
            The office directory lists carriers across your whole office,
            every ZIP in it, so you can text each other one to one. You are{' '}
            <b>listed by default</b>; turn the listing off below if you do not
            want to be, or hide above to leave messaging entirely. Messages
            are carrier to carrier only — nothing here is visible to
            management, and the directory shows only the name you pick and
            the ZIP of the side you work out of. There are no push
            notifications yet, so replies wait in the Texts tab until you
            open it.
          </p>
          <div>
            <label htmlFor="msgDisplayName" className="text-xs font-semibold text-gray-700">Name shown in the directory</label>
            <input
              id="msgDisplayName"
              type="text"
              autoComplete="name"
              placeholder="e.g. Dana Olson"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <div>
            <label htmlFor="msgStationZip" className="text-xs font-semibold text-gray-700">Station ZIP (your office ZIP)</label>
            <input
              id="msgStationZip"
              type="text"
              inputMode="numeric"
              placeholder="e.g. 54601"
              value={stationZip}
              onChange={(e) => setStationZip(e.target.value)}
              className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent font-mono"
            />
            <p className="text-xs text-gray-500 mt-1">
              If your office has more than one ZIP, enter the ZIP of the side you work out of. You will see carriers from your whole office.
            </p>
          </div>
          <DisplayModeToggle
            icon={MessageCircle}
            title="List me in my office directory"
            description="Carriers in your office can see your name and text you. On unless you turn it off."
            checked={visible}
            onChange={setVisible}
          />
          <Button onClick={handleSave} disabled={busy} className="w-full">
            {busy ? 'Saving…' : 'Save'}
          </Button>
          {msg && <p className="text-xs text-gray-600">{msg}</p>}

          {blocked.length > 0 && (
            <div className="pt-3 border-t border-gray-200">
              <p className="text-xs font-semibold text-gray-700 mb-2">Blocked carriers</p>
              <div className="space-y-2">
                {blocked.map((b) => (
                  <div key={b.id} className="flex items-center justify-between p-2 bg-gray-50 rounded-lg">
                    <span className="text-sm text-gray-800">{b.name}</span>
                    <button
                      onClick={() => handleUnblock(b.id)}
                      className="text-xs font-semibold text-blue-700"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-2">
                A blocked carrier&apos;s messages stop arriving and they leave
                your directory. They are never told they were blocked.
              </p>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// Pay estimator settings (Dec 23, 2026): the same optional pay
// answers the setup flow asks, editable here. Stored in the setup
// profile like the other profile answers. Dana's ruling: the
// estimate exists only when pay table, step, AND anniversary date
// are all present; anything less and the End of Day Report shows
// no pay line at all.
function PayEstimateSettings() {
  const user = useAuthStore((state) => state.user);
  const [loaded, setLoaded] = useState(false);
  const [payTable, setPayTable] = useState('');
  const [payStep, setPayStep] = useState('');
  const [payAnniversary, setPayAnniversary] = useState('');
  const [payRole, setPayRole] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const profile = loadSetupProfile(user);
    if (profile) {
      setPayTable(profile.payTable || '');
      setPayStep(profile.payStep || '');
      setPayAnniversary(profile.payAnniversary || '');
      setPayRole(profile.payRole || '');
    }
    setLoaded(true);
  }, [user]);

  const draft = { payTable, payStep, payAnniversary, payRole };
  const configured = isPayConfigured(draft);
  const started = !!(payTable || payStep || payAnniversary);
  const missing = [];
  if (!payTable) missing.push('your pay table');
  if (payTable && !payStep) missing.push('your step');
  if (!payAnniversary) missing.push('your anniversary date');

  const pickTable = (v) => {
    setPayTable(v);
    if (v !== payTable) setPayStep('');
  };

  const handleSave = async () => {
    if (!user?.id || busy) return;
    setBusy(true);
    setMsg('');
    try {
      const base = loadSetupProfile(user) || blankSetupProfile();
      const landed = await saveSetupProfile({ ...base, payTable, payStep, payAnniversary, payRole }, user.id);
      setMsg(landed === 'account'
        ? (configured
          ? 'Saved. Your End of Day Report will end with an estimated pay line.'
          : 'Saved. No estimated pay line will appear until the pay answers are complete.')
        : 'That did not save to the account. Your answers are kept on this device; try again when you have signal.');
    } finally {
      setBusy(false);
    }
  };

  const chip = (value, label, current, onPick) => {
    const on = current === value;
    return (
      <button
        key={value}
        type="button"
        aria-pressed={on}
        onClick={() => onPick(on ? '' : value)}
        className={`px-3.5 py-2 rounded-full border text-sm font-medium transition-colors ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-blue-400'}`}
      >
        {label}
      </button>
    );
  };

  return (
    <Card>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
          <DollarSign className="w-5 h-5 text-green-600" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-gray-900">Your Pay</h3>
          <p className="text-xs text-gray-600">Estimated pay at the end of the day</p>
        </div>
      </div>

      {!loaded ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-gray-700">
            Optional, only if you want your pay calculated. Add your pay
            table, your step, and your anniversary date, and your End of
            Day Report ends with an estimated pay line, figured from your
            recorded hours and the NALC pay chart effective March 7, 2026.{' '}
            <b>The anniversary date is required:</b> without it, no estimate
            appears. Leave it all blank and nothing else changes.
          </p>
          <div>
            <p className="text-xs font-semibold text-gray-700 mb-1.5">Pay table</p>
            <div className="flex flex-wrap gap-2">
              {chip('table1', 'Table 1', payTable, pickTable)}
              {chip('table2', 'Table 2', payTable, pickTable)}
              {chip('cca', 'CCA (Table 3)', payTable, pickTable)}
            </div>
            <p className="text-xs text-gray-500 mt-1.5">Table 1 is a career appointment before January 12, 2013. Table 2 is January 12, 2013 or later.</p>
          </div>
          {payTable ? (
            <div>
              <p className="text-xs font-semibold text-gray-700 mb-1.5">Your step</p>
              <div className="flex flex-wrap gap-2">
                {payStepOptions(payTable).map(([v, l]) => chip(v, l, payStep, setPayStep))}
              </div>
            </div>
          ) : null}
          <div>
            <p className="text-xs font-semibold text-gray-700 mb-1.5">Your job on the chart</p>
            <div className="flex flex-wrap gap-2">
              {chip('carrier', 'City Carrier', payRole, setPayRole)}
              {chip('technician', 'Carrier Technician', payRole, setPayRole)}
            </div>
            <p className="text-xs text-gray-500 mt-1.5">Carrier Technicians get the chart's extra 2.1 percent.</p>
          </div>
          <div>
            <label htmlFor="payAnniversary" className="text-xs font-semibold text-gray-700">Anniversary date (your career appointment date)</label>
            <input
              id="payAnniversary"
              type="date"
              value={payAnniversary}
              onChange={(e) => setPayAnniversary(e.target.value)}
              className="w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          {configured ? (
            <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
              You are set: {paySummaryLabel(draft)} at {formatMoney(hourlyRateFor(draft))} an hour. Every pay figure the app shows is an estimate, before taxes.
            </p>
          ) : started && missing.length ? (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
              Almost there. Add {missing.join(' and ')} and the estimated pay line switches on. Until then, no estimate appears.
            </p>
          ) : null}
          <Button onClick={handleSave} disabled={busy} className="w-full">
            {busy ? 'Saving…' : 'Save'}
          </Button>
          {msg && <p className="text-xs text-gray-600">{msg}</p>}
        </div>
      )}
    </Card>
  );
}

// Office-time basis (board decision, Dec 23, 2026): which basis the
// morning office estimate runs on, the 18-and-8 standard or the
// carrier's % to Standard (their own pace as a percentage of the
// standard; label renamed by Dana, Dec 23, 2026). Same setup-profile
// field the Today screen toggle writes. The % needs 5 usable logged
// days on a route before it can take over; until then the standard
// runs and Today says the % is still learning. When the current
// route's factor is ready, the chip carries the real percentage.
function OfficeTimeBasisSettings() {
  const user = useAuthStore((state) => state.user);
  const history = useRouteStore((state) => state.history);
  const pace = useMemo(() => officePaceFromHistory(history || []), [history]);
  const ownLabel = pace.ready && Number.isFinite(pace.factor) && pace.factor > 0
    ? `Your % to Standard (${Math.round(pace.factor * 100)}%)`
    : 'Your % to Standard';
  const [loaded, setLoaded] = useState(false);
  const [basis, setBasis] = useState('standard');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const profile = loadSetupProfile(user);
    setBasis(officeTimeBasisOf(profile));
    setLoaded(true);
  }, [user]);

  const handleSave = async () => {
    if (!user?.id || busy) return;
    setBusy(true);
    setMsg('');
    try {
      const base = loadSetupProfile(user) || blankSetupProfile();
      const landed = await saveSetupProfile({ ...base, officeTimeBasis: basis }, user.id);
      setMsg(landed === 'account'
        ? (basis === 'ownAverage'
          ? 'Saved. Your office estimate runs on your % to Standard wherever a route has 5 or more logged days; the standard covers the rest.'
          : 'Saved. Your office estimate runs on the Standard 18/8.')
        : 'That did not save to the account. Your choice is kept on this device; try again when you have signal.');
    } finally {
      setBusy(false);
    }
  };

  const chip = (value, label) => {
    const on = basis === value;
    return (
      <button
        key={value}
        type="button"
        aria-pressed={on}
        onClick={() => setBasis(value)}
        className={`px-3.5 py-2 rounded-full border text-sm font-medium transition-colors ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-blue-400'}`}
      >
        {label}
      </button>
    );
  };

  return (
    <Card>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
          <Clock className="w-5 h-5 text-blue-600" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-gray-900">Office Time Basis</h3>
          <p className="text-xs text-gray-600">How your morning office estimate is figured</p>
        </div>
      </div>

      {!loaded ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-gray-700">
            Your projected depart starts from an office estimate. Run it
            on the <b>Standard 18/8</b> casing rates, the same for every
            carrier, or on <b>your % to Standard</b>, your own pace as a
            percentage of the standard, figured from your logged days on
            the route. Fast casers get built-in cushion from the
            standard; if you case slower than standard, your % to
            Standard keeps the number honest. Your % to Standard needs
            at least 5 logged days on a route before it can take over,
            and the standard runs until then. You can also switch right
            on the Office screen, under Projected depart.
          </p>
          <div className="flex flex-wrap gap-2">
            {chip('standard', 'Standard 18/8')}
            {chip('ownAverage', ownLabel)}
          </div>
          <Button onClick={handleSave} disabled={busy} className="w-full">
            {busy ? 'Saving…' : 'Save'}
          </Button>
          {msg && <p className="text-xs text-gray-600">{msg}</p>}
        </div>
      )}
    </Card>
  );
}

export default function SettingsScreen() {
  const { user, signOut, loading } = useAuthStore();
  const [gloveMode, setGloveMode] = useDisplayPref('gloveMode');
  const [sunlightMode, setSunlightMode] = useDisplayPref('sunlightMode');
  const { history, currentRoute, currentRouteId, routes, loadUserRoutes, activateRoute } = useRouteStore();
  // Data Summary's Days Tracked (Dec 27, 2026): the TRUE total for the
  // current route, counted the same way the History summary counts
  // (every day with worked time on it, history rows plus days that
  // only have timer records). The store's history is capped at the
  // most recent 90 rows, so its length is a loading window, never a
  // total; the card shows a placeholder until the real count lands.
  const [daysTrackedTotal, setDaysTrackedTotal] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setDaysTrackedTotal(null);
    if (!currentRouteId) return undefined;
    getStreetTimeSummaryByDate(currentRouteId)
      .then((rows) => { if (!cancelled) setDaysTrackedTotal(Array.isArray(rows) ? rows.length : null); })
      .catch(() => { if (!cancelled) setDaysTrackedTotal(null); });
    return () => { cancelled = true; };
  }, [currentRouteId]);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [showAddRouteFlow, setShowAddRouteFlow] = useState(false);
  const [showEvaluationModal, setShowEvaluationModal] = useState(false);
  const [showDeleteDataModal, setShowDeleteDataModal] = useState(false);
  const [showDiagnosticsModal, setShowDiagnosticsModal] = useState(false);
  const [editingRoute, setEditingRoute] = useState(null);
  const [routeToDelete, setRouteToDelete] = useState(null);
  const [routeToChange, setRouteToChange] = useState(null);
  const [waypointRoute, setWaypointRoute] = useState(null);
  const [flagsRouteId, setFlagsRouteId] = useState(null);
  const [stampCopied, setStampCopied] = useState(false);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  // The three Preferences pages (item 18): 'notifications' | 'export'
  // | 'privacy' | null. One page open at a time.
  const [settingsPage, setSettingsPage] = useState(null);
  const goToStationMessages = () => {
    setSettingsPage(null);
    requestAnimationFrame(() => {
      document.getElementById('station-messages-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  const stamp = currentBuildStamp();
  const copyStamp = async () => {
    try {
      await navigator.clipboard.writeText(stamp);
    } catch {
      const el = document.createElement('textarea');
      el.value = stamp; document.body.appendChild(el); el.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(el);
    }
    setStampCopied(true);
    setTimeout(() => setStampCopied(false), 2000);
  };

  // The Waypoints screen's first-open explanation can send a carrier
  // straight here: it leaves the route id, we open that route's setup.
  useEffect(() => {
    let wanted = null;
    try {
      wanted = sessionStorage.getItem('rw-open-waypoint-setup');
    } catch {}
    if (wanted && routes[wanted]) {
      try { sessionStorage.removeItem('rw-open-waypoint-setup'); } catch {}
      setWaypointRoute(routes[wanted]);
    }
  }, [routes]);

  // Route Weather (TEST BUILD): per-route location + history backfill.
  const [weatherLocation, setWeatherLocation] = useState(null);
  const [weatherZip, setWeatherZip] = useState('');
  const [weatherMsg, setWeatherMsg] = useState('');
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [backfillBusy, setBackfillBusy] = useState(false);
  const [backfillMsg, setBackfillMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!currentRouteId) {
      setWeatherLocation(null);
      return;
    }
    getRouteLocation(currentRouteId)
      .then((loc) => {
        if (cancelled) return;
        setWeatherLocation(loc);
        setWeatherZip(loc.zip || '');
      })
      .catch(() => {
        if (!cancelled) setWeatherLocation(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentRouteId]);

  const handleSaveWeatherLocation = async () => {
    if (!currentRouteId) return;
    setWeatherBusy(true);
    setWeatherMsg('');
    try {
      const saved = await saveRouteLocation(currentRouteId, { zip: weatherZip });
      setWeatherLocation({ ...saved, source: saved.savedTo === 'database' ? 'route' : 'device' });
      setWeatherMsg(
        saved.savedTo === 'database'
          ? `Saved. Weather will use ${saved.label} (${saved.lat.toFixed(2)}, ${saved.lon.toFixed(2)}).`
          : `Saved on this device only for now (database update pending). Weather will use ${saved.label} (${saved.lat.toFixed(2)}, ${saved.lon.toFixed(2)}).`
      );
    } catch (e) {
      setWeatherMsg(e?.message || 'Could not save that location.');
    } finally {
      setWeatherBusy(false);
    }
  };

  const handleBackfillWeather = async () => {
    if (!currentRouteId) return;
    setBackfillBusy(true);
    setBackfillMsg('Backfilling from the Open-Meteo archive…');
    try {
      const r = await backfillWeatherForRoute(currentRouteId);
      setBackfillMsg(
        `Done. ${r.tagged} day(s) newly tagged, ${r.alreadyTagged} already had weather` +
          (r.noCoverage ? `, ${r.noCoverage} day(s) had no archive coverage and were left untagged` : '') +
          ` — out of ${r.historyDays} logged day(s).`
      );
    } catch (e) {
      setBackfillMsg(
        `Backfill failed: ${e?.message || e}. If this says the weather table is missing, the database update (migration 20261216000000) has not been applied yet.`
      );
    } finally {
      setBackfillBusy(false);
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const handleSignOut = async () => {
    if (confirm('Are you sure you want to sign out?')) {
      await signOut();
    }
  };

  const handleUpdateRoute = async (routeData) => {
    try {
      await updateRoute(editingRoute.id, routeData);
      await loadUserRoutes();
      setShowRouteModal(false);
      setEditingRoute(null);
    } catch (error) {
      console.error('Failed to update route:', error);
      throw error;
    }
  };

  const handleEditRoute = (route) => {
    setEditingRoute(route);
    setShowRouteModal(true);
  };

  // Deleting a route opens the shared in-app confirmation
  // (checklist item 51), the same one the Routes screen uses.
  // Settings used to run its own native confirm over a second,
  // divergent delete implementation; both are gone, and the
  // guard refusals (the route you are on, a day still open)
  // live in the shared flow where both screens get them.
  const handleDeleteRoute = (route) => {
    setRouteToDelete(route);
  };

  const handleDeleteDataSuccess = async (results) => {
    await loadUserRoutes();
    alert(`Successfully deleted:\n- ${results.routeHistory} route history entries\n- ${results.waypoints} waypoints\n- ${results.pmOfficeSessions} PM office sessions`);
  };

  const accountCreatedDate = user?.created_at ? new Date(user.created_at) : null;
  const daysActive = accountCreatedDate
    ? Math.floor((currentTime - accountCreatedDate) / (1000 * 60 * 60 * 24))
    : null;

  return (
    <div className="p-4 max-w-2xl mx-auto pb-20">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Settings</h2>
        <p className="text-sm text-gray-500">{format(currentTime, 'EEEE, MMMM d')}</p>
      </div>

      <Card className="bg-gradient-to-br from-blue-50 to-sky-50 border-2 border-blue-200">
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-start space-x-4">
            <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-sky-500 rounded-full flex items-center justify-center flex-shrink-0 shadow-lg">
              <User className="text-white" size={32} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900 mb-1">Account</h3>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-gray-500" />
                  <p className="text-sm text-gray-700 break-all">{user?.email}</p>
                </div>
                {accountCreatedDate && (
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-gray-500" />
                    <p className="text-sm text-gray-600">
                      Member since {format(accountCreatedDate, 'MMM d, yyyy')}
                      {daysActive !== null && ` (${daysActive} days)`}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-blue-200">
          <Button
            variant="danger"
            onClick={handleSignOut}
            disabled={loading}
            className="w-full"
          >
            <LogOut size={20} className="mr-2" />
            {loading ? 'Signing out...' : 'Sign Out'}
          </Button>
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
            <MapPin className="w-5 h-5 text-blue-600" />
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-bold text-gray-900">My Routes</h3>
            <p className="text-xs text-gray-600">Manage your delivery routes</p>
          </div>
          <Button
            onClick={() => setShowAddRouteFlow(true)}
            variant="secondary"
            className="flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Add Route
          </Button>
        </div>

        <div className="space-y-2">
          {Object.values(routes).length === 0 ? (
            <div className="text-center py-8 bg-gray-50 rounded-lg">
              <MapPin className="w-12 h-12 text-gray-400 mx-auto mb-3" />
              <p className="text-gray-600 mb-2">No routes configured</p>
              <p className="text-sm text-gray-500 mb-4">Create your first route to start tracking</p>
              <Button
                onClick={() => setShowAddRouteFlow(true)}
                className="mx-auto"
              >
                <Plus className="w-4 h-4 mr-2" />
                Create Route
              </Button>
            </div>
          ) : (
            Object.values(routes).map((route) => (
              <div
                key={route.id}
                className={`p-4 rounded-lg border-2 transition-all ${
                  route.id === currentRouteId
                    ? 'bg-blue-50 border-blue-300'
                    : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <h4 className="font-bold text-gray-900">Route {route.routeNumber}</h4>
                      {route.id === currentRouteId && (
                        <span className="text-xs bg-blue-600 text-white px-2 py-0.5 rounded-full">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs text-gray-600">
                      <div>Start: {route.startTime}</div>
                      <div>Tour: {route.tourLength}h</div>
                      <div>Lunch: {route.lunchDuration}m</div>
                      <div>Breaks: {route.comfortStopDuration}m</div>
                      {route.manualStreetTime && (
                        <div className="col-span-2 text-blue-600 font-medium">
                          Est. Street Time: {Math.floor(route.manualStreetTime / 60)}h {route.manualStreetTime % 60}m
                        </div>
                      )}
                      {route.streetResetDate && (
                        <div className="col-span-2 text-blue-600 font-medium">
                          Route changed {formatRouteChangeDate(route.streetResetDate)}: street learning counts from that day.
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    {route.id !== currentRouteId && (
                      <button
                        onClick={() => {
                          const rn = route?.routeNumber || route?.route_number || '—';
                          if (window.confirm(`Are you sure you want to switch to Route ${rn}?`)) {
                            activateRoute(route.id);
                          }
                        }}
                        className="text-xs text-blue-600 font-medium hover:text-blue-700"
                      >
                        Set Active
                      </button>
                    )}
                    <button
                      onClick={() => handleEditRoute(route)}
                      className="text-xs text-gray-600 font-medium hover:text-gray-700 flex items-center gap-1"
                    >
                      <Edit className="w-3 h-3" />
                      Edit
                    </button>
                    <button
                      onClick={() => setWaypointRoute(route)}
                      className="text-xs text-blue-600 font-medium hover:text-blue-700 flex items-center gap-1"
                    >
                      <MapPin className="w-3 h-3" />
                      Waypoints
                    </button>
                    <button
                      onClick={() => setFlagsRouteId((prev) => (prev === route.id ? null : route.id))}
                      className="text-xs text-blue-600 font-medium hover:text-blue-700 flex items-center gap-1"
                    >
                      <Flag className="w-3 h-3" />
                      Day flags
                    </button>
                    <button
                      onClick={() => setRouteToChange(route)}
                      className="text-xs text-blue-600 font-medium hover:text-blue-700 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      My route changed
                    </button>
                    {route.id === currentRouteId && (
                      <button
                        onClick={() => setShowEvaluationModal(true)}
                        className="text-xs text-green-600 font-medium hover:text-green-700 flex items-center gap-1"
                      >
                        <FileText className="w-3 h-3" />
                        Evaluation
                      </button>
                    )}
                    {route.id !== currentRouteId && (
                      <button
                        onClick={() => handleDeleteRoute(route)}
                        className="text-xs text-red-600 font-medium hover:text-red-700 flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
                {flagsRouteId === route.id && (
                  <DayFlagsManager routeId={route.id} />
                )}
              </div>
            ))
          )}
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-sky-100 rounded-lg flex items-center justify-center">
            <CloudSun className="w-5 h-5 text-sky-600" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">Route Weather</h3>
            <p className="text-xs text-gray-600">Weather for the active route's predictions (test model)</p>
          </div>
        </div>

        {!currentRouteId ? (
          <p className="text-sm text-gray-600">Set an active route first.</p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-gray-700">
              Current location:{' '}
              <span className="font-semibold text-gray-900">
                {weatherLocation
                  ? `${weatherLocation.label} (${weatherLocation.lat.toFixed(2)}, ${weatherLocation.lon.toFixed(2)})`
                  : 'Loading…'}
              </span>
              {weatherLocation?.source === 'default' && (
                <span className="text-gray-500"> — default until you set your ZIP</span>
              )}
              {weatherLocation?.source === 'device' && (
                <span className="text-gray-500"> — saved on this device</span>
              )}
            </p>

            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                placeholder="Route ZIP code"
                value={weatherZip}
                onChange={(e) => setWeatherZip(e.target.value)}
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
              <Button onClick={handleSaveWeatherLocation} disabled={weatherBusy || !weatherZip}>
                {weatherBusy ? 'Saving…' : 'Save'}
              </Button>
            </div>
            {weatherMsg && <p className="text-xs text-gray-600">{weatherMsg}</p>}

            <div className="pt-3 border-t border-gray-200">
              <p className="text-sm text-gray-700 mb-2">
                Attach past weather (snow, rain, cold) to your logged days, plus
                the day before each one, so the prediction can learn what snow
                already on the road does to this route. It also runs
                automatically, about once a day, when you open the Office screen.
              </p>
              <Button
                variant="secondary"
                onClick={handleBackfillWeather}
                disabled={backfillBusy}
                className="w-full"
              >
                {backfillBusy ? 'Backfilling…' : 'Backfill weather history'}
              </Button>
              {backfillMsg && <p className="text-xs text-gray-600 mt-2">{backfillMsg}</p>}
            </div>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
            <Database className="w-5 h-5 text-green-600" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">Data Summary</h3>
            <p className="text-xs text-gray-600">Your route tracking information</p>
          </div>
        </div>
        <div className="space-y-3">
          <div className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
            <span className="text-sm font-semibold text-gray-700">Days Tracked</span>
            <span className="text-xl font-bold text-gray-900">{daysTrackedTotal == null ? '…' : daysTrackedTotal}</span>
          </div>
          <div className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
            <span className="text-sm font-semibold text-gray-700">Account Status</span>
            <span className="text-sm font-bold text-green-600">Active</span>
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
            <SettingsIcon className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">Preferences</h3>
            <p className="text-xs text-gray-600">App settings and customization</p>
          </div>
        </div>
        <div className="space-y-2">
          <DisplayModeToggle
            icon={Hand}
            title="Glove Mode"
            description="Bigger buttons, checkboxes and rows for working one-handed in gloves"
            checked={gloveMode}
            onChange={setGloveMode}
          />
          <DisplayModeToggle
            icon={Sun}
            title="Sunlight Mode"
            description="Maximum contrast and bold text for reading the screen in bright sun"
            checked={sunlightMode}
            onChange={setSunlightMode}
          />
          <button
            onClick={() => setShowDiagnosticsModal(true)}
            className="w-full flex items-center justify-between p-3 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <Bug className="w-5 h-5 text-blue-600" />
              <div>
                <p className="text-sm font-semibold text-blue-900">Run Diagnostics</p>
                <p className="text-xs text-blue-700">Test database connection and data access</p>
              </div>
            </div>
          </button>
          <button
            onClick={() => setSettingsPage('notifications')}
            className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <Bell className="w-5 h-5 text-gray-600" />
              <div>
                <p className="text-sm font-semibold text-gray-900">Notifications</p>
                <p className="text-xs text-gray-600">Alerts inside the app</p>
              </div>
            </div>
          </button>
          <button
            onClick={() => setSettingsPage('export')}
            className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <Download className="w-5 h-5 text-gray-600" />
              <div>
                <p className="text-sm font-semibold text-gray-900">Export Data</p>
                <p className="text-xs text-gray-600">Download your route history</p>
              </div>
            </div>
          </button>
          <button
            onClick={() => setSettingsPage('privacy')}
            className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <Shield className="w-5 h-5 text-gray-600" />
              <div>
                <p className="text-sm font-semibold text-gray-900">Privacy & Security</p>
                <p className="text-xs text-gray-600">Your account, and who can see what</p>
              </div>
            </div>
          </button>
        </div>
      </Card>

      <div id="station-messages-settings">
        <StationMessagesSettings />
      </div>

      <PayEstimateSettings />

      <OfficeTimeBasisSettings />

      <Card className="border-2 border-red-200 bg-red-50">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-red-100 rounded-lg flex items-center justify-center">
            <AlertTriangle className="w-5 h-5 text-red-600" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-red-900">Danger Zone</h3>
            <p className="text-xs text-red-700">Irreversible actions</p>
          </div>
        </div>
        <div className="space-y-2">
          <button
            onClick={() => setShowDeleteDataModal(true)}
            className="w-full flex items-center justify-between p-3 bg-white border-2 border-red-200 rounded-lg hover:bg-red-50 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <Trash2 className="w-5 h-5 text-red-600" />
              <div>
                <p className="text-sm font-semibold text-red-900">Delete Test Data</p>
                <p className="text-xs text-red-700">Remove all route history, waypoints, and sessions</p>
              </div>
            </div>
          </button>
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center">
            <Info className="w-5 h-5 text-gray-600" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">About</h3>
            <p className="text-xs text-gray-600">App information and support</p>
          </div>
        </div>
        <div className="space-y-3">
          <button
            onClick={copyStamp}
            className="w-full p-3 bg-gray-50 rounded-lg text-left hover:bg-gray-100 transition-colors"
            aria-label="App version, tap to copy"
          >
            <span className="block text-xs text-gray-500">Version</span>
            <span className="block text-sm font-medium text-gray-900 mt-0.5">{stamp}</span>
            <span className="block text-[11px] text-gray-500 mt-1">
              {stampCopied ? 'Copied.' : 'Tap to copy. Send this with any bug report.'}
            </span>
          </button>
          <button
            onClick={() => setShowWhatsNew(true)}
            className="w-full flex justify-between items-center p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors text-left"
          >
            <span className="text-sm text-gray-700">What’s new</span>
            <span className="text-xs text-gray-500">Read again</span>
          </button>
          <div className="p-3 bg-blue-50 rounded-lg border border-blue-200">
            <p className="text-xs text-blue-900 font-semibold mb-1">Postal Route Tracker</p>
            <p className="text-xs text-blue-700">
              Track mail volume, predict street time, and analyze your delivery performance.
            </p>
            <p className="text-[11px] text-blue-700 mt-2">
              Tip: if something looks unfixed, check the version above first. An old date means your phone is still showing an old copy.
            </p>
          </div>
        </div>
      </Card>

      {showWhatsNew && <WhatsNewModal showPast onClose={() => setShowWhatsNew(false)} />}

      {settingsPage === 'notifications' && (
        <NotificationsPage onClose={() => setSettingsPage(null)} />
      )}
      {settingsPage === 'export' && (
        <ExportDataPage onClose={() => setSettingsPage(null)} />
      )}
      {settingsPage === 'privacy' && (
        <PrivacySecurityPage
          onClose={() => setSettingsPage(null)}
          onOpenExport={() => setSettingsPage('export')}
          onGoToStationMessages={goToStationMessages}
        />
      )}

      {routeToDelete && (
        <DeleteRouteDialog
          route={routeToDelete}
          onClose={() => setRouteToDelete(null)}
          onDeleted={async () => { await loadUserRoutes(); }}
        />
      )}

      {routeToChange && (
        <RouteChangedDialog
          route={routeToChange}
          onClose={() => setRouteToChange(null)}
          onSaved={async ({ openWaypoints } = {}) => {
            const target = routeToChange;
            setRouteToChange(null);
            await loadUserRoutes();
            if (openWaypoints && target) {
              setWaypointRoute(useRouteStore.getState().routes[target.id] || target);
            }
          }}
        />
      )}

      {/* RouteSetupModal is edit-only now: creating a route runs
          the guided setup flow shared with first-login setup
          (checklist item 55), opened by the Add Route buttons. */}
      <RouteSetupModal
        isOpen={showRouteModal}
        onClose={() => {
          setShowRouteModal(false);
          setEditingRoute(null);
        }}
        onSave={handleUpdateRoute}
        editRoute={editingRoute}
      />

      <AddRouteFlow
        isOpen={showAddRouteFlow}
        onClose={() => setShowAddRouteFlow(false)}
      />

      <RouteEvaluationModal
        isOpen={showEvaluationModal}
        onClose={() => setShowEvaluationModal(false)}
        routeId={currentRouteId}
      />

      <DeleteTestDataModal
        isOpen={showDeleteDataModal}
        onClose={() => setShowDeleteDataModal(false)}
        onSuccess={handleDeleteDataSuccess}
      />

      {waypointRoute && (
        <RouteWaypointSetupModal route={waypointRoute} onClose={() => setWaypointRoute(null)} />
      )}

      <DiagnosticsModal
        isOpen={showDiagnosticsModal}
        onClose={() => setShowDiagnosticsModal(false)}
      />
    </div>
  );
}
