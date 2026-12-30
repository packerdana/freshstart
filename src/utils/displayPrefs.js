import { useCallback, useEffect, useState } from 'react';

// Device-only display preferences (Glove Mode, Sunlight Mode,
// whether the carrier last left the End of Tour card folded, and
// the day the last-stop finish card last had its one showing).
// Follow the app's existing pattern for device settings: a plain
// localStorage key with try/catch (see the Waypoints intro flag and the
// weather service's on-device fallback). Nothing here is synced or sent
// anywhere; it only changes how this phone renders the app.
const STORAGE_KEYS = {
  gloveMode: 'rw-glove-mode',
  sunlightMode: 'rw-sunlight-mode',
  endOfTourCollapsed: 'rw-end-of-tour-collapsed',
  finishCardDay: 'rw-finish-card-day',
};

const CHANGE_EVENT = 'rw-display-pref-changed';

export function readDisplayPref(name) {
  try {
    return localStorage.getItem(STORAGE_KEYS[name]) === '1';
  } catch {
    return false;
  }
}

export function writeDisplayPref(name, value) {
  try {
    localStorage.setItem(STORAGE_KEYS[name], value ? '1' : '0');
  } catch {}
  // Notify other components on this page (the Settings toggle and the
  // App root that applies the CSS class) so the change takes effect
  // immediately, with no reload.
  try {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { name, value: !!value } }));
  } catch {}
}

// The finish card's shown day is a date string, not a boolean, so
// it gets its own read/write pair on the same key family. The card
// is due on any day whose string differs from the stored one
// (utils/finishCard holds that decision); storing today's string
// is the whole of the memory. Device-only, like every key here.
export function readFinishCardDay() {
  try {
    return localStorage.getItem(STORAGE_KEYS.finishCardDay) || null;
  } catch {
    return null;
  }
}

export function writeFinishCardDay(dateStr) {
  try {
    localStorage.setItem(STORAGE_KEYS.finishCardDay, String(dateStr || ''));
  } catch {}
}

export function useDisplayPref(name) {
  const [value, setValue] = useState(() => readDisplayPref(name));

  useEffect(() => {
    const sync = () => setValue(readDisplayPref(name));
    const onChange = (e) => {
      if (!e?.detail || e.detail.name === name) sync();
    };
    const onStorage = (e) => {
      if (e.key === STORAGE_KEYS[name]) sync();
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [name]);

  const setPref = useCallback((next) => writeDisplayPref(name, next), [name]);
  return [value, setPref];
}
