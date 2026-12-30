export function formatMinutesAsTime(minutes) {
  const totalMinutes = Math.round(Math.abs(minutes));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const sign = minutes < 0 ? '-' : '';
  return `${sign}${hours}:${mins.toString().padStart(2, '0')}`;
}

export function formatTimeAMPM(date) {
  let hours = date.getHours();
  let minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  minutes = minutes < 10 ? '0' + minutes : minutes;
  return hours + ':' + minutes + ' ' + ampm;
}

export function parseTime(timeStr) {
  const [hours, minutes] = timeStr.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date;
}

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

export function timeDifference(startTime, endTime) {
  return Math.round((endTime - startTime) / 60000);
}

export function getLocalDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * A daily waypoint row created without a date belongs to the
 * carrier's today (build .87, checklist item 84). The waypoints
 * table defaults date to the database's CURRENT_DATE, and the
 * database clock is UTC: an insert that arrives dateless after
 * 6 PM Central is stamped TOMORROW, and the row vanishes from
 * today's list, which loads only the local date (Dana's evening
 * adds on C069, Dec 29, 2026). A row that carries an explicit
 * date keeps it, untouched.
 */
export function withLocalDateIfMissing(row, today = getLocalDateString()) {
  if (!row || row.date) return row;
  return { ...row, date: today };
}

export function formatDate(date) {
  const options = { weekday: 'short', month: 'short', day: 'numeric' };
  return date.toLocaleDateString('en-US', options);
}

export function decimalHoursToHHMM(decimalHours) {
  if (decimalHours === null || decimalHours === undefined || decimalHours === '') return '';
  const totalMinutes = Math.round(Number(decimalHours) * 60);
  const hours = Math.floor(Math.abs(totalMinutes) / 60);
  const minutes = Math.abs(totalMinutes) % 60;
  const sign = totalMinutes < 0 ? '-' : '';
  return `${sign}${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

// Preferred display for Dana: real time like "7:22" (not decimals like "7.37")
export function formatDecimalHoursAsTime(decimalHours) {
  if (decimalHours === null || decimalHours === undefined || decimalHours === '') return '';
  const totalMinutes = Number(decimalHours) * 60;
  return formatMinutesAsTime(totalMinutes);
}

export function hhmmToDecimalHours(hhmmString) {
  if (!hhmmString || hhmmString === '') return null;
  const [hours, minutes] = hhmmString.split(':').map(num => parseInt(num, 10));
  if (isNaN(hours) || isNaN(minutes)) return null;
  return hours + (minutes / 60);
}

export function validateHHMMFormat(timeString) {
  if (!timeString) return false;
  const timeRegex = /^([0-1][0-9]|2[0-3]):([0-5][0-9])$/;
  return timeRegex.test(timeString);
}

export function parseLocalDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day);
}
