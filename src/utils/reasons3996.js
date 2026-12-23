// 3996 reason builder (upgraded Dec 23, 2026, board meeting follow-up).
//
// Reads the carrier's logged day and drafts Item J reasons in the form
// language of the 40-reason list (routewise-team/3996-reasons-list-
// 2026-12-23.md): numbers beat labels, name what made today different,
// state conditions not conclusions. Pure and dependency-free so the
// wording contract can be unit-tested in Node; the modal is a shell.
//
// Fields wired in: volumes vs the route's own history and base parcels,
// DPS, flats/letters footage, boxholder (cased + size, or door-to-door
// third bundle), curtailed letters/flats, day flags by name, safety
// talk, daily log flags and delay minutes, assistance minutes, and the
// day's weather context (snow/ice, extreme heat). There are no app
// fields for vehicle trouble, road construction, access problems, hold
// counts, or restrictions, so those reasons stay the carrier's pencil.

function clampCount(n) {
  const v = typeof n === 'string' ? parseInt(n, 10) : n;
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.round(v));
}

function toFeet(raw) {
  const v = typeof raw === 'string' ? parseFloat(raw) : raw;
  return Number.isFinite(v) ? Math.max(0, v) : 0;
}

// Footage is worked in quarter feet; print 6.5, not 6.5000001.
function fmtFt(v) {
  return String(Math.round(v * 4) / 4);
}

function fmtCount(n) {
  return Math.round(n).toLocaleString('en-US');
}

function percentile(values, p) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const w = idx - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

export function computeThresholds({ history, getValue, fallback }) {
  const rows = (history || [])
    .map(getValue)
    .filter((n) => Number.isFinite(n) && n > 0);

  // Need enough history to be meaningful; otherwise fall back.
  if (rows.length < 10) {
    return { ...fallback, basis: 'fallback' };
  }

  const aboveNormal = Math.round(percentile(rows, 0.80) || fallback.aboveNormal);
  const heavy = Math.round(percentile(rows, 0.90) || fallback.heavy);

  return {
    aboveNormal: Math.max(1, Math.min(heavy - 1, aboveNormal)),
    heavy: Math.max(aboveNormal + 1, heavy),
    basis: 'history',
  };
}

// The carrier's own normal for a field: the median logged day. The
// list's rule is that one number alone can be waved off; today's number
// next to the route's normal is what makes a reason stick. Returns
// null until there are at least 5 logged days to take a median of.
export function historyNormal(history, getValue) {
  const rows = (history || [])
    .map(getValue)
    .filter((n) => Number.isFinite(n) && n > 0);
  if (rows.length < 5) return null;
  return percentile(rows, 0.5);
}

function countGetter(field) {
  return (d) => {
    const v = typeof d?.[field] === 'string' ? parseInt(d[field], 10) : (d?.[field] || 0);
    return Number.isFinite(v) ? v : 0;
  };
}

function feetGetter(field) {
  return (d) => {
    const v = typeof d?.[field] === 'string' ? parseFloat(d[field]) : (d?.[field] || 0);
    return Number.isFinite(v) ? v : 0;
  };
}

function sprsOf(d) {
  const sprs = d?.sprs ?? d?.spurs ?? 0;
  const n = typeof sprs === 'string' ? parseInt(sprs, 10) : sprs;
  return Number.isFinite(n) ? n : 0;
}

function normalSuffix(normal, format) {
  return normal != null ? ` (normal about ${format(normal)})` : '';
}

export function buildReasons3996({
  todayInputs,
  prediction,
  history,
  baseParcels,
  dayFlagDefs = [],
  weatherToday = null,
  weatherYesterday = null,
  assistanceToday = null,
}) {
  const reasons = [];

  const dps = clampCount(todayInputs?.dps);
  const flatsFeet = toFeet(todayInputs?.flats);
  const lettersFeet = toFeet(todayInputs?.letters);
  const parcels = clampCount(todayInputs?.parcels);
  const sprs = clampCount(todayInputs?.sprs);
  const hasBoxholder = !!todayInputs?.hasBoxholder;
  const casedBoxholder = !!todayInputs?.casedBoxholder;
  const casedBoxholderType = String(todayInputs?.casedBoxholderType || '');
  const safetyTalkMin = clampCount(todayInputs?.safetyTalk);
  const curtailedLetters = toFeet(todayInputs?.curtailedLetters);
  const curtailedFlats = toFeet(todayInputs?.curtailedFlats);

  const log = todayInputs?.dailyLog || {};

  // Parcels against the route's own base: the strongest parcel reason
  // on the list, because the base makes the overage undeniable.
  const base = typeof baseParcels === 'string' ? parseInt(baseParcels, 10) : baseParcels;
  if (Number.isFinite(base) && base != null && parcels > base) {
    reasons.push(`Parcels ${fmtCount(parcels)} (route base ${fmtCount(base)}), SPRs ${fmtCount(sprs)}.`);
  }

  // Parcel and SPR volume against the carrier's own history.
  const totalPkgs = parcels + sprs;
  const pkgNormalRaw = historyNormal(history, (d) => countGetter('parcels')(d) + sprsOf(d));
  const pkgNormal = pkgNormalRaw != null ? Math.round(pkgNormalRaw) : null;
  const pkgThresholds = computeThresholds({
    history,
    fallback: { aboveNormal: 100, heavy: 150 },
    getValue: (d) => countGetter('parcels')(d) + sprsOf(d),
  });
  if (totalPkgs >= pkgThresholds.heavy) {
    reasons.push(`Parcel volume heavy: ${fmtCount(totalPkgs)} parcels and SPRs${normalSuffix(pkgNormal, fmtCount)}.`);
  } else if (totalPkgs >= pkgThresholds.aboveNormal) {
    reasons.push(`Parcel volume above normal: ${fmtCount(totalPkgs)} parcels and SPRs${normalSuffix(pkgNormal, fmtCount)}.`);
  }

  const sprsNormalRaw = historyNormal(history, sprsOf);
  const sprsNormal = sprsNormalRaw != null ? Math.round(sprsNormalRaw) : null;
  const sprsThresholds = computeThresholds({
    history,
    fallback: { aboveNormal: 50, heavy: 80 },
    getValue: sprsOf,
  });
  if (sprs >= sprsThresholds.heavy) {
    reasons.push(`SPR volume heavy: ${fmtCount(sprs)} SPRs${normalSuffix(sprsNormal, fmtCount)}.`);
  } else if (sprs >= sprsThresholds.aboveNormal) {
    reasons.push(`SPRs above normal: ${fmtCount(sprs)}${normalSuffix(sprsNormal, fmtCount)}.`);
  }

  // DPS, with the route's normal next to today's count.
  const dpsNormalRaw = historyNormal(history, countGetter('dps'));
  const dpsNormal = dpsNormalRaw != null ? Math.round(dpsNormalRaw) : null;
  const dpsThresholds = computeThresholds({
    history,
    fallback: { aboveNormal: 2000, heavy: 3000 },
    getValue: countGetter('dps'),
  });
  if (dps >= dpsThresholds.heavy) {
    reasons.push(`Heavy DPS: ${fmtCount(dps)} pieces${normalSuffix(dpsNormal, fmtCount)}.`);
  } else if (dps >= dpsThresholds.aboveNormal) {
    reasons.push(`DPS above normal: ${fmtCount(dps)} pieces${normalSuffix(dpsNormal, fmtCount)}.`);
  }

  // Flats and letters footage. When both are up, the list's combined
  // line is the cleanest volume reason there is.
  const flatsThresholds = computeThresholds({
    history,
    fallback: { aboveNormal: 8, heavy: 12 },
    getValue: feetGetter('flats'),
  });
  const lettersThresholds = computeThresholds({
    history,
    fallback: { aboveNormal: 6, heavy: 9 },
    getValue: feetGetter('letters'),
  });
  const flatsNormalRaw = historyNormal(history, feetGetter('flats'));
  const lettersNormalRaw = historyNormal(history, feetGetter('letters'));
  const flatsNormal = flatsNormalRaw != null ? Math.round(flatsNormalRaw * 4) / 4 : null;
  const lettersNormal = lettersNormalRaw != null ? Math.round(lettersNormalRaw * 4) / 4 : null;
  const flatsUp = flatsFeet >= flatsThresholds.aboveNormal;
  const lettersUp = lettersFeet >= lettersThresholds.aboveNormal;
  if (flatsUp && lettersUp) {
    reasons.push(`Flats ${fmtFt(flatsFeet)} ft, letters ${fmtFt(lettersFeet)} ft, both above route normal.`);
  } else if (flatsUp) {
    reasons.push(flatsFeet >= flatsThresholds.heavy
      ? `Heavy flats: ${fmtFt(flatsFeet)} ft${normalSuffix(flatsNormal, (n) => `${fmtFt(n)} ft`)}.`
      : `Flats above normal: ${fmtFt(flatsFeet)} ft${normalSuffix(flatsNormal, (n) => `${fmtFt(n)} ft`)}.`);
  } else if (lettersUp) {
    reasons.push(lettersFeet >= lettersThresholds.heavy
      ? `Heavy letters: ${fmtFt(lettersFeet)} ft${normalSuffix(lettersNormal, (n) => `${fmtFt(n)} ft`)}.`
      : `Letters above normal: ${fmtFt(lettersFeet)} ft${normalSuffix(lettersNormal, (n) => `${fmtFt(n)} ft`)}.`);
  }

  // Coverage. A cased boxholder names its size; a boxholder worked
  // door to door is the third bundle on the street, which is how the
  // list phrases that reason.
  if (casedBoxholder) {
    const size = casedBoxholderType === 'letters' ? 'letter size' : 'flat size';
    reasons.push(`Full coverage today: cased boxholder (${size}), all stops on route.`);
  } else if (hasBoxholder) {
    reasons.push('Third bundle today: boxholder worked door to door, all stops on route.');
  }

  // Yesterday's curtailed mail is today's extra volume.
  if (curtailedLetters > 0 || curtailedFlats > 0) {
    const parts = [];
    if (curtailedLetters > 0) parts.push(`${fmtFt(curtailedLetters)} ft letters`);
    if (curtailedFlats > 0) parts.push(`${fmtFt(curtailedFlats)} ft flats`);
    reasons.push(`Working curtailed mail: ${parts.join(', ')}.`);
  }

  // Day flags: the carrier's own named extras, which are exactly the
  // "what made today different" reasons. A flag id with no known name
  // is skipped; the helper never invents a name.
  const defsById = new Map((dayFlagDefs || []).map((f) => [String(f?.id), f?.name]));
  const checkedFlags = Array.isArray(todayInputs?.dayFlags) ? todayInputs.dayFlags : [];
  for (const id of checkedFlags) {
    const name = defsById.get(String(id));
    if (name) reasons.push(`Extra load today: ${name}.`);
  }

  // Management's own meeting, management's own minutes.
  if (safetyTalkMin > 0) {
    reasons.push(`Stand-up talk / safety talk: ${safetyTalkMin} minutes.`);
  }

  // Daily log flags and delay minutes.
  if (log.lateMail) reasons.push('Late mail / delayed distribution this morning.');
  if (log.lateParcels) reasons.push('Late parcels this morning.');

  const waiting = clampCount(log.waitingOnParcelsMinutes);
  if (waiting > 0) reasons.push(`Waiting on parcels this morning: ${waiting} minutes.`);

  const acct = clampCount(log.accountablesMinutes);
  if (acct > 0) reasons.push(`Accountables and clerk delays: ${acct} minutes.`);

  const interruptions = clampCount(log.casingInterruptionsMinutes);
  if (interruptions > 0) reasons.push(`Casing interruptions: ${interruptions} minutes.`);

  // Assistance the carrier logged for today.
  const assistMin = clampCount(assistanceToday?.assistanceMinutes);
  if (assistanceToday?.auxiliaryAssistance && assistMin > 0) {
    reasons.push(`Assistance received: ${assistMin} minutes of the route covered by another carrier.`);
  } else if (assistanceToday?.auxiliaryAssistance) {
    reasons.push('Assistance received on the route today.');
  }

  // Weather context for the day. Snow that fell yesterday or overnight
  // is the surface the carrier starts on this morning.
  const snowIn = Math.max(
    Number.isFinite(weatherToday?.snowfallIn) ? weatherToday.snowfallIn : 0,
    Number.isFinite(weatherYesterday?.snowfallIn) ? weatherYesterday.snowfallIn : 0,
  );
  if (snowIn >= 0.5) {
    reasons.push(`Snow and ice, about ${fmtFt(Math.round(snowIn * 4) / 4)} in of snow, untreated walking surfaces, slowed delivery all day.`);
  } else if (
    Number.isFinite(weatherToday?.precipIn) && weatherToday.precipIn >= 0.25 &&
    Number.isFinite(weatherToday?.tempMaxF) && weatherToday.tempMaxF <= 34
  ) {
    reasons.push('Ice and freezing rain, untreated walking surfaces, slowed delivery all day.');
  }
  if (Number.isFinite(weatherToday?.tempMaxF) && weatherToday.tempMaxF >= 95) {
    reasons.push(`Extreme heat, high about ${Math.round(weatherToday.tempMaxF)} degrees, working under heat safety rules.`);
  }

  const other = clampCount(log.otherDelayMinutes);
  if (other > 0) reasons.push(`Other delays: ${other} minutes.`);

  const notes = String(log.notes || '').trim();
  if (notes) reasons.push(`Other: ${notes}`);

  // Prediction-based nudge (if we have it)
  if (prediction?.overtime > 0) {
    reasons.unshift('Overtime needed to complete route safely and accurately.');
  }

  // De-dupe and keep short
  const cleaned = Array.from(new Set(reasons)).slice(0, 8);

  if (cleaned.length === 0) {
    return [
      'Workload conditions require additional time to complete the route safely and accurately.',
      'Unanticipated conditions encountered during the workday.',
    ];
  }

  return cleaned;
}
