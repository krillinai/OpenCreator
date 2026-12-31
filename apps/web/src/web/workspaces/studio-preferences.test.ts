import { afterEach, expect, it, vi } from 'vitest';
import { classic } from '../engine/subtitle/subtitle-presets.js';
import { readSettings, readStyles, saveSettings, writeStyles } from './studio-preferences.js';

const key = 'opencreator.videoTranslation.savedSubtitleStyles';
const styles = Array.from({ length: 15 }, (_, i) => ({ id: String(i), name: `Preset ${i}`, style: classic }));

afterEach(() => {
  vi.restoreAllMocks();
  writeStyles([]);
  localStorage.clear();
});

it('filters corrupt and duplicate presets and limits both reads and writes to twelve', () => {
  localStorage.setItem(key, '{');
  expect(readStyles()).toEqual([]);
  localStorage.setItem(key, JSON.stringify([null, {}, styles[0], styles[0], ...styles]));
  expect(readStyles()).toEqual(styles.slice(0, 12));
  writeStyles(styles);
  expect(JSON.parse(localStorage.getItem(key)!)).toHaveLength(12);
});

it('falls back to the active session when storage is blocked', () => {
  const deny = () => { throw new DOMException('Private storage'); };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(deny);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(deny);
  expect(readSettings()).toEqual({ open: true, tab: 'style' });
  saveSettings(false, 'voice');
  writeStyles(styles);
  expect(readStyles()).toEqual(styles.slice(0, 12));
});
