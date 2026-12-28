import { format, parseISO } from 'date-fns';
import { isManualDay } from '../utils/manualDay.js';

export function calculateRecordDays(history) {
  if (!history || history.length === 0) {
    return null;
  }

  const records = {
    dps: { value: 0, date: null },
    letters: { value: 0, date: null },
    flats: { value: 0, date: null },
    packages: { value: 0, date: null },
    parcels: { value: 0, date: null },
    spurs: { value: 0, date: null }
  };

  history.forEach(day => {
    // Days the carrier excluded from averages hold no records either
    // (checklist item 58). Same dual-spelling check the averages use:
    // converted history rows carry excludeFromAverages, raw rows
    // carry exclude_from_averages (predictionService / routeStats).
    if (day.exclude_from_averages || day.excludeFromAverages) return;
    // A day added by hand (checklist item 60) is pay-only: typed
    // hours set no records, even when the row carries volumes.
    if (isManualDay(day)) return;
    if (day.dps > records.dps.value) {
      records.dps.value = day.dps;
      records.dps.date = day.date;
    }
    if (day.letters > records.letters.value) {
      records.letters.value = day.letters;
      records.letters.date = day.date;
    }
    if (day.flats > records.flats.value) {
      records.flats.value = day.flats;
      records.flats.date = day.date;
    }
    // SPRs ride the converted history shape as `sprs`:
    // convertHistoryFieldNames maps the database column `spurs` to
    // `sprs`, so converted rows (what Stats actually receives) have
    // no `spurs` key at all. Resolve both spellings, the same dual
    // check as the exclude flag above (.65 fix: reading day.spurs
    // alone left the SPRs record at 0 forever and made Packages
    // equal Parcels, because the SPR half of the sum was undefined).
    const sprs = day.sprs ?? day.spurs ?? 0;
    // Packages is the combined day: parcels (bigger than a shoebox)
    // plus SPRs, Dana's terminology ruling, Dec 27, 2026.
    const packages = (day.parcels || 0) + sprs;
    if (packages > records.packages.value) {
      records.packages.value = packages;
      records.packages.date = day.date;
    }
    if (day.parcels > records.parcels.value) {
      records.parcels.value = day.parcels;
      records.parcels.date = day.date;
    }
    if (sprs > records.spurs.value) {
      records.spurs.value = sprs;
      records.spurs.date = day.date;
    }
  });

  const hasAnyRecords = Object.values(records).some(record => record.value > 0);
  return hasAnyRecords ? records : null;
}

export function formatRecordValue(value, category) {
  if (value === 0) return 'No data';
  
  // FIXED: Convert feet to pieces for letters and flats
  let displayValue = value;
  if (category === 'letters') {
    // 227 letters per foot, round up
    displayValue = Math.ceil(value * 227);
  } else if (category === 'flats') {
    // 115 flats per foot, round up
    displayValue = Math.ceil(value * 115);
  }
  
  const formattedNumber = displayValue.toLocaleString();
  
  // SPRs are pieces like everything else on the card (.65: the old
  // 'routes' wording was a leftover that only stayed hidden because
  // the SPRs line never rendered).
  if (category === 'dps' || category === 'letters' || category === 'flats' || category === 'packages' || category === 'parcels' || category === 'spurs') {
    return `${formattedNumber} pieces`;
  }
  
  return formattedNumber;
}

export function formatRecordDate(dateString) {
  if (!dateString) return 'N/A';
  
  try {
    const date = parseISO(dateString);
    return format(date, 'MMMM d, yyyy');
  } catch (error) {
    return dateString;
  }
}
