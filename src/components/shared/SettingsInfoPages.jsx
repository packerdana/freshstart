import { useMemo, useState } from 'react';
import { X, Bell, Download, Shield, Eye, Trash2, LogOut, ChevronRight } from 'lucide-react';
import Button from './Button';
import Input from './Input';
import useAuthStore from '../../stores/authStore';
import useRouteStore from '../../stores/routeStore';
import { messageAlertsEnabled, setMessageAlertsEnabled } from '../../utils/messageAlertPrefs.js';
import { PASSWORD_RULE_HINT, passwordRuleError } from '../../utils/passwordRule.js';
import { exportRangePresets } from '../../utils/dataExport.js';
import { runDataExport } from '../../services/dataExportService';

// The three Settings pages (checklist item 18, Dec 27, 2026; team
// proposal settings-three-rows-proposal-2026-12-27.md). Each row in
// Settings > Preferences opens one of these as a panel. The rules
// the proposal set, kept in the code so they are hard to break
// later: Notifications carries only the one real alert the app has
// (no toggles for alerts that do not exist, and one honest line
// that lock-screen push comes with the store version); Export
// builds the carrier's own files on the phone, never includes
// Texts, marks pay ESTIMATED inside the files, and keeps waypoint
// times behind a default-off checkbox; Privacy & Security links to
// the one Hide switch instead of copying it, and its account
// deletion row says honestly that the working delete ships with
// the store version while App Help deletion on request works now.

function PageShell({ title, subtitle, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md max-h-[85vh] overflow-auto rounded-xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={title}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900">{title}</h2>
            <p className="text-xs text-gray-600 mt-0.5">{subtitle}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 text-gray-500 hover:text-gray-800">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="mt-4 space-y-4">{children}</div>
        <Button className="w-full mt-5" onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}

function SwitchRow({ icon: Icon, title, description, checked, onChange }) {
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
        <span className={`absolute top-1 w-7 h-7 bg-white rounded-full shadow transition-all ${checked ? 'left-6' : 'left-1'}`} />
      </button>
    </div>
  );
}

function InfoRow({ title, text }) {
  return (
    <div className="p-3 bg-gray-50 rounded-lg">
      <p className="text-sm font-semibold text-gray-900">{title}</p>
      <p className="text-xs text-gray-600 mt-0.5">{text}</p>
    </div>
  );
}

export function NotificationsPage({ onClose }) {
  const [enabled, setEnabled] = useState(() => messageAlertsEnabled());
  const flip = (next) => {
    setEnabled(next);
    setMessageAlertsEnabled(next);
  };
  return (
    <PageShell title="Notifications" subtitle="Alerts inside the app." onClose={onClose}>
      <SwitchRow
        icon={Bell}
        title="New text messages"
        description="A banner under the top of the screen and a count on the Texts tab when a message lands. App Help replies use this same alert."
        checked={enabled}
        onChange={flip}
      />
      <InfoRow
        title="Forgot to end your tour?"
        text="The Close yesterday card waits on the Office screen the next morning. Nothing buzzes, and your day is still there to close."
      />
      <InfoRow
        title="Break and lunch timers"
        text="The timers count down on the Street screen while you work. That countdown is the alert, so there is no separate switch for it."
      />
      <p className="text-xs text-gray-600 px-1">
        Phone alerts that buzz and land on your lock screen come with the store version of RouteWise. The first one will be a same-evening reminder when a tour was never ended.
      </p>
    </PageShell>
  );
}

export function ExportDataPage({ onClose }) {
  const user = useAuthStore((s) => s.user);
  const routesMap = useRouteStore((s) => s.routes);
  const currentRouteId = useRouteStore((s) => s.currentRouteId);
  const routeList = useMemo(
    () => Object.values(routesMap || {}).filter((r) => r?.id).map((r) => ({
      id: r.id,
      label: String(r.routeNumber || r.route_number || 'Route'),
      // The route's own lunch length, for the pay export's shared
      // paid rule (Dec 27, 2026 pay alignment).
      lunchMinutes: Number(r.lunchDuration ?? r.lunch_duration) || undefined,
    })),
    [routesMap]
  );
  const presets = useMemo(() => exportRangePresets(new Date()), []);
  const [presetId, setPresetId] = useState('pay-period');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [routeChoice, setRouteChoice] = useState(() => currentRouteId || 'all');
  const [includeWaypointTimes, setIncludeWaypointTimes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const preset = presets.find((p) => p.id === presetId) || presets[0];
  const from = presetId === 'custom' ? customFrom : preset.from;
  const to = presetId === 'custom' ? customTo : preset.to;

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const chosen = routeChoice === 'all' ? routeList : routeList.filter((r) => r.id === routeChoice);
      if (chosen.length === 0) {
        setError('No route to export yet. Add a route first, then your days can be exported.');
        return;
      }
      const out = await runDataExport({ user, routes: chosen, from, to, includeWaypointTimes });
      setResult(out);
    } catch {
      setError('The export did not finish. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell title="Export Data" subtitle="Your days, in spreadsheet files." onClose={onClose}>
      <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
        <p className="text-xs text-amber-900">
          This file is yours. Once it leaves the app, anyone you send it to can keep it and pass it on. RouteWise never sends your data to the Postal Service.
        </p>
      </div>

      <div>
        <label className="label" htmlFor="export-range">Dates</label>
        <select
          id="export-range"
          className="input-field"
          value={presetId}
          onChange={(e) => setPresetId(e.target.value)}
        >
          {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </div>
      {presetId === 'custom' && (
        <div className="grid grid-cols-2 gap-3">
          <Input label="From" type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
          <Input label="To" type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
        </div>
      )}

      <div>
        <label className="label" htmlFor="export-route">Route</label>
        <select
          id="export-route"
          className="input-field"
          value={routeChoice}
          onChange={(e) => setRouteChoice(e.target.value)}
        >
          <option value="all">All my routes</option>
          {routeList.map((r) => <option key={r.id} value={r.id}>Route {r.label}</option>)}
        </select>
      </div>

      <SwitchRow
        icon={Eye}
        title="Include my stop-by-stop times"
        description="Off unless you turn it on. Your history file already proves your day. Stop times show where you were, minute by minute."
        checked={includeWaypointTimes}
        onChange={setIncludeWaypointTimes}
      />

      <p className="text-xs text-gray-600 px-1">
        Your text messages are never part of an export. They involve other carriers.
      </p>

      <Button className="w-full" onClick={handleExport} disabled={busy}>
        {busy ? 'Building your files…' : 'Download my files'}
      </Button>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {result && (
        <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
          <p className="text-xs text-green-900 font-semibold">Saved: {result.files.join(', ')}</p>
          <p className="text-xs text-green-800 mt-1">Look in your Files or Downloads for them.</p>
          {result.notes.map((n) => <p key={n} className="text-xs text-green-800 mt-1">{n}</p>)}
        </div>
      )}
    </PageShell>
  );
}

export function PrivacySecurityPage({ onClose, onOpenExport, onGoToStationMessages }) {
  const user = useAuthStore((s) => s.user);
  const updatePassword = useAuthStore((s) => s.updatePassword);
  const signOut = useAuthStore((s) => s.signOut);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwError, setPwError] = useState('');

  const handleChangePassword = async () => {
    if (pwBusy) return;
    const ruleError = passwordRuleError(pw);
    if (ruleError) { setPwError(ruleError); return; }
    if (pw !== pw2) { setPwError('The two passwords do not match. Type the same one twice.'); return; }
    setPwBusy(true);
    setPwError('');
    setPwMsg('');
    const { error } = await updatePassword(pw);
    setPwBusy(false);
    if (error) {
      setPwError('That did not go through. Check your connection and try again.');
      return;
    }
    setPw('');
    setPw2('');
    setPwMsg('Your password is changed. Use the new one the next time you sign in.');
  };

  return (
    <PageShell title="Privacy & Security" subtitle="Your account, and who can see what." onClose={onClose}>
      <InfoRow title="Signed in as" text={user?.email || 'Not signed in'} />

      <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg">
        <p className="text-sm font-semibold text-blue-900 mb-1">Who can see your numbers</p>
        <p className="text-xs text-blue-800">
          Your times and predictions are built from your own days, and only you can see them. RouteWise does not send anything to Postal Service management, ever. Your data is not sold.
        </p>
        <p className="text-xs text-blue-800 mt-2">
          The one exception: messages you write to App Help go to RouteWise Support, because that is a channel you choose to write into.
        </p>
        <p className="text-xs text-blue-800 mt-2">
          Carriers in your own office can see your name in the office directory, under the Station Messages rules.
        </p>
      </div>

      <div>
        <p className="text-sm font-semibold text-gray-900 mb-2">Change password</p>
        <Input
          label="New password"
          type="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder="New password"
          helperText={PASSWORD_RULE_HINT}
        />
        <Input
          label="Type it again"
          type="password"
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
          placeholder="Same password again"
        />
        {pwError && <p className="text-xs text-red-600 mb-2">{pwError}</p>}
        {pwMsg && <p className="text-xs text-green-700 mb-2">{pwMsg}</p>}
        <Button className="w-full" onClick={handleChangePassword} disabled={pwBusy}>
          {pwBusy ? 'Changing…' : 'Change password'}
        </Button>
      </div>

      <button
        onClick={onGoToStationMessages}
        className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5 text-gray-600" />
          <div>
            <p className="text-sm font-semibold text-gray-900">Who can find and text you</p>
            <p className="text-xs text-gray-600">Your office listing and your Hide switch live in Station Messages.</p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400" />
      </button>

      <button
        onClick={onOpenExport}
        className="w-full flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <Download className="w-5 h-5 text-gray-600" />
          <div>
            <p className="text-sm font-semibold text-gray-900">Download my data</p>
            <p className="text-xs text-gray-600">Your history, notes, and pay estimates as spreadsheet files.</p>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-gray-400" />
      </button>

      <div className="p-3 bg-gray-50 rounded-lg">
        <div className="flex items-center gap-3">
          <Trash2 className="w-5 h-5 text-gray-600" />
          <p className="text-sm font-semibold text-gray-900">Delete my account</p>
        </div>
        <p className="text-xs text-gray-600 mt-1">
          Full account deletion arrives with the store version of RouteWise. Until then, RouteWise Support will delete your account on request: write in through App Help and ask, and it will be done.
        </p>
      </div>

      <button
        onClick={async () => { await signOut(); }}
        className="w-full flex items-center gap-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors text-left"
      >
        <LogOut className="w-5 h-5 text-gray-600" />
        <p className="text-sm font-semibold text-gray-900">Sign out</p>
      </button>
    </PageShell>
  );
}
