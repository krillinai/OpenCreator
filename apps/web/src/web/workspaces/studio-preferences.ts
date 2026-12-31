import { readJsonFromStorage, writeJsonToStorage } from '../../storage/browser-storage.js';
import { normalizeSubtitleStyle, type NormalizedStyle } from '../engine/subtitle/subtitle-presets.js';

const openKey = 'opencreator.web.studio.settingsOpen';
const tabKey = 'opencreator.web.studio.settingsTab';
const stylesKey = 'opencreator.videoTranslation.savedSubtitleStyles';
const collapsedKey = 'opencreator.web.studio.timelineCollapsed';
const heightKey = 'opencreator.web.studio.timelineHeight';

export function readTimelineLayout() {
  const vh = window.innerHeight;
  let collapsed = vh < 860;
  let height = vh >= 1200 ? 208 : vh >= 1000 ? 188 : 168;
  try {
    const saved = localStorage.getItem(collapsedKey);
    if (saved === '0' || saved === '1') collapsed = saved === '1';
    const px = Number(localStorage.getItem(heightKey));
    if (px >= 152 && px <= 360) height = px;
  } catch { /* Use viewport defaults. */ }
  return { collapsed, height };
}

export function saveTimelineLayout(layout: { collapsed: boolean; height: number }) {
  try {
    localStorage.setItem(collapsedKey, layout.collapsed ? '1' : '0');
    localStorage.setItem(heightKey, String(layout.height));
  } catch { /* Keep the current session usable without storage. */ }
}
export type SettingsTab = 'style' | 'voice';
export type SavedStyle = { id: string; name: string; style: NormalizedStyle };
export const maxSavedStyles = 12;
let unsavedStyles: SavedStyle[] | undefined;

export function readSettings() {
  let open = true, tab: SettingsTab = 'style';
  try {
    open = localStorage.getItem(openKey) !== '0';
    if (localStorage.getItem(tabKey) === 'voice') tab = 'voice';
  } catch { /* Storage may be disabled. */ }
  return { open, tab };
}

export function saveSettings(open: boolean, tab: SettingsTab) {
  try {
    localStorage.setItem(openKey, open ? '1' : '0');
    localStorage.setItem(tabKey, tab);
  } catch { /* The active workspace retains the preference. */ }
}

export function readStyles(): SavedStyle[] {
  if (unsavedStyles) return unsavedStyles;
  const raw = readJsonFromStorage<unknown>(stylesKey);
  if (!Array.isArray(raw)) return [];
  const styles: SavedStyle[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry.id !== 'string' || !entry.id || typeof entry.name !== 'string' ||
        !entry.name.trim() || !entry.style || typeof entry.style !== 'object' || Array.isArray(entry.style) ||
        styles.some(item => item.id === entry.id)) continue;
    styles.push({ id: entry.id, name: entry.name.trim().slice(0, 24), style: normalizeSubtitleStyle(entry.style) });
    if (styles.length === maxSavedStyles) break;
  }
  return styles;
}

export function writeStyles(styles: SavedStyle[]) {
  const items = styles.slice(0, maxSavedStyles);
  try {
    writeJsonToStorage(stylesKey, items);
    unsavedStyles = undefined;
  } catch { unsavedStyles = items; }
}
