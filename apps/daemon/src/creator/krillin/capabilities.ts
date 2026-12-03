import type {
  CreatorServicesCapabilitiesResponse,
  CreatorTranscriptionProviderCapability
} from '@opencreator/protocol';
import { fonadaKaptureV3LanguageCapability, localWhisperLanguageCapability, unknownTranscriptionCapability } from '@opencreator/protocol';
import type { TranscriptionLanguageCapability } from '@opencreator/protocol';

export function createKrillinCreatorServicesCapabilities(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): CreatorServicesCapabilitiesResponse {
  const whisperKitAvailable = platform === 'darwin' && arch === 'arm64';
  const whisperCppAvailable = platform === 'win32' && arch === 'x64';
  return {
    platform,
    arch,
    transcription: {
      providers: [
        cloudProvider('openai', ['whisper-1']),
        localProvider(
          'faster-whisper',
          ['tiny', 'medium', 'large-v2'],
          false,
          true,
          platform === 'win32' || platform === 'linux'
            ? 'installer_unavailable'
            : 'unsupported_platform'
        ),
        localProvider(
          'whisperkit',
          ['large-v2'],
          whisperKitAvailable,
          false,
          whisperKitAvailable ? undefined : 'unsupported_platform'
        ),
        localProvider(
          'whisper.cpp',
          ['tiny', 'medium', 'large-v2', 'large-v3-turbo'],
          whisperCppAvailable,
          false,
          whisperCppAvailable ? undefined : 'unsupported_platform',
          {
            tiny: { diskBytes: 77691713 },
            medium: { diskBytes: 1533763059 },
            'large-v2': { diskBytes: 3094623691 },
            'large-v3-turbo': { diskBytes: 1624555275 }
          }
        ),
        cloudProvider('aliyun', []),
        cloudProvider('volcengine', []),
        cloudProvider('funasr', ['sensevoice', 'paraformer', 'fun-asr-nano']),
        cloudProvider('fonadalabs', ['Kapture V3'], fonadaKaptureV3LanguageCapability())
      ]
    }
  };
}

function cloudProvider(
  provider: 'openai' | 'aliyun' | 'volcengine' | 'funasr' | 'fonadalabs',
  models: string[],
  languageCapability?: TranscriptionLanguageCapability
): CreatorTranscriptionProviderCapability {
  return {
    provider,
    kind: 'cloud',
    available: true,
    models,
    languageCapabilities: Object.fromEntries(models.map(model => [model, languageCapability ?? unknownTranscriptionCapability()])),
    gpuAcceleration: false
  };
}

function localProvider(
  provider: 'faster-whisper' | 'whisperkit' | 'whisper.cpp',
  models: string[],
  available: boolean,
  gpuAcceleration: boolean,
  unavailableReason: CreatorTranscriptionProviderCapability['unavailableReason'],
  modelDetails?: CreatorTranscriptionProviderCapability['modelDetails']
): CreatorTranscriptionProviderCapability {
  return {
    provider,
    kind: 'local',
    available,
    models,
    languageCapabilities: Object.fromEntries(models.map(model => [model, localWhisperLanguageCapability(model)])),
    gpuAcceleration,
    ...(modelDetails === undefined ? {} : { modelDetails }),
    ...(unavailableReason === undefined ? {} : { unavailableReason })
  };
}
