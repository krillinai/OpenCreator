import { copyFile, link, lstat, mkdir, realpath, rename, writeFile } from 'node:fs/promises';
import {
  isSameLanguageTranslation,
  normalizeCreatorLanguage,
  normalizeVideoSourceUrl,
  publicErrorCodeFromFailure,
  videoSourceIdentity
} from '@opencreator/protocol';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type {
  CreatorArtifact,
  CreatorDubbingSegment,
  CreatorJson,
  CreatorServicesConfig,
  PublicErrorFacts
} from '@opencreator/protocol';
import type { CreatorServicesConfigStore } from '../../creator-services/config-store.js';
import type {
  CreatorExecutor,
  CreatorExecutorInput,
  CreatorExecutorOutput,
  CreatorExecutorResult
} from '../executor.js';
import { CreatorExecutorError } from '../executor.js';
import { attachFailureDiagnostic, failureDiagnosticFromError } from '../../telemetry/diagnostic.js';
import { publicFactsFromFailure } from '../public-error-facts.js';
import { creatorSubtitleStyleSchema } from '../presets/module-schemas.js';
import { validateMediaFile } from '../validators/media.js';
import { formatSrtTimestamp, validateSrtFile } from '../validators/srt.js';
import {
  KrillinCliError,
  resolveKrillinCliSource,
  runKrillinCli,
  type KrillinResultArtifact
} from './cli-runner.js';
import type { KrillinDependencyLoader } from './dependency-loader.js';
import { preflightKrillinDependencies } from './dependency-preflight.js';
import { createKrillinCliExecutionPlan, isYouTubeSource } from './execution-plan.js';
import { readKrillinRuntimeManifest, resolveInside } from './manifest.js';
import type { YtDlpRuntime } from '../yt-dlp/runtime.js';
import { embeddedYtDlpFailure } from '../yt-dlp/failure.js';
import { assessKrillinTranscription } from './transcription-language.js';
import { translationResumeStage } from './translation-resume.js';
import { dubbingSubtitle, type DubbingSegments } from './dubbing-segments.js';

export function createKrillinExecutor(input: {
  resourceRoot: string;
  jobsRoot: string;
  dependencyLoader: KrillinDependencyLoader;
  configStore: Pick<CreatorServicesConfigStore, 'read'>;
  dubbingSegments?: DubbingSegments;
  getYtDlpRuntime?(sourceUrl?: string): YtDlpRuntime | undefined;
  verificationCachePath?: string;
  ensureRuntimeReady?(): Promise<void>;
  getCodexLlmConfig?(): { baseUrl: string; apiKey: string; model: string } | undefined;
}): CreatorExecutor {
  return {
    id: 'krillinai',
    async run(stageInput): Promise<CreatorExecutorResult> {
      let stage = filterStaleDubbedMedia(filterObsoleteSourceVideo(stageInput));
      await input.ensureRuntimeReady?.();
      const configured = await input.configStore.read();
      const preflight = preflightKrillinDependencies(input.resourceRoot, configured, {
        cachePath: input.verificationCachePath
      });
      const ffprobe = executablePath(input.resourceRoot, /(?:^|\/)ffprobe(?:\.exe)?$/i);
      const options = buildKrillinStageOptions(stage);
      const llmOverride = preflight.config.llm.source === 'codex' ? input.getCodexLlmConfig?.() : undefined;
      stage = translationResumeStage(stage, options, preflight.config, llmOverride);
      await mkdir(stage.workdir, { recursive: true });
      if (stage.stageRun.progress?.segmentedDubbing === true) {
        const version = stage.stageRun.progress.inputResultVersion;
        if (!input.dubbingSegments || typeof version !== 'number') {
          throw new CreatorExecutorError('unsupported_capability', 'Segmented dubbing is unavailable');
        }
        const { artifact, path, scope, initial } = dubbingSubtitle(stage.job, version);
        const segments = await input.dubbingSegments.list(stage.job.id, path, scope, initial);
        const confirmed = stage.stageRun.progress.dubbingTakeIds;
        if (stage.job.state.compositionReview === true && (!Array.isArray(confirmed)
          || confirmed.length !== segments.length || segments.some((segment, index) => segment.adopted?.id !== confirmed[index]))) {
          throw new CreatorExecutorError('dubbing_take_changed', 'The dubbed audio changed after composition was confirmed');
        }
        const audio = join(stage.workdir, 'timeline-dubbing.wav');
        await input.dubbingSegments.assemble(stage.job.id, segments, audio, stage.signal);
        const dubbedSubtitle = await materializeDubbedSubtitleInput(
          stage.inputArtifacts,
          artifact,
          path,
          segments,
          join(stage.workdir, 'timeline-dubbing.srt')
        );
        stage = {
          ...stage,
          inputArtifacts: [
            ...stage.inputArtifacts.filter(item => item.kind !== 'dubbed_audio' && item.kind !== 'dubbed_video' && item.kind !== 'target_subtitle'),
            dubbedSubtitle,
            { ...artifact, id: stage.stageRun.id, kind: 'dubbed_audio', path: audio }
          ]
        };
      }
      const jobsRoot = await realpath(input.jobsRoot);
      const materializedArtifacts = await writeArtifactIndex(jobsRoot, stage);
      let artifacts: KrillinResultArtifact[];
      let captionFallbackProgress: Record<string, CreatorJson> = {};
      let transcriptionMetadata: Record<string, CreatorJson> | undefined;
      try {
        const attempts = createKrillinCliExecutionPlan(
          resolveKrillinStageContract(stage).stageType,
          {
            sourceUrl: stringValue(options.sourceUrl),
            mediaSource: resolveKrillinCliSource(materializedArtifacts, { ...options, captionSource: 'whisper' })
          },
          options
        );
        if (stage.stageRun.stageId === 'clip' && options.captionSource === 'any'
          && isYouTubeSource(stringValue(options.sourceUrl))) {
          attempts[0]!.options = { ...attempts[0]!.options, deferTranscription: true };
          attempts[0]!.continueOnErrorCodes = ['clip_transcription_required'];
          attempts.push({ options: { ...options, deferTranscription: false, captionSource: 'whisper' } });
        }
        let completed: KrillinResultArtifact[] | undefined;
        let deferredFailure: KrillinCliError | undefined;
        for (const attempt of attempts) {
          const attemptStage: CreatorExecutorInput = {
            ...stage,
            reportProgress(progress) {
              if (progress.providerStatus === 'failed' && attempt.continueOnErrorCodes !== undefined) return;
              stage.reportProgress({ ...progress, ...captionFallbackProgress });
            }
          };
          try {
            if (requiresTranscriptionDependency(stage.stageRun.stageId, attempt.options)) {
              if (!stage.inputArtifacts.some(artifact => artifact.kind === 'source_subtitle' || artifact.kind === 'target_subtitle')) {
                const assessment = assessKrillinTranscription(preflight.config, stringValue(attempt.options.originLanguage) ?? 'en');
                if (assessment.support === 'unsupported') throw new CreatorExecutorError('creator_transcription_language_unsupported',
                  `${assessment.provider} / ${assessment.model} does not support ${assessment.productLanguage}. Change the speech recognition service or import source subtitles.`);
                if (assessment.capability.timestamps === 'none') throw new CreatorExecutorError('creator_transcription_timestamps_unavailable',
                  'Select a speech recognition service that returns subtitle timestamps.');
                transcriptionMetadata = { provider: assessment.provider, model: assessment.model, executionModel: assessment.executionModel,
                  productLanguage: assessment.productLanguage, backendLanguage: assessment.backendLanguage,
                  profileVersion: assessment.capability.profileVersion, languageSupport: assessment.support };
              }
              await ensureKrillinTranscriptionDependency(
                input.dependencyLoader,
                preflight.config,
                attemptStage,
                typeof captionFallbackProgress.captionFallbackMessage === 'string'
                  ? captionFallbackProgress.captionFallbackMessage
                  : undefined
              );
            }
            completed = await runKrillinCli({
              resourceRoot: input.resourceRoot,
              jobsRoot,
              dependencyRoot: input.dependencyLoader.root,
              manifest: preflight.manifest,
              stage: attemptStage,
              config: preflight.config,
              artifacts: materializedArtifacts,
              source: attempt.source,
              options: attempt.options,
              ytDlpRuntime: input.getYtDlpRuntime?.(stringValue(attempt.options.sourceUrl)),
              llmOverride
            });
            break;
          } catch (error) {
            if (
              error instanceof KrillinCliError
              && attempt.continueOnErrorCodes?.includes(error.code)
              && !stage.signal.aborted
            ) {
              deferredFailure = error;
              const message = error.code === 'clip_transcription_required'
                ? 'No usable platform subtitles were found. Switched to speech transcription.'
                : error.code === 'platform_caption_invalid'
                ? 'Platform subtitle parsing failed. Switched to speech transcription.'
                : 'No usable platform subtitles were found. Switched to speech transcription.';
              captionFallbackProgress = {
                captionSource: 'whisper',
                captionFallbackCode: error.code,
                captionFallbackMessage: message
              };
              stage.reportProgress({
                ...captionFallbackProgress,
                phase: 'fallback_to_transcription',
                providerStatus: 'running',
                percent: 25,
                message
              });
              continue;
            }
            if (deferredFailure !== undefined) {
              throw combineKrillinFallbackFailures(deferredFailure, error);
            }
            throw error;
          }
        }
        if (completed === undefined) {
          throw new CreatorExecutorError(
            'krillin_stage_failed',
            'KrillinAI exhausted the subtitle execution plan'
          );
        }
        artifacts = completed;
      } catch (error) {
        if (!(error instanceof KrillinCliError)) throw error;
        const normalized = normalizeKrillinFailure({
          code: error.code,
          kind: error.kind,
          message: error.message,
          proxyUsed: error.proxyUsed,
          stageType: resolveKrillinStageContract(stage).stageType
        });
        throw CreatorExecutorError.from(normalized.code, error, normalized.message);
      }
      const relevantArtifacts = stage.job.templateId === 'auto-clip'
        && stage.stageRun.stageId === 'subtitle'
        ? artifacts.filter(artifact => artifact.kind === 'target_subtitle')
        : artifacts;
      const reviewedTts = options.reviewedDubbing === true;
      const outputs = await validateResultArtifacts({
        stage,
        jobsRoot,
        artifacts: reviewedTts ? relevantArtifacts.filter(artifact => artifact.kind === 'dubbed_audio') : relevantArtifacts,
        ffprobe
      });
      if (reviewedTts) {
        const subtitle = stage.inputArtifacts.find(artifact => artifact.kind === 'target_subtitle');
        const audio = outputs.find(output => output.kind === 'dubbed_audio');
        if (!input.dubbingSegments || !subtitle?.path || !audio) {
          throw new CreatorExecutorError('dubbing_segments_incomplete', 'Could not prepare the editable dubbing track');
        }
        const targetLanguage = stringValue(stage.job.state.targetLanguage);
        const segments = await input.dubbingSegments.seed(stage.job.id, stage.stageRun.id, subtitle.path, stage.workdir, stage.signal, { targetLanguage });
        audio.metadata = { ...audio.metadata, dubbingSubtitleId: subtitle.id, dubbingSegments: segments };
      }
      if (transcriptionMetadata) for (const output of outputs) output.metadata = { ...output.metadata, transcription: transcriptionMetadata };
      return {
        outputs: stage === stageInput ? outputs : outputs.map(output => ({
          ...output,
          sourceArtifactIds: output.sourceArtifactIds ?? stage.inputArtifacts.map(artifact => artifact.id)
        })),
        progress: {
          ...stage.stageRun.progress,
          ...captionFallbackProgress,
          krillinMode: 'cli',
          providerStatus: 'succeeded',
          percent: 100,
          completedOutputKinds: outputs.map(output => output.kind)
        }
      };
    }
  };
}

function filterObsoleteSourceVideo(input: CreatorExecutorInput): CreatorExecutorInput {
  const sourceUrl = stringValue(input.job.state.sourceUrl);
  if (input.job.templateId !== 'video-translation' || input.job.state.sourceType === 'file' || !sourceUrl) {
    return input;
  }
  const inputArtifacts = input.inputArtifacts.filter(artifact => {
    if (artifact.kind !== 'source_video') return true;
    const snapshot = artifact.metadata?.settingsSnapshot;
    return snapshot !== null && typeof snapshot === 'object' && !Array.isArray(snapshot)
      && snapshot.sourceType !== 'file' && typeof snapshot.sourceUrl === 'string'
      && videoSourceIdentity(snapshot.sourceUrl) !== null
      && videoSourceIdentity(snapshot.sourceUrl) === videoSourceIdentity(sourceUrl);
  });
  return inputArtifacts.length === input.inputArtifacts.length ? input : { ...input, inputArtifacts };
}

function filterStaleDubbedMedia(input: CreatorExecutorInput): CreatorExecutorInput {
  if (input.job.templateId !== 'video-translation'
    || (input.stageRun.stageId !== 'render-horizontal' && input.stageRun.stageId !== 'render-vertical')) return input;
  const inputArtifacts = input.inputArtifacts.filter(artifact => (
    artifact.kind !== 'dubbed_audio' && artifact.kind !== 'dubbed_video'
  ) || artifact.status === 'completed');
  return inputArtifacts.length === input.inputArtifacts.length ? input : { ...input, inputArtifacts };
}

function requiresTranscriptionDependency(
  stageId: string,
  options: Record<string, unknown>
): boolean {
  return ((stageId === 'subtitle' || stageId === 'transcription') && options.captionSource !== 'platform')
    || (stageId === 'clip' && (options.sourceType === 'file'
      || options.captionSource === 'whisper'
      || !isYouTubeSource(stringValue(options.sourceUrl))));
}

async function ensureKrillinTranscriptionDependency(
  loader: KrillinDependencyLoader,
  config: CreatorServicesConfig,
  stage: CreatorExecutorInput,
  fallbackMessage?: string
): Promise<void> {
  if (stage.job.templateId === 'video-translation' && (
    stage.stageRun.stageId === 'subtitle'
      ? stage.inputArtifacts.some(artifact => artifact.kind === 'source_subtitle' || artifact.kind === 'target_subtitle')
      : typeof stage.job.state.importedSourceSubtitleId === 'string' || typeof stage.job.state.importedTargetSubtitleId === 'string'
  )) return;
  await loader.ensure({
    config,
    signal: stage.signal,
    reportProgress(progress) {
      stage.reportProgress({ ...stage.stageRun.progress, ...progress,
        ...(fallbackMessage && typeof progress.message === 'string'
          ? { message: `${fallbackMessage}。${progress.message}` }
          : {})
      });
    }
  });
}

export function normalizeKrillinFailure(error: {
  code?: string;
  kind?: string;
  message?: string;
  proxyUsed?: boolean;
  stageType?: KrillinStageContract['stageType'];
} | undefined): {
  code: string;
  message: string;
} {
  const message = error?.message ?? 'KrillinAI stage failed';
  if (error?.code === 'transcription_config_missing') {
    return { code: 'creator_transcription_config_missing', message };
  }
  if (error?.code === 'tts_config_missing') {
    return { code: 'creator_tts_config_missing', message };
  }
  if (error?.code === 'llm_config_missing') {
    return { code: 'creator_llm_config_missing', message };
  }
  if (/^prepare_(?:media|audio_fallback)_failed$/.test(error?.code ?? '') && /\[Douyin(?:\+[^\]]+)?\]/i.test(message)) {
    if (/Douyin request signature is required/i.test(message)) return { code: 'platform_request_signature_required', message };
    if (/fresh cookies|Douyin browser identity was rejected/i.test(message)) return { code: 'platform_session_required', message };
  }
  if (error?.code && /^prepare_(?:media|audio_fallback)_failed$/.test(error.code)) {
    const ytDlpFailure = embeddedYtDlpFailure(error.code, message, { proxyUsed: error.proxyUsed });
    if (ytDlpFailure) {
      return {
        code: ytDlpFailure.code,
        message: error.proxyUsed && ytDlpFailure.code === 'network_unavailable' && ytDlpFailure.publicFacts?.kind === 'timeout'
          ? ytDlpFailure.message
          : message
      };
    }
  }
  if (error?.code !== undefined && [
    'audio_no_speech', 'audio_transcription_empty', 'audio_transcription_invalid_response',
    'audio_transcription_timestamps_missing', 'audio_transcription_api_failed', 'audio_transcription_pending',
    'audio_transcription_submission_unconfirmed', 'audio_transcription_result_expired',
    'audio_transcription_rate_limited', 'credits_insufficient'
  ].includes(error.code)) {
    return { code: error.code, message };
  }
  if (
    error?.code === 'subtitle_style_load_failed'
    || error?.code === 'default_subtitle_style_load_failed'
    || (
      error?.code !== 'krillin_cli_failed'
      && /(?:fontconfig|fontconfig error|could not load font|failed to find.*font|subtitle style)/i.test(message)
    )
  ) {
    return { code: 'creator_subtitle_style_unsupported', message };
  }
  if (error?.code !== 'krillin_cli_failed') {
    const allowsTranscriptionConfig = error?.stageType === undefined || error.stageType === 'subtitle' || error.stageType === 'clip';
    const allowsTtsConfig = error?.stageType === undefined || error.stageType === 'tts';
    const allowsLlmConfig = error?.stageType === undefined || error.stageType === 'subtitle' || error.stageType === 'clip';
    if (
      allowsTranscriptionConfig
      && (error?.code === 'usage' || error?.kind === 'usage' || error?.code === 'audio_transcription_failed')
      && /(?:使用\s*OpenAI\s*转录服务需要配置|OpenAI.*(?:转录|transcription).*(?:API\s*Key|配置|config|key)|(?:转录|transcription).*(?:API\s*Key|配置|config|key).*OpenAI|使用阿里云语音服务需要配置|使用\s*FunASR\s*需要配置|使用火山引擎语音识别需要配置|不支持的转录提供商|(?:fasterwhisper|whisperkit|whisper\.cpp).*模型选型配置不正确)/i.test(message)
    ) {
      return { code: 'creator_transcription_config_missing', message };
    }
    if (error?.code === 'usage' || error?.kind === 'usage') {
      if (allowsTtsConfig && /(?:TTS|配音|语音合成)/i.test(message)) {
        return { code: 'creator_tts_config_missing', message };
      }
      if (allowsLlmConfig && /(?:LLM|大模型|文本翻译)/i.test(message)) {
        return { code: 'creator_llm_config_missing', message };
      }
    }
  }
  return { code: error?.kind === 'usage' ? 'usage' : error?.code ?? 'krillin_stage_failed', message };
}

export function buildKrillinStageOptions(input: CreatorExecutorInput): Record<string, unknown> {
  const state = input.job.state;
  const reviewedDubbing = input.job.templateId === 'video-translation' && input.stageRun.stageId === 'tts'
    && state.compositionReview === true;
  const sameLanguage = input.job.templateId === 'video-translation' && isSameLanguageTranslation(state);
  return compactObject({
    sourceType: state.sourceType,
    sourceUrl: state.sourceType !== 'subtitle' && typeof state.sourceUrl === 'string' ? normalizeVideoSourceUrl(state.sourceUrl) : undefined,
    originLanguage: normalizeKrillinLanguage(
      typeof state.sourceLanguage === 'string' ? state.sourceLanguage : undefined
    ),
    targetLanguage: normalizeKrillinLanguage(
      typeof state.targetLanguage === 'string' ? state.targetLanguage : undefined
    ),
    captionSource: state.preferPlatformCaptions === false ? 'whisper' : 'any',
    clipCount: input.job.templateId === 'auto-clip' && input.job.templateVersion >= 3 ? state.clipCount : undefined,
    reasonLocale: input.job.templateId === 'auto-clip' && input.job.templateVersion >= 3 ? state.reasonLocale : undefined,
    duration: input.job.templateId === 'auto-clip' && input.job.templateVersion >= 3 ? state.duration : undefined,
    sourceOnly: input.job.templateId === 'transcription' || sameLanguage,
    prepareVideo: input.job.templateId !== 'video-translation',
    audioOnly: reviewedDubbing || input.job.templateId === 'video-translation' && state.sourceType === 'subtitle',
    reviewedDubbing,
    bilingual: sameLanguage ? false : (input.stageRun.stageId === 'subtitles' || state.bilingual === true),
    embedSubtitles: state.embedSubtitles !== false,
    bilingualTop: state.subtitlePosition !== 'bottom',
    ttsProvider: typeof state.ttsProvider === 'string' ? state.ttsProvider : undefined,
    ttsModel: typeof state.ttsModel === 'string' ? state.ttsModel : undefined,
    voiceCode: typeof state.voiceCode === 'string' ? state.voiceCode : undefined,
    verticalTitle: typeof state.verticalTitle === 'string' ? state.verticalTitle : undefined,
    verticalSubtitle: typeof state.verticalSubtitle === 'string' ? state.verticalSubtitle : undefined,
    dubbed: input.stageRun.progress?.segmentedDubbing === true || state.dubbing === true || state.dubbed === true,
    subtitleStyle: buildKrillinSubtitleStyle(state.subtitleStyle ?? (
      input.job.templateId === 'video-translation' ? compactObject({
        fontPreset: state.subtitleFont ?? 'sans',
        fontWeight: state.subtitleWeight,
        fontSize: state.subtitleSize,
        primaryColor: state.subtitleColor,
        secondaryColor: state.subtitleSecondaryColor,
        outlineColor: state.subtitleOutlineColor,
        outlineWidth: state.subtitleOutlineWidth,
        verticalOffset: state.subtitleVerticalOffset,
        shadow: compactObject({
          enabled: state.subtitleShadowEnabled,
          color: state.subtitleShadowColor,
          opacity: state.subtitleShadowOpacity,
          offsetX: state.subtitleShadowOffsetX,
          offsetY: state.subtitleShadowOffsetY,
          blur: state.subtitleShadowBlur
        })
      }) as CreatorJson : undefined
    ))
  });
}

export function normalizeKrillinLanguage(value: string | undefined): string | undefined {
  return value?.trim() ? normalizeCreatorLanguage(value) : undefined;
}

function combineKrillinFallbackFailures(platformFailure: KrillinCliError, fallbackFailure: unknown): Error {
  const fallbackMessage = fallbackFailure instanceof Error
    ? fallbackFailure.message
    : 'Unknown audio transcription failure';
  const message = `Platform captions failed: ${platformFailure.message}; audio transcription fallback failed: ${fallbackMessage}`;
  let combined: Error;
  if (fallbackFailure instanceof KrillinCliError) {
    const fallbackFacts: PublicErrorFacts = fallbackFailure.publicFacts;
    combined = new KrillinCliError(
      fallbackFailure.code,
      message,
      fallbackFailure.kind,
      fallbackFailure.retryable,
      { cause: fallbackFailure },
      {
        ...(fallbackFacts.httpStatus === undefined ? {} : { http_status: fallbackFacts.httpStatus }),
        ...(fallbackFacts.upstreamCode === undefined ? {} : { upstream_code: fallbackFacts.upstreamCode }),
        ...(fallbackFacts.requestId === undefined ? {} : { request_id: fallbackFacts.requestId })
      },
      fallbackFailure.proxyUsed || platformFailure.proxyUsed
    );
  } else if (fallbackFailure instanceof CreatorExecutorError) {
    combined = new CreatorExecutorError(fallbackFailure.code, message, {},
      fallbackFailure.publicFacts, { cause: fallbackFailure });
  } else {
    combined = new CreatorExecutorError(publicErrorCodeFromFailure(fallbackFailure) ?? 'krillin_stage_failed',
      message, {}, publicFactsFromFailure(fallbackFailure), { cause: fallbackFailure });
  }
  const finalDiagnostic = failureDiagnosticFromError(fallbackFailure, 'krillinai.subtitle');
  if (finalDiagnostic === undefined) return combined;
  return attachFailureDiagnostic(combined, {
    ...finalDiagnostic,
    steps: [
      { operation: failureDiagnosticFromError(platformFailure, 'krillinai.subtitle')?.operation ?? 'krillinai.subtitle',
        code: platformFailure.code, result: 'fallback' },
      { operation: finalDiagnostic.operation,
        code: publicErrorCodeFromFailure(fallbackFailure) ?? 'krillin_stage_failed', result: 'failed' }
    ]
  });
}

export function buildKrillinSubtitleStyle(value: CreatorJson | undefined): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  if (Object.keys(value).length === 0) return undefined;
  const parsed = creatorSubtitleStyleSchema.safeParse(value);
  if (!parsed.success) {
    throw new CreatorExecutorError(
      'creator_subtitle_style_unsupported',
      `Unsupported subtitle style: ${parsed.error.issues.map(issue => issue.message).join('; ')}`
    );
  }
  const style = parsed.data;
  const fontName = `${subtitleFontFamily(style.fontPreset)} ${subtitleWeightName(style.fontWeight)}`;
  const bold = style.fontWeight === 'bold';
  const backColor = assBackColor(style.shadow.color, style.shadow.opacity);
  const shadow = style.shadow.enabled
    ? Math.max(Math.abs(style.shadow.offsetX), Math.abs(style.shadow.offsetY))
    : 0;
  const overrideTags = style.shadow.enabled
    ? `\\xshad${formatAssNumber(style.shadow.offsetX)}\\yshad${formatAssNumber(style.shadow.offsetY)}\\blur${formatAssNumber(style.shadow.blur)}`
    : '';
  const sizes = subtitleFontSizes(style.fontSize);
  const createStyle = (
    name: 'Major' | 'Minor',
    fontSize: number,
    primaryColor: string,
    marginV: number
  ) => ({
    name,
    font_name: fontName,
    font_size: fontSize,
    primary_color: primaryColor,
    secondary_color: primaryColor,
    outline_color: style.outlineColor,
    back_color: backColor,
    bold,
    italic: false,
    underline: false,
    strike_out: false,
    scale_x: 100,
    scale_y: 100,
    spacing: 0,
    angle: 0,
    border_style: 1,
    outline: style.outlineWidth,
    shadow,
    alignment: 2,
    margin_l: 10,
    margin_r: 10,
    margin_v: marginV,
    encoding: 1,
    override_tags: overrideTags
  });
  return {
    version: 1,
    horizontal: {
      major: createStyle('Major', sizes.horizontalMajor, style.primaryColor, 20 + style.verticalOffset),
      minor: createStyle('Minor', sizes.horizontalMinor, style.secondaryColor, 30 + style.verticalOffset)
    },
    vertical: {
      major: createStyle('Major', sizes.verticalMajor, style.primaryColor, 101 + style.verticalOffset),
      minor: createStyle('Minor', sizes.verticalMinor, style.secondaryColor, 92 + style.verticalOffset)
    }
  };
}

function subtitleFontFamily(preset: 'system' | 'sans' | 'serif' | 'rounded'): string {
  if (preset === 'serif') return 'OpenCreator Serif';
  if (preset === 'rounded') return 'OpenCreator Rounded';
  return 'OpenCreator Sans';
}

function subtitleWeightName(weight: 'regular' | 'medium' | 'bold'): string {
  if (weight === 'medium') return 'Medium';
  if (weight === 'bold') return 'Bold';
  return 'Regular';
}

function subtitleFontSizes(size: 'small' | 'medium' | 'large'): {
  horizontalMajor: number;
  horizontalMinor: number;
  verticalMajor: number;
  verticalMinor: number;
} {
  if (size === 'small') {
    return { horizontalMajor: 14, horizontalMinor: 10, verticalMajor: 12, verticalMinor: 7 };
  }
  if (size === 'large') {
    return { horizontalMajor: 22, horizontalMinor: 15, verticalMajor: 18, verticalMinor: 11 };
  }
  return { horizontalMajor: 18, horizontalMinor: 12, verticalMajor: 15, verticalMinor: 9 };
}

function assBackColor(color: string, opacity: number): string {
  const hex = color.slice(1).toUpperCase();
  const alpha = Math.round(255 * (1 - opacity)).toString(16).padStart(2, '0').toUpperCase();
  return `&H${alpha}${hex.slice(4, 6)}${hex.slice(2, 4)}${hex.slice(0, 2)}`;
}

function formatAssNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}

async function writeArtifactIndex(
  jobsRoot: string,
  input: CreatorExecutorInput
): Promise<Array<{ id: string; kind: string; path: string }>> {
  const jobDirectory = resolve(jobsRoot, input.job.id);
  await mkdir(jobDirectory, { recursive: true });
  const jobRoot = await realpath(jobDirectory);
  const entries: Array<{ id: string; kind: string; relativePath: string; path: string }> = [];
  for (const artifact of input.inputArtifacts) {
    if (artifact.path === null) continue;
    const path = await materializeArtifact(jobRoot, artifact);
    entries.push({
      id: artifact.id,
      kind: krillinInputKind(input, artifact.kind),
      relativePath: relative(jobRoot, path).replaceAll('\\', '/'),
      path
    });
  }
  const target = join(jobRoot, 'artifact-index.json');
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify({
    artifacts: entries.map(({ path: _path, ...entry }) => entry)
  }, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, target);
  return entries.map(({ id, kind, path }) => ({ id, kind, path }));
}

async function materializeArtifact(jobRoot: string, artifact: CreatorArtifact): Promise<string> {
  const source = await realpath(artifact.path!);
  const sourceStat = await lstat(source);
  if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) {
    throw new CreatorExecutorError('creator_artifact_invalid', `Artifact ${artifact.id} is not a regular file`);
  }
  if (isInside(jobRoot, source)) return source;
  const destination = join(jobRoot, 'imports', artifact.id, basename(source));
  await mkdir(dirname(destination), { recursive: true });
  try {
    await link(source, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') await copyFile(source, destination);
  }
  const actual = await realpath(destination);
  if (!isInside(jobRoot, actual)) {
    throw new CreatorExecutorError('creator_artifact_path_escape', `Artifact ${artifact.id} escaped the Job root`);
  }
  return actual;
}

export async function validateResultArtifacts(input: {
  stage: CreatorExecutorInput;
  jobsRoot: string;
  artifacts: KrillinResultArtifact[];
  ffprobe: string;
}): Promise<CreatorExecutorOutput[]> {
  const contract = resolveKrillinStageContract(input.stage);
  const outputs: CreatorExecutorOutput[] = [];
  const jobRoot = await realpath(resolve(input.jobsRoot, input.stage.job.id));
  for (const artifact of input.artifacts) {
    if (!contract.allowedOutputKinds.has(artifact.kind)) {
      throw new CreatorExecutorError('krillin_output_mismatch', `KrillinAI returned undeclared output ${artifact.kind}`);
    }
    const outputKind = contract.outputAliases[artifact.kind];
    if (outputKind === undefined) continue;
    const path = await realpath(resolve(input.jobsRoot, artifact.relativePath));
    if (!isInside(jobRoot, path)) {
      throw new CreatorExecutorError('krillin_output_escape', 'KrillinAI output escapes the current Job root');
    }
    let metadata: Record<string, CreatorJson> = {
      ...artifact.metadata,
      fileName: basename(path),
      settingsSnapshot: input.stage.job.state,
      sha256: artifact.sha256 ?? null,
      bytes: artifact.size ?? null
    };
    if (outputKind.includes('subtitle')) {
      const cues = await validateSrtFile(path, {
        allowOverlaps: outputKind === 'vertical_subtitle'
      });
      metadata = {
        ...metadata,
        cueCount: cues.length,
        cues: cues.map(cue => ({
          id: cue.index,
          start: formatSrtTimestamp(cue.startMs),
          end: formatSrtTimestamp(cue.endMs),
          text: cue.text
        }))
      };
    } else if (outputKind !== 'clip_index') {
      metadata = { ...metadata, ...(await validateMediaFile(path, input.ffprobe)) };
    }
    outputs.push({ kind: outputKind, status: 'completed', path, metadata,
      ...(outputKind === 'source_video' && input.stage.stageRun.stageId !== 'subtitle' ? { sourceArtifactIds: [] } : {})
    });
  }
  for (const required of contract.requiredOutputKinds) {
    if (required === 'source_subtitle' && input.stage.inputArtifacts.some(artifact => artifact.kind === 'target_subtitle')) continue;
    if (!outputs.some(output => output.kind === required)) {
      throw new CreatorExecutorError('krillin_output_missing', `KrillinAI did not produce ${required}`);
    }
  }
  return outputs;
}

function executablePath(resourceRoot: string, pattern: RegExp): string {
  const manifest = readKrillinRuntimeManifest(resourceRoot);
  const resource = manifest.resources.find(candidate => candidate.kind === 'executable' && pattern.test(candidate.path));
  if (resource === undefined) throw new CreatorExecutorError('dependency_not_packaged', `Missing runtime executable: ${pattern}`);
  return resolveInside(resourceRoot, resource.path);
}

export type KrillinStageContract = {
  stageType: 'subtitle' | 'tts' | 'render-horizontal' | 'render-vertical' | 'clip';
  allowedOutputKinds: Set<string>;
  outputAliases: Record<string, string | undefined>;
  requiredOutputKinds: string[];
};

export function resolveKrillinStageContract(
  input: Pick<CreatorExecutorInput, 'job' | 'stageRun'>
): KrillinStageContract {
  const stageId = input.stageRun.stageId;
  if (input.job.templateId === 'auto-clip' && input.job.templateVersion >= 3 && stageId === 'clip') {
    return {
      stageType: 'clip',
      allowedOutputKinds: new Set(['source_video', 'clip_index', 'auto_clip_video']),
      outputAliases: { source_video: 'source_video', clip_index: 'clip_index', auto_clip_video: 'auto_clip_video' },
      requiredOutputKinds: ['clip_index', 'auto_clip_video']
    };
  }
  if (input.job.templateId === 'transcription' && stageId === 'transcription') return {
    stageType: 'subtitle',
    allowedOutputKinds: new Set(['source_video', 'source_subtitle']),
    outputAliases: { source_video: 'source_video', source_subtitle: 'source_subtitle' },
    requiredOutputKinds: ['source_subtitle']
  };
  if (input.job.templateId === 'auto-clip' && stageId === 'subtitle') {
    return {
      stageType: 'subtitle',
      allowedOutputKinds: new Set(['target_subtitle']),
      outputAliases: { target_subtitle: 'target_subtitle' },
      requiredOutputKinds: ['target_subtitle']
    };
  }
  if (stageId === 'subtitle' || stageId === 'tts' || stageId === 'render-horizontal' || stageId === 'render-vertical') {
    const expected = expectedOutputKinds(stageId);
    const sourceOnly = input.job.templateId === 'video-translation' && isSameLanguageTranslation(input.job.state);
    return {
      stageType: stageId,
      allowedOutputKinds: expected,
      outputAliases: Object.fromEntries([...expected].map(kind => [kind, kind])),
      requiredOutputKinds: stageId === 'tts' && input.job.templateId === 'video-translation'
        && input.job.state.compositionReview === true
        ? ['dubbed_audio']
        : requiredOutputKinds(stageId, input.job.templateId, { sourceOnly })
    };
  }
  throw new CreatorExecutorError('creator_stage_not_supported', `Unsupported KrillinAI stage ${stageId}`);
}

function krillinInputKind(_input: CreatorExecutorInput, kind: string): string {
  return kind;
}

function expectedOutputKinds(stageId: string): Set<string> {
  if (stageId === 'subtitle') return new Set([
    'source_video',
    'source_subtitle',
    'target_subtitle',
    'bilingual_subtitle',
    'vertical_subtitle'
  ]);
  if (stageId === 'tts') return new Set([
    'source_video', 'source_subtitle', 'target_subtitle', 'bilingual_subtitle', 'dubbed_audio', 'dubbed_video'
  ]);
  if (stageId === 'render-horizontal') return new Set(['source_video', 'horizontal_video']);
  if (stageId === 'render-vertical') return new Set(['source_video', 'vertical_video']);
  return new Set();
}

function requiredOutputKinds(
  stageId: string,
  templateId?: string,
  options?: { sourceOnly?: boolean }
): string[] {
  if (stageId === 'subtitle' && templateId === 'auto-clip') {
    return ['target_subtitle'];
  }
  if (stageId === 'subtitle') {
    return [
      ...(templateId === 'video-translation' ? [] : ['source_video']),
      'source_subtitle',
      'target_subtitle',
      ...(options?.sourceOnly ? [] : ['vertical_subtitle'])
    ];
  }
  if (stageId === 'tts') return ['target_subtitle', 'dubbed_audio'];
  if (stageId === 'render-horizontal') return ['horizontal_video'];
  if (stageId === 'render-vertical') return ['vertical_video'];
  return [];
}

function isInside(root: string, path: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function compactObject(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function nonEmptyString(value: CreatorJson | undefined): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function finiteNumber(value: CreatorJson | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export async function materializeDubbedSubtitleInput(
  inputArtifacts: CreatorArtifact[],
  fallbackArtifact: CreatorArtifact,
  subtitlePath: string,
  segments: ReadonlyArray<CreatorDubbingSegment>,
  outputPath: string
): Promise<CreatorArtifact> {
  const base = inputArtifacts.find(item => item.kind === 'target_subtitle') ?? fallbackArtifact;
  const sourceSubtitleArtifact = inputArtifacts.find(item => item.kind === 'source_subtitle');
  const previousCues = Array.isArray(base.metadata?.cues) ? base.metadata.cues : [];
  const hasSnapshotShortCues = segments.length > 0 && segments.every(s => (s.adopted?.shortCues?.length ?? 0) > 0);
  if (hasSnapshotShortCues) {
    const previousSourceByCue = new Map<number, string>();
    const rawSourceCues = Array.isArray(sourceSubtitleArtifact?.metadata?.cues) ? sourceSubtitleArtifact.metadata.cues : [];
    for (const entry of rawSourceCues) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        if (typeof rec.id === 'number' && typeof rec.text === 'string' && rec.text.trim()) {
          previousSourceByCue.set(rec.id, rec.text);
        }
      }
    }
    for (const entry of previousCues) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>;
        if (typeof rec.id === 'number' && typeof rec.sourceText === 'string' && rec.sourceText.trim()) {
          previousSourceByCue.set(rec.id, rec.sourceText);
        }
      }
    }
    const sorted = [...segments].sort((a, b) => (a.adopted?.actualStartMs ?? a.startMs) - (b.adopted?.actualStartMs ?? b.startMs));
    const flattened: Array<{ index: number; startMs: number; endMs: number; text: string; sourceText?: string }> = [];
    for (const segment of sorted) {
      const segFallbackSource = segment.sourceText?.trim()
        || (segment.cueIndexes ?? [segment.cueIndex]).map(id => previousSourceByCue.get(id)).filter(Boolean).join(' ')
        || undefined;
      for (const sc of segment.adopted!.shortCues!) {
        const text = sc.text.trim();
        if (!text) continue;
        flattened.push({
          index: flattened.length + 1,
          startMs: sc.startMs,
          endMs: sc.endMs,
          text,
          ...(sc.sourceText?.trim() || segFallbackSource ? { sourceText: sc.sourceText?.trim() || segFallbackSource } : {})
        });
      }
    }
    const content = flattened
      .map(cue => `${cue.index}\n${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(cue.endMs)}\n${cue.text}\n`)
      .join('\n');
    await writeFile(outputPath, content, { mode: 0o600 });
    const cues: CreatorJson[] = flattened.map(cue => ({
      id: cue.index,
      start: formatSrtTimestamp(cue.startMs),
      end: formatSrtTimestamp(cue.endMs),
      text: cue.text,
      ...(cue.sourceText === undefined ? {} : { sourceText: cue.sourceText })
    }));
    const renderCues: CreatorJson[] = flattened.map(cue => ({
      start: formatSrtTimestamp(cue.startMs),
      end: formatSrtTimestamp(cue.endMs),
      text: cue.text,
      ...(cue.sourceText === undefined ? {} : { sourceText: cue.sourceText })
    }));
    const { renderCues: _ignoredRenderCues, ...restMetadata } = base.metadata ?? {};
    return {
      ...base,
      kind: 'target_subtitle',
      path: outputPath,
      metadata: {
        ...restMetadata,
        cueCount: cues.length,
        cues,
        renderCues
      }
    };
  }

  const parsed = await validateSrtFile(subtitlePath, { allowOverlaps: true });
  const sameCueText = (left: string, right: string) =>
    left.replace(/\s+/g, ' ').trim() === right.replace(/\s+/g, ' ').trim();
  const mapped = parsed.map(cue => {
    const segment = segments.find(item => (
      item.cueIndexes?.includes(cue.index)
      ?? (item.startMs === cue.startMs && item.endMs === cue.endMs)
    ));
    const adoptedText = segment?.adopted?.text.trim();
    if ((segment?.cueIndexes?.length ?? 1) > 1 && adoptedText && sameCueText(adoptedText, segment!.text)) {
      return { ...cue };
    }
    return { ...cue, text: adoptedText ? adoptedText : cue.text };
  });
  const content = mapped
    .map(cue => `${cue.index}\n${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(cue.endMs)}\n${cue.text}\n`)
    .join('\n');
  await writeFile(outputPath, content, { mode: 0o600 });

  const cues: CreatorJson[] = mapped.map((cue, index) => {
    const previous = previousCues[index];
    const sourceText = previous && typeof previous === 'object' && !Array.isArray(previous)
      && typeof (previous as Record<string, unknown>).sourceText === 'string'
      ? (previous as Record<string, unknown>).sourceText as string
      : undefined;
    return {
      id: cue.index,
      start: formatSrtTimestamp(cue.startMs),
      end: formatSrtTimestamp(cue.endMs),
      text: cue.text,
      ...(sourceText === undefined ? {} : { sourceText })
    };
  });
  const previousRenderCues = Array.isArray(base.metadata?.renderCues) ? base.metadata.renderCues : undefined;
  const renderCues = previousRenderCues && previousRenderCues.length === mapped.length
    ? previousRenderCues.map((entry, index) => (
      entry && typeof entry === 'object' && !Array.isArray(entry)
        ? { ...(entry as Record<string, CreatorJson>), text: mapped[index]!.text }
        : entry
    ))
    : undefined;
  const { renderCues: _ignoredRenderCues, ...restMetadata } = base.metadata ?? {};
  return {
    ...base,
    kind: 'target_subtitle',
    path: outputPath,
    metadata: {
      ...restMetadata,
      cueCount: cues.length,
      cues,
      ...(renderCues === undefined ? {} : { renderCues })
    }
  };
}
