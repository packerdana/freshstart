import { create } from 'zustand';
import useRouteStore from './routeStore';
import { ensureRouteHistoryDay } from '../services/routeHistoryService';
import { effectiveBoxholderCount } from '../utils/boxholderCounts';
import { manualDayOf } from '../utils/manualDay';
import { volumeCountOf } from '../utils/volumeCount';
import { countMarkOf } from '../utils/countMark';
import { examinationOf } from '../utils/examinationDay';

// Fix Day editor state (checklist item 56, Dec 27, 2026).
//
// The editor used to live inside StatsScreen, where three buttons
// opened it: "Edit this day" on the Daily Volume Log, "Fix this day"
// on the Day History card, and "Fix" on the Casing Performance card.
// Item 56 retired the first two cards, so the editor moved into the
// History Daily Timeline, the one day-by-day view left. Its state
// lives here, in one shared store, so every screen that offers the
// editor (the Timeline's Edit this day, Stats' Casing Fix button)
// opens the SAME editor (components/shared/FixDayEditor.jsx) with
// the same behavior. Nothing about the save or move paths changed;
// they run exactly as they ran inside StatsScreen.

export function formFromRecord(record) {
  const manualStamp = manualDayOf(record);
  // Counted by hand (build .115, item 131): a hand-counted day
  // reopens in piece fields, not feet. The stamp rides the form
  // whole (its curtailed pieces included, which this editor has
  // never had fields for) and the received pair's pieces ride as
  // editable strings beside the feet they convert to.
  const volumeCount = volumeCountOf(record);
  // The 1838-C mark and its Line 23 minutes (build .117, items
  // 133 + 134): the stamp rides the form whole, with the mark
  // as a checkbox and the minutes as an editable string, the
  // same shape the volumeCount stamp uses above.
  const countMark = countMarkOf(record);
  // The 3999 mark and its waypoints choice (build .118, item
  // 132): the stamp rides the form whole, with the mark as a
  // checkbox and the choice as a yes/no the editor renders;
  // the End of Day answers ride the stamp untouched (this
  // editor has never had fields for them).
  const examination = examinationOf(record);
  return {
    volumeCount,
    lettersPieces: volumeCount ? String(volumeCount.letters) : '',
    flatsPieces: volumeCount ? String(volumeCount.flats) : '',
    countMark,
    countMarked: !!countMark,
    countingMinutes: countMark ? String(countMark.countingMinutes || '') : '',
    examination,
    examMarked: !!examination,
    examWaypoints: examination && !examination.waypoints ? 'no' : 'yes',
    // A day added by hand (checklist item 60) opens in the
    // editor's hand panel instead of the volume grid: its kind
    // and entered hours ride the form, and the stamp itself is
    // kept so the editor can tell a hand day from a logged one.
    manualDay: manualStamp,
    manualKind: manualStamp?.kind || 'worked',
    manualHours: manualStamp ? String(manualStamp.hours) : '',
    dps: record.dps ?? '',
    flats: record.flats ?? '',
    letters: record.letters ?? '',
    parcels: record.parcels ?? '',
    sprs: record.sprs ?? '',
    safetyTalk: record.safetyTalk ?? '',
    amOfficeTime: record.officeTime ?? record.office_time ?? '',
    streetTime: record.streetTimeNormalized ?? record.street_time_normalized ?? record.streetTime ?? record.street_time ?? '',
    pmOfficeTime: record.pmOfficeTime ?? record.pm_office_time ?? '',
    hasBoxholder: !!record.hasBoxholder,
    // Boxholder counts (Dec 27, 2026, item 59): the form holds
    // the day's EFFECTIVE counts, so a day saved before the count
    // columns existed opens at one, exactly what it always meant.
    boxholderCount: effectiveBoxholderCount(record.boxholderCount, record.hasBoxholder),
    casedBoxholder: !!record.casedBoxholder,
    casedBoxholderType: record.casedBoxholderType || 'flats',
    casedBoxholderCount: effectiveBoxholderCount(record.casedBoxholderCount, record.casedBoxholder),
    excludeFromAverages: !!record.excludeFromAverages,
    assistance: !!record.auxiliaryAssistance,
    assistanceMinutes: record.assistanceMinutes ?? '',
    notes: record.notes ?? '',
  };
}

const useFixDayStore = create((set) => ({
  open: false,
  record: null,
  form: null,
  moveRouteId: '',
  saving: false,
  moving: false,
  // Bumped after every save or move, so a host screen showing its
  // own copy of the days (the Timeline's summary) can reload.
  savedCount: 0,

  // Open the editor for one date on the current route. Finds the
  // day's route_history row in the store; a day with no row yet
  // (a code-only day in the Timeline) gets one through
  // ensureRouteHistoryDay, then the store history reloads, exactly
  // as the old StatsScreen buttons did it.
  openDay: async (date) => {
    const { history, currentRouteId, loadRouteHistory } = useRouteStore.getState();
    if (!currentRouteId || !date) return;
    let record = (history || []).find((h) => h?.date === date) || null;
    if (!record) {
      try {
        record = await ensureRouteHistoryDay(currentRouteId, date);
        await loadRouteHistory(currentRouteId);
      } catch (e) {
        alert(e?.message || 'No saved day record found yet for that date.');
        return;
      }
    }
    set({
      record,
      form: formFromRecord(record),
      moveRouteId: currentRouteId || '',
      open: true,
    });
  },

  close: () => set({ open: false, record: null }),
  setForm: (updater) =>
    set((s) => ({ form: typeof updater === 'function' ? updater(s.form) : updater })),
  setMoveRouteId: (id) => set({ moveRouteId: id }),
  setSaving: (v) => set({ saving: v }),
  setMoving: (v) => set({ moving: v }),
  markSaved: () => set((s) => ({ savedCount: s.savedCount + 1 })),
}));

export default useFixDayStore;
