// The Texts new-message alert switch (Settings > Notifications,
// checklist item 18, Dec 27, 2026). Device-only, like the display
// prefs: a plain localStorage key with try/catch, nothing synced.
// Default ON: the banner and badge shipped Dec 23, 2026 always-on,
// and this switch only ever turns an existing behavior off. The
// watcher (hooks/useMessageAlerts.js) reads the pref on every
// refresh and listens for the change event, so flipping the switch
// takes effect immediately, with no reload.

const STORAGE_KEY = 'rw-message-alerts-enabled';
export const MESSAGE_ALERT_PREF_EVENT = 'rw-message-alert-pref-changed';

/** True unless the carrier turned the alert off on this device. */
export function messageAlertsEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setMessageAlertsEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(MESSAGE_ALERT_PREF_EVENT, { detail: { enabled: !!enabled } }));
  } catch {}
}
