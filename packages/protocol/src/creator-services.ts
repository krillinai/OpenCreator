import { defaultVideoGenerationModels } from './media-generation.js';
import { publicErrorKindForCode, safePublicErrorMessage } from './errors.js';
import { normalizeCreatorLanguage } from './creator-languages.js';
import type { PublicErrorFacts } from './issues.js';
import type { GatewayVoiceProfile } from './gateway-account.js';
import type { CreatorArtifact, CreatorJson } from './creator.js';

export type OpenAiCompatibleConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
};

export const translationSetupSteps = ['entered', 'blocked', 'configured', 'submitted', 'cta_clicked'] as const;
export const translationSetupCardActions = [
  'signin_clicked',
  'custom_expanded',
  'local_asr_download_clicked',
  'settings_clicked'
] as const;
export type TranslationSetupCardAction = (typeof translationSetupCardActions)[number];
export const translationSetupBlockReasons = [
  'llm_missing',
  'asr_missing',
  'codex_unconfigured',
  'model_unselected',
  'official_unavailable',
  'config_error'
] as const;
export type TranslationSetupBlockReason = (typeof translationSetupBlockReasons)[number];
export type TranslationSetupEvent = {
  sessionId: string;
  step: typeof translationSetupSteps[number];
  jobId?: string;
  reason?: TranslationSetupBlockReason;
  action?: TranslationSetupCardAction;
};

export function translationModelIssues(config: Pick<OpenAiCompatibleConfig, 'baseUrl' | 'model'>, hasCredential: boolean) {
  const issues: (keyof OpenAiCompatibleConfig)[] = [];
  try {
    const url = new URL(config.baseUrl.trim());
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) issues.push('baseUrl');
  } catch { issues.push('baseUrl'); }
  if (!config.model.trim()) issues.push('model');
  if (!hasCredential) issues.push('apiKey');
  return issues;
}

export function isSameLanguageTranslation(state: Record<string, CreatorJson>): boolean {
  const source = typeof state.sourceLanguage === 'string' ? state.sourceLanguage.trim() : '';
  const target = typeof state.targetLanguage === 'string' ? state.targetLanguage.trim() : '';
  if (!source || !target) return false;
  const normalizedSource = normalizeCreatorLanguage(source);
  if (normalizedSource === 'auto') return false;
  return normalizedSource === normalizeCreatorLanguage(target);
}

export function needsTranslationModel(state: Record<string, CreatorJson>, artifacts: readonly CreatorArtifact[]): boolean {
  if (isSameLanguageTranslation(state)) return false;
  return state.sourceType === 'subtitle' || !artifacts.some(artifact =>
    artifact.id === state.importedTargetSubtitleId && artifact.kind === 'target_subtitle' && artifact.status === 'completed');
}

export const creatorTtsProviders = ['openai', 'aliyun', 'edge-tts', 'minimax', 'volcengine'] as const;
export type CreatorTtsProvider = (typeof creatorTtsProviders)[number];

export function isCreatorTtsProvider(value: unknown): value is CreatorTtsProvider {
  return creatorTtsProviders.some(provider => provider === value);
}

export type CreatorTtsProviderConfig = OpenAiCompatibleConfig & {
  defaultVoiceId: string;
};

/**
 * Doubao Voice / OpenSpeech console credentials.
 * ASR, TTS V1, and TTS V3 share this Access Token; only the wire names differ:
 * ASR and TTS V3 send `X-Api-Access-Key`, while TTS V1 sends
 * `Authorization: Bearer;<token>` and JSON `app.token`.
 */
export type VolcengineSpeechCredentials = {
  appId: string;
  accessToken: string;
};

export type VolcengineTtsConfig = VolcengineSpeechCredentials & {
  baseUrl: string;
  model: string;
  defaultVoiceId: string;
};

export type VolcengineAsrConfig = VolcengineSpeechCredentials & {
  resourceId: string;
  baseUrl: string;
};

export type CreatorTtsVoice = Omit<GatewayVoiceProfile, 'gender'> & {
  id: string;
  name: string;
  provider: CreatorTtsProvider;
  language?: string;
  previewLanguages?: string[];
  gender?: string;
  scenario?: string;
  kind?: 'builtin' | 'custom' | 'designed';
  supportedModels?: string[];
  recommended?: boolean;
};

export type CreatorTtsVoicesResponse = {
  provider: CreatorTtsProvider;
  model: string;
  voices: CreatorTtsVoice[];
  previewCatalogStatus?: 'ready' | 'empty' | 'error';
};

export type CreatorTtsPreviewRequest = {
  provider: CreatorTtsProvider;
  model?: string;
  voiceId: string;
  text?: string;
  language?: string;
};

export type KlingAiConfig = {
  baseUrl: string;
  accessKey: string;
  secretKey: string;
  model: string;
};

/** Upload-Post (https://upload-post.com): one API key, accounts connected per profile. */
export type UploadPostConfig = {
  apiKey: string;
  /** Upload-Post profile whose connected social accounts are posted from. */
  profile: string;
};

export type AliyunOssConfig = {
  accessKeyId: string;
  accessKeySecret: string;
  bucket: string;
  region: string;
  endpoint: string;
};

export type AliyunSpeechConfig = {
  accessKeyId: string;
  accessKeySecret: string;
  appKey: string;
};

export const creatorTranscriptionProviders = [
  'openai',
  'faster-whisper',
  'whisperkit',
  'whisper.cpp',
  'aliyun',
  'volcengine',
  'funasr'
] as const;
export type CreatorTranscriptionProvider = (typeof creatorTranscriptionProviders)[number];

export function isCreatorTranscriptionProvider(
  value: unknown
): value is CreatorTranscriptionProvider {
  return creatorTranscriptionProviders.some(provider => provider === value);
}

export type CreatorServicesConfig = {
  proxy: string;
  llm: OpenAiCompatibleConfig & {
    jsonMode: boolean;
    source: 'codex' | 'custom';
  };
  transcription: {
    provider: CreatorTranscriptionProvider;
    enableGpuAcceleration: boolean;
    openai: OpenAiCompatibleConfig;
    fasterWhisper: { model: 'tiny' | 'medium' | 'large-v2' };
    whisperKit: { model: 'large-v2' };
    whisperCpp: { model: 'tiny' | 'medium' | 'large-v2' | 'large-v3-turbo' };
    aliyun: {
      oss: AliyunOssConfig;
      speech: AliyunSpeechConfig;
    };
    volcengine: VolcengineAsrConfig;
    funasr: OpenAiCompatibleConfig & { timeoutMs: number };
  };
  tts: {
    provider: CreatorTtsProvider;
    openai: CreatorTtsProviderConfig;
    minimax: CreatorTtsProviderConfig;
    aliyun: CreatorTtsProviderConfig;
    volcengine: VolcengineTtsConfig;
  };
  image: {
    provider: 'openai' | 'jimeng' | 'kling' | 'gemini' | 'codex-native';
    openai: OpenAiCompatibleConfig;
    jimeng: OpenAiCompatibleConfig;
    kling: KlingAiConfig;
    gemini: OpenAiCompatibleConfig;
    codexNative: Record<never, never>;
  };
  video: {
    provider: 'seedance' | 'kling' | 'veo';
    seedance: OpenAiCompatibleConfig;
    kling: KlingAiConfig;
    veo: OpenAiCompatibleConfig;
  };
  publishing: {
    provider: 'upload-post';
    uploadPost: UploadPostConfig;
  };
};

export type CreatorServicesConfigResponse = {
  config: CreatorServicesConfig;
  configuredCredentials: CreatorServicesCredentialField[];
};

export type CreatorServicesConfigUpdate = {
  config: CreatorServicesConfig;
  clearCredentials?: CreatorServicesCredentialField[];
};

export type CreatorTranscriptionProviderCapability = {
  provider: CreatorTranscriptionProvider;
  kind: 'cloud' | 'local';
  available: boolean;
  models: string[];
  modelDetails?: Record<string, { diskBytes: number }>;
  languageCapabilities?: Record<string, import('./creator-languages.js').TranscriptionLanguageCapability>;
  gpuAcceleration: boolean;
  unavailableReason?: 'unsupported_platform' | 'installer_unavailable';
};

export type CreatorServicesCapabilitiesResponse = {
  platform: string;
  arch: string;
  transcription: {
    providers: CreatorTranscriptionProviderCapability[];
  };
};

export type CodexImageStatus = {
  authentication: 'api_key' | 'chatgpt' | 'none';
  ready: boolean;
  executionMode: 'api' | 'native' | null;
  message: string;
  model?: string;
  version?: string;
};

export type CreatorPreflightExecutionMode = 'local' | 'remote' | 'mixed';

export type CreatorPreflightRepair = {
  label: string;
  deepLink?: string;
  capability?: string;
};

export type CreatorPreflightCheck = {
  id: string;
  title: string;
  message: string;
  executionMode: CreatorPreflightExecutionMode;
  repair?: CreatorPreflightRepair;
};

export type CreatorPreflightResponse = {
  templateId: string;
  templateVersion: number;
  stageId: string;
  executionMode: CreatorPreflightExecutionMode;
  canStart: boolean;
  ready: CreatorPreflightCheck[];
  warning: CreatorPreflightCheck[];
  blocked: Array<CreatorPreflightCheck & { repair: CreatorPreflightRepair }>;
  checkedAt: string;
};

/** Keep client-side and daemon-side preflight failures identical. */
export function creatorPreflightFailure(result: CreatorPreflightResponse): {
  code: string; message: string; publicFacts: PublicErrorFacts;
} {
  const codes: Record<string, string> = {
    'reference-image-required': 'creator_stage_input_missing',
    llm: 'creator_llm_config_missing',
    tts: 'creator_tts_config_missing',
    'image-provider': 'creator_image_config_missing',
    'video-provider': 'VIDEO_GENERATION_CONFIG_REQUIRED',
    'reference-image-capability': 'unsupported_capability',
    'transcription-config': 'creator_transcription_config_missing',
    'transcription-language': 'creator_transcription_language_unsupported',
    'transcription-timestamps': 'creator_transcription_timestamps_unavailable',
    'input-file': 'creator_stage_input_missing',
    'managed-directory': 'creator_storage_failed'
  };
  const id = Object.keys(codes).find(id => result.blocked.some(item => item.id === id));
  const code = id === undefined ? 'creator_preflight_blocked' : codes[id]!;
  const message = safePublicErrorMessage(result.blocked.map(item => item.message).join('; '))
    ?? 'Preflight checks failed. Review the task configuration.';
  return { code, message, publicFacts: {
    kind: publicErrorKindForCode(code) ?? 'validation', upstreamMessage: message,
    ...(id === 'reference-image-required' ? { upstreamCode: 'IMAGE_REFERENCE_MISSING' } : {})
  } };
}

export type CreatorServicesCredentialField =
  | 'llm.apiKey'
  | 'transcription.openai.apiKey'
  | 'transcription.aliyun.oss.accessKeyId'
  | 'transcription.aliyun.oss.accessKeySecret'
  | 'transcription.aliyun.speech.accessKeyId'
  | 'transcription.aliyun.speech.accessKeySecret'
  | 'transcription.aliyun.speech.appKey'
  | 'transcription.volcengine.appId'
  | 'transcription.volcengine.accessToken'
  | 'transcription.funasr.apiKey'
  | 'tts.openai.apiKey'
  | 'tts.minimax.apiKey'
  | 'tts.aliyun.apiKey'
  | 'tts.volcengine.appId'
  | 'tts.volcengine.accessToken'
  | 'image.openai.apiKey'
  | 'image.jimeng.apiKey'
  | 'image.kling.accessKey'
  | 'image.kling.secretKey'
  | 'image.gemini.apiKey'
  | 'video.seedance.apiKey'
  | 'video.kling.accessKey'
  | 'video.kling.secretKey'
  | 'video.veo.apiKey'
  | 'publishing.uploadPost.apiKey';

export const defaultVolcengineSpeechBaseUrl = 'https://openspeech.bytedance.com';
export const defaultVolcengineAsrResourceId = 'volc.seedasr.auc';
export const defaultVolcengineTtsCluster = 'seed-tts-2.0';
export const defaultVolcengineTtsVoiceId = 'zh_female_cancan_uranus_bigtts';

export function volcengineTtsUsesApiKey(model: string): boolean {
  return model.trim().toLowerCase().startsWith('seed-');
}

/**
 * Newer Doubao Voice consoles issue a single API Key for file ASR; older ones
 * issue an App ID plus Access Token pair. Both live in `accessToken`, so a
 * non-empty token means ready: the App ID alone decides which wire form the
 * client sends.
 */
export function volcengineAsrCredentialsReady(config: VolcengineAsrConfig): boolean {
  return config.accessToken.trim().length > 0;
}

export function createDefaultCreatorServicesConfig(): CreatorServicesConfig {
  return {
    proxy: '',
    llm: {
      baseUrl: '',
      apiKey: '',
      model: 'gpt-4o-mini',
      jsonMode: false,
      source: 'codex'
    },
    transcription: {
      provider: 'openai',
      enableGpuAcceleration: false,
      openai: {
        baseUrl: '',
        apiKey: '',
        model: 'whisper-1'
      },
      fasterWhisper: { model: 'medium' },
      whisperKit: { model: 'large-v2' },
      whisperCpp: { model: 'tiny' },
      aliyun: {
        oss: { accessKeyId: '', accessKeySecret: '', bucket: '', region: 'cn-shanghai', endpoint: '' },
        speech: { accessKeyId: '', accessKeySecret: '', appKey: '' }
      },
      funasr: { baseUrl: 'http://127.0.0.1:8000/v1', apiKey: '', model: 'sensevoice', timeoutMs: 120000 },
      volcengine: {
        appId: '',
        accessToken: '',
        resourceId: defaultVolcengineAsrResourceId,
        baseUrl: defaultVolcengineSpeechBaseUrl
      }
    },
    tts: {
      provider: 'openai',
      openai: {
        baseUrl: '',
        apiKey: '',
        model: 'gpt-4o-mini-tts',
        defaultVoiceId: 'marin'
      },
      minimax: {
        baseUrl: 'https://api.minimax.io',
        apiKey: '',
        model: 'speech-2.8-hd',
        defaultVoiceId: 'English_Graceful_Lady'
      },
      aliyun: {
        baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
        apiKey: '',
        model: 'qwen3-tts-flash',
        defaultVoiceId: 'Cherry'
      },
      volcengine: {
        baseUrl: defaultVolcengineSpeechBaseUrl,
        accessToken: '',
        model: defaultVolcengineTtsCluster,
        defaultVoiceId: defaultVolcengineTtsVoiceId,
        appId: ''
      }
    },
    image: {
      provider: 'codex-native',
      openai: {
        baseUrl: '',
        apiKey: '',
        model: 'gpt-image-2'
      },
      jimeng: {
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        apiKey: '',
        model: 'doubao-seedream-4-0-250828'
      },
      kling: {
        baseUrl: 'https://api-beijing.klingai.com',
        accessKey: '',
        secretKey: '',
        model: 'kling-v2-1'
      },
      gemini: {
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: '',
        model: 'gemini-2.5-flash-image'
      },
      codexNative: {}
    },
    video: {
      provider: 'seedance',
      seedance: {
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        apiKey: '',
        model: defaultVideoGenerationModels.seedance
      },
      kling: {
        baseUrl: 'https://api-beijing.klingai.com',
        accessKey: '',
        secretKey: '',
        model: defaultVideoGenerationModels.kling
      },
      veo: {
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: '',
        model: defaultVideoGenerationModels.veo
      }
    },
    publishing: {
      provider: 'upload-post',
      uploadPost: {
        apiKey: '',
        profile: ''
      }
    }
  };
}
