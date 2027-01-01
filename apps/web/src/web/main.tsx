document.documentElement.dataset.surface = 'web';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createWebAdapters, finishAuthPopup } from './adapters/web-adapters.js';
import { claimHandoffOnce } from './workspaces/web-handoff-consumer.js';
import { applyAccentColor, readAccentColorPreference, readCustomAccentColorPreference } from '../styles/accent-color.js';
import { applyColorMode, readColorModePreference } from '../styles/color-mode.js';
import { installAutoHidingScrollbars } from '../styles/scrollbar-visibility.js';
import { installWindowResizeStability } from '../styles/window-resize-stability.js';
import '../styles/app.css';
import './styles/font.css';
import './styles/web-fonts.css';
import './styles/web-studio-tokens.css';
import './styles/web-pages.css';

if (!finishAuthPopup()) {
  applyColorMode(readColorModePreference());
  applyAccentColor(readAccentColorPreference(), readCustomAccentColorPreference());
  installAutoHidingScrollbars();
  installWindowResizeStability();
  void Promise.all([import('./WebApp.js'), claimHandoffOnce()]).then(([{ WebApp }]) => {
    const adapters = createWebAdapters();
    adapters.telemetry.trackPageView();
    createRoot(document.getElementById('root')!).render(<StrictMode><WebApp adapters={adapters} /></StrictMode>);
    import.meta.hot?.dispose(() => adapters.dispose());
  });
}
