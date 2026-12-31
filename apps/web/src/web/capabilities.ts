import type { AppCapabilities } from '../app/app-capabilities.js';
import { requestPath } from './adapters/web-gateway-http.js';

export const webCapabilities: AppCapabilities = {
  showAgentPanel: false,
  gatewayOnly: true,
  videoPreviewUrl: id => `${requestPath(id)}/result`,
  showSettings: false,
  showDesktopSettings: false,
  showProjectTree: false,
  allowedLanguages: ['system', 'zh-CN', 'en-US'],
  allowedWorkspaces: ['video-translation', 'image-generation', 'video-generation'],
  defaultComposerWorkspace: 'video-translation',
  imageMaxUploadBytes: 10 * 1024 * 1024
};
