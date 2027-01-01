import { colorModeStorageKey, readColorModePreference, type ColorMode } from '../styles/color-mode.js';

export function initialWebTheme(): ColorMode {
  if (document.documentElement.dataset.surface !== 'web') return readColorModePreference();
  try {
    return localStorage.getItem(colorModeStorageKey) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}
