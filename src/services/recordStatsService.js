import { format, parseISO } from 'date-fns';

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
    // Packages is the combined day: parcels (bigger than a shoebox)
    // plus SPRs, Dana's terminology ruling, Dec 27, 2026.
    const packages = (day.parcels || 0) + (day.spurs || 0);
    if (packages > records.packages.value) {
      records.packages.value = packages;
      records.packages.date = day.date;
    }
    if (day.parcels > records.parcels.value) {
      records.parcels.value = day.parcels;
      records.parcels.date = day.date;
    }
    if (day.spurs > records.spurs.value) {
      records.spurs.value = day.spurs;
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
  
  if (category === 'dps' || category === 'letters' || category === 'flats' || category === 'packages' || category === 'parcels') {
    return `${formattedNumber} pieces`;
  } else if (category === 'spurs') {
    return `${formattedNumber} routes`;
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
