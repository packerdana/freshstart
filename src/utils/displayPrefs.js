import { useCallback, useEffect, useState } from 'react';

// Device-only display preferences (Glove Mode, Sunlight Mode, and
// whether the carrier last left the End of Tour card folded).
// Follow the app's existing pattern for device settings: a plain
// localStorage key with try/catch (see the Waypoints intro flag and the
// weather service's on-device fallback). Nothing here is synced or sent
// anywhere; it only changes how this phone renders the app.
const STORAGE_KEYS = {
  gloveMode: 'rw-glove-mode',
  sunlightMode: 'rw-sunlight-mode',
  endOfTourCollapsed: 'rw-end-of-tour-collapsed',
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
