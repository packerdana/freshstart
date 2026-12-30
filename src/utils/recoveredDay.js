/**
 * recoveredDay: closing a day whose End Tour was forgotten (team
 * proposal, Dec 27, 2026; Dana approved the design the same night).
 *
 * The problem: streetTimeService.getActiveSession only looks for an
 * open 721 row dated today, so a street session left open on a past
 * date is invisible everywhere, and streetTimeHistoryService only
 * reads rows with an end_time, so the forgotten day never lands in
 * History at all: no pay hours, a hole in the learning pools, and no
 * warning anywhere. This module is the pure half of the fix; the
 * service (services/recoveredDayService.js) does the reading and
 * writing, and the Office screen shows the "Close yesterday" card.
 *
 * The rules, from the proposal:
 *  - Detection is one lookup when the Office screen loads: any open
 *    721 dated before today. Nothing is ever closed by a clock, a
 *    sweep, or a guess; the carrier confirms the finish.
 *  - The pre-filled finish comes from the best evidence the app
 *    already holds, ranked (pickEndEvidence below): a PM office
 *    (744) start or a Back to Office (722) segment start first, then
 *    the Return to Office tap, then the end of the day's last closed
 *    timer row when it bounds the day past the last delivery, and
 *    only as a floor, the last delivery tap. Break and lunch timer
 *    ends are corroboration only and never reach the picker; the
 *    morning prediction is a guess, not a record, and never
 *    pre-fills anything.
 *  - The closed day is stamped recovered in its daily_log (what the
 *    evidence was, the evidence time, the confirmed finish, and
 *    when it was confirmed), counts in pay in full, and is excluded
 *    from averages and learning with exclusion_reason "recovered":
 *    the finish is a reconstruction, and one wrong finish time
 *    would teach the model a lie it repeats every morning. The
 *    weekly accuracy report skips excluded days, so it never grades
 *    a morning prediction against a rebuilt finish either.
 *
 * The second detection branch (2026.12.85, checklist item 81, the
 * End-of-Tour brainstorm's idea 2): the open-721 rule above misses
 * the carrier who came back and ran PM office time, because
 * starting 744 ends the 721. Her day has street time recorded and
 * no completion save, yet left no orphan, so no card ever offered
 * to close it. groupUnsavedStreetDays below groups those days
 * (closed 721 rows, no completion save in route_history) and the
 * Office screen gives them the same card, with the day's PM
 * office end as the leading evidence: the last sign of that day
 * is when the PM work stopped, not when it started.
 */

export const RECOVERED_EXCLUSION_REASON = 'recovered';

const ms = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const latestAfter = (times, floorMs) => {
  let best = null;
  for (const t of times || []) {
    const v = ms(t);
    if (v != null && v > floorMs && (best == null || v > best)) best = v;
  }
  return best;
};

/**
 * The strict Return to Office finder, the same one the Street
 * screen uses (WaypointsScreen): sequence 99, or a name carrying
 * both "return" and "post office". The loose name-contains-return
 * match in the prediction service is not evidence grade.
 */
export function isReturnToOfficeWaypoint(waypoint) {
  if (!waypoint) return false;
  const seq = Number(waypoint.sequence_number ?? waypoint.sequence);
  if (seq === 99) return true;
  const name = String(waypoint.address ?? waypoint.name ?? '').toLowerCase();
  return name.includes('return') && name.includes('post office');
}

/**
 * Pick the finish time the evidence supports for an orphaned street
 * segment. Every candidate must fall after the segment's start; a
 * time at or before it says nothing about when the day ended.
 *
 * Inputs (all epoch ms, lists may be empty):
 *  - streetStartMs: the open segment's start.
 *  - pmOfficeEnds: 744 (PM office) session ends that day. Only a
 *    day whose street clock already stopped can hold one (a 744
 *    start is what stops it), so for the open-721 branch this list
 *    is empty in practice and the ranking below is untouched.
 *  - pmOfficeStarts: 744 (PM office) session starts that day.
 *  - officeRestarts: 722 segment starts that day (the morning 722
 *    starts before street time, so the picker drops it itself).
 *  - returnTapMs: the Return to Office waypoint completion.
 *  - lastClosedRowEndMs: the end of the day's last closed timer
 *    row, break rows and the street rows themselves already left
 *    out by the caller.
 *  - lastDeliveryMs: the day's last waypoint completion.
 *
 * Ranking: a PM office end leads when one exists (the carrier
 * finished his PM work and left; nothing on the day speaks later).
 * The office evidence leads after that (the carrier was back at
 * the building and tapped to start office work; when both kinds
 * exist, the later start is the moment street time actually
 * gave way).
 * The Return tap is next (a deliberate tap at the office door).
 * A closed timer row's end only counts when it falls after the
 * last delivery: before that it can be a helping row that closed
 * mid-route, which bounds nothing. The last delivery is the floor:
 * the carrier was still on the street then, and the drive back
 * came after, so it carries isFloor and the card says so.
 *
 * Returns { kind, timeMs, isFloor } or null when the day left no
 * usable sign at all.
 */
export function pickEndEvidence({
  streetStartMs,
  pmOfficeEnds = [],
  pmOfficeStarts = [],
  officeRestarts = [],
  returnTapMs = null,
  lastClosedRowEndMs = null,
  lastDeliveryMs = null,
} = {}) {
  const start = ms(streetStartMs);
  if (start == null) return null;

  const pmEnd = latestAfter(pmOfficeEnds, start);
  if (pmEnd != null) {
    return { kind: 'pm-office-end', timeMs: pmEnd, isFloor: false };
  }

  const pm = latestAfter(pmOfficeStarts, start);
  const office = latestAfter(officeRestarts, start);
  if (pm != null || office != null) {
    if (pm != null && (office == null || pm >= office)) {
      return { kind: 'pm-office', timeMs: pm, isFloor: false };
    }
    return { kind: 'back-to-office', timeMs: office, isFloor: false };
  }

  const ret = ms(returnTapMs);
  if (ret != null && ret > start) {
    return { kind: 'return-tap', timeMs: ret, isFloor: false };
  }

  const closedEnd = ms(lastClosedRowEndMs);
  const delivery = ms(lastDeliveryMs);
  if (closedEnd != null && closedEnd > start && delivery != null && closedEnd > delivery) {
    return { kind: 'last-timer', timeMs: closedEnd, isFloor: false };
  }

  if (delivery != null && delivery > start) {
    return { kind: 'last-delivery', timeMs: delivery, isFloor: true };
  }

  return null;
}

/**
 * The card's evidence sentence, verbatim, for a picked kind.
 * `timeLabel` is the formatted evidence time ("4:12 PM"). The
 * floor case is honest about what the time leaves out; that
 * sentence is part of the feature, not decoration.
 */
export function evidenceSentence(kind, timeLabel) {
  switch (kind) {
    case 'pm-office-end':
      return `The last sign of that day was PM office work ending at ${timeLabel}.`;
    case 'pm-office':
      return `The last sign of that day was PM office work starting at ${timeLabel}.`;
    case 'back-to-office':
      return `The last sign of that day was office work starting again at ${timeLabel}.`;
    case 'return-tap':
      return `You tapped Return to Office at ${timeLabel}.`;
    case 'last-timer':
      return `Your last finished timer that day ended at ${timeLabel}.`;
    case 'last-delivery':
      return `Your last stop was marked done at ${timeLabel}. The drive back is not in that time, so check it before you close.`;
    default:
      return `We could not find a later sign of that day, so the time below starts at your street start. Pick the time you actually got back.`;
  }
}

/**
 * Group open 721 rows into orphaned days: one entry per
 * (route, date), oldest first, today and future rows left out (a
 * session dated today is today's business, not an orphan). The
 * day's street start for evidence purposes is the LATEST open
 * segment's start: evidence has to fall after the segment that is
 * actually still running. Rows without a route cannot be saved to
 * history and are skipped.
 */
export function groupOrphanDays(openRows, todayKey) {
  const byKey = new Map();
  for (const row of openRows || []) {
    if (!row || row.code !== '721' || row.end_time) continue;
    if (!row.route_id || !row.date) continue;
    if (todayKey && row.date >= todayKey) continue;
    const key = `${row.route_id}|${row.date}`;
    if (!byKey.has(key)) {
      byKey.set(key, { routeId: row.route_id, date: row.date, openSegments: [] });
    }
    byKey.get(key).openSegments.push(row);
  }
  const orphans = [...byKey.values()].map((orphan) => {
    const segments = [...orphan.openSegments].sort(
      (a, b) => new Date(a.start_time) - new Date(b.start_time)
    );
    const last = segments[segments.length - 1];
    const first = segments[0];
    return {
      routeId: orphan.routeId,
      date: orphan.date,
      openSegments: segments,
      streetStartMs: new Date(last.start_time).getTime(),
      firstStreetStartMs: new Date(first.start_time).getTime(),
    };
  });
  orphans.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.streetStartMs - b.streetStartMs));
  return orphans;
}

const logOf = (day) => day?.dailyLog ?? day?.daily_log ?? null;

/**
 * True when a route_history row already resolves its day, so
 * detection must never offer to close it again: a completion
 * save (End Tour, or a recovered close, which writes one too)
 * leaves its actual clock-out, and a salvaged day carries its
 * stamp in the log. The volumes autosave's row has neither: it
 * can carry a daily_log (the morning capture lives there) but
 * never a clock-out, which is the same saved test the last-stop
 * fork reads (checklist item 80). Accepts either field spelling,
 * the mapped row or the raw one.
 */
export function hasCompletionSave(day) {
  if (!day) return false;
  const clockOut = day.actualClockOut ?? day.actual_clock_out ?? null;
  if (clockOut != null && String(clockOut).trim() !== '') return true;
  return isRecoveredDay(day) || isSalvagedDay(day);
}

/**
 * The set-level form, for a caller holding a route's whole
 * history (build .87, checklist item 85): true when ANY row
 * carries a completion save. A route whose rows are all
 * unresolved volumes-autosave rows has no saved day yet, which
 * is what keeps it brand-new in the anchor-seeding test.
 */
export function hasAnyCompletionSave(rows) {
  return (rows || []).some((row) => hasCompletionSave(row));
}

/**
 * The second detection branch (2026.12.85): group CLOSED 721
 * rows into unsaved street days, one entry per (route, date),
 * oldest first. A day lands here when its street time was
 * recorded (the 721 ended, in practice because a 744 start ended
 * it) but the day was never saved. Two key sets keep the
 * branches from ever double-surfacing a day and keep saved days
 * out entirely:
 *  - openKeys: "routeId|date" keys the open-721 branch already
 *    claimed (a day with any segment still open is that
 *    branch's, whole);
 *  - savedKeys: keys whose route_history row resolves the day
 *    (hasCompletionSave).
 * Rows without an end_time are not this branch's input and are
 * ignored if passed; today and future rows are left out, and
 * routeless rows are skipped, exactly as in groupOrphanDays.
 * The street start semantics mirror the first branch: the
 * latest segment's start is the evidence floor.
 */
export function groupUnsavedStreetDays(closedRows, { todayKey, openKeys, savedKeys } = {}) {
  const byKey = new Map();
  for (const row of closedRows || []) {
    if (!row || row.code !== '721' || !row.end_time) continue;
    if (!row.route_id || !row.date) continue;
    if (todayKey && row.date >= todayKey) continue;
    const key = `${row.route_id}|${row.date}`;
    if (openKeys?.has(key) || savedKeys?.has(key)) continue;
    if (!byKey.has(key)) {
      byKey.set(key, { routeId: row.route_id, date: row.date, closedSegments: [] });
    }
    byKey.get(key).closedSegments.push(row);
  }
  const orphans = [...byKey.values()].map((orphan) => {
    const segments = [...orphan.closedSegments].sort(
      (a, b) => new Date(a.start_time) - new Date(b.start_time)
    );
    const last = segments[segments.length - 1];
    const first = segments[0];
    return {
      routeId: orphan.routeId,
      date: orphan.date,
      closedSegments: segments,
      streetStartMs: new Date(last.start_time).getTime(),
      firstStreetStartMs: new Date(first.start_time).getTime(),
      unsaved: true,
    };
  });
  orphans.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.streetStartMs - b.streetStartMs));
  return orphans;
}

/**
 * A new dailyLog carrying the recovered stamp: what the evidence
 * was, the evidence time, the finish the carrier confirmed, and
 * when they confirmed it. The stamp is what says the finish was
 * reconstructed, not tapped; the 721 row itself just gets its
 * end_time, exactly as a tapped End Tour would leave it.
 */
export function withRecoveredStamp(dailyLog, { evidence, evidenceTimeMs, confirmedEndMs, confirmedAtMs } = {}) {
  return {
    ...(dailyLog || {}),
    recovered: {
      evidence: evidence || 'none',
      evidenceTime: evidenceTimeMs != null ? new Date(evidenceTimeMs).toISOString() : null,
      confirmedEndTime: confirmedEndMs != null ? new Date(confirmedEndMs).toISOString() : null,
      confirmedAt: confirmedAtMs != null ? new Date(confirmedAtMs).toISOString() : null,
    },
  };
}

/** True when the day carries the recovered stamp. */
export function isRecoveredDay(day) {
  return !!logOf(day)?.recovered;
}

/**
 * "Not now" snoozes the card for the rest of the day it was
 * dismissed on; it returns the next morning until the day is
 * closed, because the hole in pay and history does not heal
 * itself. The decision is pure so it can be pinned: the card is
 * hidden only while the dismissal date IS today.
 */
export function orphanSnoozeKey(routeId, date) {
  return `rw_close_yesterday_snooze:${routeId}:${date}`;
}

export function isOrphanSnoozed(snoozedOnKey, todayKey) {
  return !!snoozedOnKey && snoozedOnKey === todayKey;
}

/**
 * Build .105 (checklist item 108): "Not now" snoozes the whole
 * backlog, not just the day on the card. Dana's ruling, Dec 30,
 * 2026, after tester Doug Wilson faced about a hundred
 * unfinished days at the time clock: the old snooze stamped
 * only the shown day, so the next orphan took its place and
 * the carrier was chained through all of them in the morning.
 * The stamps are the same per-day keys as ever, one for every
 * orphan in the found list, all valued today, so the whole
 * list stays hidden for the rest of today and returns
 * tomorrow, oldest first, as before. Closing a day still
 * advances to the next one; only the escape changed.
 */
export function orphanSnoozeStamps(orphans, todayKey) {
  return (orphans || []).map((o) => ({ key: orphanSnoozeKey(o.routeId, o.date), value: todayKey }));
}

/**
 * The way back in (build .105, checklist item 108): while a
 * snoozed backlog exists, the Office screen keeps a quiet
 * line where the card sits, so a carrier can open the
 * close-out flow on their own time, off the clock, instead of
 * only when the morning card asks. The line's words, pinned:
 * it names the count and nothing else.
 */
export function unfinishedDaysLine(count) {
  return count === 1 ? 'You have 1 unfinished day.' : `You have ${count} unfinished days.`;
}

/**
 * The line shows only while no card is up: the card itself is
 * the louder door, and a backlog with a card showing needs no
 * second invitation.
 */
export function unfinishedLineVisible(backlogCount, cardShowing) {
  return backlogCount > 0 && !cardShowing;
}

/**
 * The "I don't know" path's words (Dana's follow-up, Dec 27,
 * 2026, after using the card live that morning): a carrier who
 * does not know when the day ended cannot honestly close it.
 * Since 2026.12.44 the link names the carrier's situation and
 * leads to SALVAGE first (save what is finished; the team
 * proposal orphan-delete-salvage-proposal-2026-12-27.md, Dana
 * approved the same day), and the whole-day delete sits one
 * level deeper, from the salvage step. Deleting is always two
 * steps: nothing is removed until the carrier confirms on the
 * delete step, where the cost is stated plainly first, now
 * including the truth that deleting also throws away the
 * finished office time and mail counts salvage would have kept.
 * `dayLabel` is the card's own label for the day ("yesterday",
 * or a long date like "Friday, December 25").
 */
export const ORPHAN_DELETE_LINK_TEXT = "I don't know when I finished";

export function orphanDeleteConfirmText(dayLabel) {
  return `Deleting ${dayLabel} removes the whole day for good. It also throws away your office time and your mail counts for that day. It will not appear in your History, it will not count in your pay, and there is no way to bring it back.`;
}

/**
 * Salvage (2026.12.44): the primary "I don't know" resolution.
 * The unknown on an orphaned day is one number, when street
 * time ended. The finished facts around it (the morning office
 * time, derived from the route start to the recorded street
 * start; the autosaved volumes; every completed stop's real
 * time) are real work and real data, so salvage keeps them,
 * drops the street time and the open timer rows, and stamps the
 * day salvaged in its daily_log. It deliberately does NOT set
 * exclude_from_averages: the office pair selector
 * (departPrediction.usableOfficeDayPairs) and the waypoint
 * segment sampler (waypointHistoryService's exclusion set) both
 * key off that flag, and flagging the day would blind the two
 * consumers salvage exists to feed. Every street consumer
 * rejects a street-less day on its own evidence (the 120-minute
 * floor in paidMinutesOfDay and the street cleaning, the
 * missing clock-out in the accuracy report), so nothing
 * street-shaped leaks in.
 */
export function withSalvagedStamp(dailyLog, { salvagedAtMs, officeMinutes, pmOfficeMinutes, completedStops } = {}) {
  return {
    ...(dailyLog || {}),
    salvaged: {
      salvagedAt: salvagedAtMs != null ? new Date(salvagedAtMs).toISOString() : null,
      dropped: 'street time',
      officeMinutes: officeMinutes != null ? Math.round(officeMinutes) : null,
      pmOfficeMinutes: pmOfficeMinutes != null ? Math.round(pmOfficeMinutes) : null,
      completedStops: completedStops != null ? completedStops : null,
    },
  };
}

/** True when the day carries the salvaged stamp. */
export function isSalvagedDay(day) {
  return !!logOf(day)?.salvaged;
}

/**
 * Salvage is only offered when there is something worth
 * keeping: a finished office time, recorded volumes, or at
 * least one completed stop. A day with none of those has
 * nothing to save, and the card says so plainly and offers
 * only Close or Delete (the proposal's worth-keeping test).
 */
export function salvageWorthKeeping({ officeMinutes = 0, hasVolumes = false, completedStops = 0 } = {}) {
  return (Number(officeMinutes) || 0) > 0 || !!hasVolumes || (Number(completedStops) || 0) > 0;
}

export const ORPHAN_SALVAGE_BODY =
  'Keep the parts that are finished. Your office time, your mail counts, and your finished stops stay. The street time comes out, because nobody knows when it ended. This day will not count in your street averages.';

export const ORPHAN_SALVAGE_STEER =
  'If you roughly know when you finished, Close keeps more of your day.';

export const ORPHAN_SALVAGE_EMPTY_TEXT =
  'There is nothing finished to keep from this day. No office time, no mail counts, and no finished stops were recorded for it, so the choices are closing it with a finish time or deleting the whole day.';

export const ORPHAN_SALVAGE_DELETE_LINK_TEXT = 'Delete the whole day instead';
