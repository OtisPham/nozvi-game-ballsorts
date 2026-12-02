// Debug mode detection for web (/debug, ?debug=1, #debug) and mobile secret gesture.

const SESSION_KEY = 'nozvi_debug_mode';
const MASCOT_KEY = 'nozvi_mascot_override';

export type MascotOverrideMode = 'auto' | 'core' | 'event';

export function getMascotOverride(): MascotOverrideMode {
  if (typeof sessionStorage !== 'undefined') {
    try {
      const val = sessionStorage.getItem(MASCOT_KEY);
      if (val === 'core' || val === 'event') return val;
    } catch {
      // Ignore storage errors
    }
  }
  return 'auto';
}

export function setMascotOverride(mode: MascotOverrideMode): void {
  if (typeof sessionStorage !== 'undefined') {
    try {
      if (mode === 'auto') {
        sessionStorage.removeItem(MASCOT_KEY);
      } else {
        sessionStorage.setItem(MASCOT_KEY, mode);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export function isDebugUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const path = window.location.pathname.replace(/\/+$/, '');
    if (path === '/debug') return true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('debug') === '1' || params.get('debug') === 'true') return true;
    if (window.location.hash === '#debug') return true;
  } catch {
    // Ignore URL parsing errors in restricted environments
  }
  return false;
}

export function isDebugEnabled(): boolean {
  if (isDebugUrl()) return true;
  if (typeof sessionStorage !== 'undefined') {
    try {
      return sessionStorage.getItem(SESSION_KEY) === '1';
    } catch {
      return false;
    }
  }
  return false;
}

export function setDebugEnabled(enabled: boolean): void {
  if (typeof sessionStorage !== 'undefined') {
    try {
      if (enabled) {
        sessionStorage.setItem(SESSION_KEY, '1');
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
}
