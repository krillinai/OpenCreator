import type { AppCapabilities } from '../app/app-capabilities.js';

export const webCapabilities: AppCapabilities = {
  showAgentPanel: false,
  showDesktopSettings: false,
  showProjectTree: false,
  allowedLanguages: ['system', 'zh-CN', 'en-US'],
  allowedWorkspaces: ['video-translation', 'image-generation', 'video-generation'],
  imageMaxUploadBytes: 10 * 1024 * 1024
};
