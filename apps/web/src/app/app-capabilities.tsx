import { createContext, useContext } from 'react';
import type { CreatorWorkspace } from '../features/dashboard/creator-workspace.js';
import type { AppLanguagePreference } from '../i18n/language.js';

export type AppCapabilities = {
  showAgentPanel: boolean;
  showSettings: boolean;
  showDesktopSettings: boolean;
  showProjectTree: boolean;
  allowedLanguages?: readonly AppLanguagePreference[];
  allowedWorkspaces?: readonly CreatorWorkspace[];
  defaultComposerWorkspace?: 'image-generation' | 'video-translation' | 'video-generation';
  imageMaxUploadBytes: number;
  gatewayOnly?: boolean;
  videoPreviewUrl?(requestId: string): string;
};

export const AppCapabilitiesContext = createContext<AppCapabilities>({
  showAgentPanel: true,
  showSettings: true,
  showDesktopSettings: true,
  showProjectTree: true,
  imageMaxUploadBytes: 20 * 1024 * 1024
});

export function useAppCapabilities() {
  return useContext(AppCapabilitiesContext);
}
