import { applyColorMode, type ColorMode } from '../styles/color-mode.js';

// The legacy shared key cannot distinguish Web opt-in from a desktop preference.
const key = 'opencreator.web.colorMode';

export function readWebTheme(): ColorMode {
  try {
    return localStorage.getItem(key) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function initializeWebTheme() {
  applyColorMode(readWebTheme());
}

export function selectWebTheme(theme: ColorMode) {
  applyColorMode(theme);
  try {
    localStorage.setItem(key, theme);
  } catch { /* Keep the current tab usable when storage is blocked. */ }
}
