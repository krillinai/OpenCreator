import { useCallback, useEffect, useRef, useState } from 'react';
import {
  translationModelIssues,
  type CreatorRuntimeComponentsResponse,
  type CreatorServicesConfigResponse,
  type OpenAiCompatibleConfig,
  type TranslationSetupBlockReason,
  type TranslationSetupCardAction,
  type TranslationSetupEvent
} from '@opencreator/protocol';
import type { CreatorServicesSettingsService } from '../../services/creator-services-service.js';
import type { LocalizeCopy } from '../../i18n/useLocalizedCopy.js';

export type ModelCheck = {
  status: 'checking' | 'error' | 'missing' | 'ready';
  source?: 'custom' | 'codex';
  model?: string;
  unconfigured?: boolean;
  fields?: (keyof OpenAiCompatibleConfig)[];
};

export type TranslationModelAction = 'checking' | 'ready' | 'login' | 'configure' | 'select' | 'refresh';

export const LOCAL_ASR_PROVIDER_IDS = new Set(['whisperkit', 'whisper.cpp', 'faster-whisper']);

export function isLocalAsrUnready(status: CreatorRuntimeComponentsResponse | undefined): boolean {
  if (!status || !LOCAL_ASR_PROVIDER_IDS.has(status.selectedProvider)) return false;
  const selected = status.components.find(component => component.id === status.selectedProvider);
  if (!selected) return true;
  return !selected.available || selected.state !== 'ready';
}

export function isLocalAsrReady(status: CreatorRuntimeComponentsResponse | undefined): boolean {
  if (!status || !LOCAL_ASR_PROVIDER_IDS.has(status.selectedProvider)) return false;
  const selected = status.components.find(component => component.id === status.selectedProvider);
  return Boolean(selected && selected.available && selected.state === 'ready');
}

export function isCloudAsrConfigured(response: CreatorServicesConfigResponse | undefined): boolean {
  const transcription = response?.config?.transcription;
  if (!transcription) return false;
  const creds = new Set(response.configuredCredentials ?? []);
  switch (transcription.provider) {
    case 'openai':
      return Boolean(transcription.openai?.baseUrl?.trim())
        && Boolean(transcription.openai?.model?.trim())
        && (creds.has('transcription.openai.apiKey') || Boolean(transcription.openai?.apiKey?.trim()));
    case 'funasr':
      return Boolean(transcription.funasr?.baseUrl?.trim())
        && Boolean(transcription.funasr?.model?.trim())
        && (creds.has('transcription.funasr.apiKey') || Boolean(transcription.funasr?.apiKey?.trim()));
    case 'volcengine':
      return (creds.has('transcription.volcengine.appId') || Boolean(transcription.volcengine?.appId?.trim()))
        && (creds.has('transcription.volcengine.accessToken') || Boolean(transcription.volcengine?.accessToken?.trim()));
    case 'aliyun':
      return (creds.has('transcription.aliyun.speech.appKey') || Boolean(transcription.aliyun?.speech?.appKey?.trim()))
        && (creds.has('transcription.aliyun.speech.accessKeyId') || Boolean(transcription.aliyun?.speech?.accessKeyId?.trim()))
        && (creds.has('transcription.aliyun.speech.accessKeySecret') || Boolean(transcription.aliyun?.speech?.accessKeySecret?.trim()));
    default:
      return false;
  }
}

export function isAsrUnconfigured(input: {
  official: boolean;
  asrConfigResponse: CreatorServicesConfigResponse | undefined;
  componentsStatus?: CreatorRuntimeComponentsResponse | undefined;
}): boolean {
  if (input.official) return false;
  if (isLocalAsrReady(input.componentsStatus)) return false;
  if (isCloudAsrConfigured(input.asrConfigResponse)) return false;
  const provider = input.asrConfigResponse?.config?.transcription?.provider;
  if (provider && LOCAL_ASR_PROVIDER_IDS.has(provider)) {
    return isLocalAsrUnready(input.componentsStatus);
  }
  return Boolean(provider) || isLocalAsrUnready(input.componentsStatus);
}

export function translationSetupBlockReason(input: {
  official: boolean;
  modelAction: TranslationModelAction;
  localText: ModelCheck;
  needsText: boolean;
  asrBlocked: boolean;
}): TranslationSetupBlockReason | undefined {
  if (input.needsText && input.modelAction !== 'ready' && input.modelAction !== 'checking') {
    if (input.official) {
      if (input.modelAction === 'select') return 'model_unselected';
      if (input.modelAction === 'refresh') return 'official_unavailable';
      return 'llm_missing';
    }
    if (input.localText.status === 'error') return 'config_error';
    if (input.localText.source === 'codex') return 'codex_unconfigured';
    return 'llm_missing';
  }
  if (input.asrBlocked) return 'asr_missing';
  return undefined;
}

async function checkLocalModel(service: CreatorServicesSettingsService): Promise<ModelCheck> {
  const { config: { llm }, configuredCredentials } = await service.getConfig();
  const { source, model } = llm;
  if (source === 'codex') {
    const provider = await service.getCodexModelStatus?.();
    const ready = provider?.authentication === 'chatgpt' || provider?.apiKeyConfigured === true;
    return { source, status: ready ? 'ready' : 'missing' };
  }
  const hasCredential = configuredCredentials?.includes('llm.apiKey') ?? !!llm.apiKey.trim();
  const fields = translationModelIssues(llm, hasCredential);
  return {
    source,
    model: model.trim(),
    fields,
    unconfigured: !llm.baseUrl.trim() && !hasCredential,
    status: fields.length ? 'missing' : 'ready'
  };
}

export function useTranslationModel(service: CreatorServicesSettingsService | null | undefined, official: boolean) {
  const [check, setCheck] = useState<ModelCheck>({ status: 'checking' });
  const sequence = useRef(0);
  const refresh = useCallback(async (beforeSubmit = false) => {
    const request = ++sequence.current;
    if (!beforeSubmit) setCheck({ status: 'checking' });
    const next: ModelCheck = service
      ? await checkLocalModel(service).catch(() => ({ status: 'error' as const }))
      : { status: 'error' };
    if (request !== sequence.current) return false;
    setCheck(next);
    return next.status === 'ready';
  }, [service]);
  useEffect(() => {
    if (!official) void refresh();
    return () => { sequence.current++; };
  }, [official, refresh]);
  return { check, refresh };
}

export function translationModelNotice(check: ModelCheck, l: LocalizeCopy) {
  if (check.status === 'error') return l('配置读取失败，请重试。', 'Could not load AI service settings. Try again.');
  if (check.status !== 'missing') return '';
  if (check.source === 'codex') {
    return l(
      '尚未配置翻译模型，请登录官方服务或配置自定义模型。',
      'No translation model is configured. Sign in to the official service or configure a custom model.'
    );
  }
  return check.fields?.map(field => ({
    baseUrl: l('请输入有效的 HTTP 或 HTTPS 地址', 'Enter a valid HTTP or HTTPS URL'),
    model: l('请填写模型名称', 'Model is required'),
    apiKey: l('API Key 未配置', 'API Key not configured')
  })[field]).join(' · ');
}

type TranslationSetupTraceSession = {
  id: string;
  jobId: string;
  sent: Set<TranslationSetupEvent['step']>;
  sentActions: Set<TranslationSetupCardAction>;
  unmountedAt?: number;
};

const TRANSLATION_SETUP_REMOUNT_WINDOW_MS = 2_000;
const recentTranslationSetupSessions = new WeakMap<
  NonNullable<CreatorServicesSettingsService['recordTranslationSetup']>,
  TranslationSetupTraceSession
>();

function canReuseTranslationSetupSession(
  session: TranslationSetupTraceSession,
  nextJobId: string,
  nowMs: number
): boolean {
  if (session.sent.has('submitted')) {
    return session.jobId === nextJobId;
  }
  if (session.unmountedAt !== undefined && nowMs - session.unmountedAt > TRANSLATION_SETUP_REMOUNT_WINDOW_MS) {
    return false;
  }
  if (session.jobId === nextJobId) return true;
  if (session.jobId.startsWith('pending:')) return true;
  return false;
}

export function useTranslationSetupTrace(
  service: CreatorServicesSettingsService | null | undefined,
  jobId: string | undefined,
  enabled: boolean,
  status: 'checking' | 'blocked' | 'ready',
  reason?: TranslationSetupBlockReason
) {
  const current = useRef<TranslationSetupTraceSession>();
  const record = useCallback((
    step: TranslationSetupEvent['step'],
    submittedJob?: string,
    blockReason?: TranslationSetupBlockReason
  ) => {
    const session = current.current;
    if (!service?.recordTranslationSetup || !session || session.sent.has(step)) return;
    session.sent.add(step);
    if (step === 'submitted' && submittedJob) {
      session.jobId = submittedJob;
    }
    void service.recordTranslationSetup({
      sessionId: session.id,
      step,
      ...(submittedJob ? { jobId: submittedJob } : {}),
      ...(step === 'blocked' && blockReason ? { reason: blockReason } : {})
    }).catch(() => undefined);
  }, [service]);
  const recordAction = useCallback((action: TranslationSetupCardAction) => {
    const session = current.current;
    if (!service?.recordTranslationSetup || !session || session.sentActions.has(action)) return;
    session.sentActions.add(action);
    void service.recordTranslationSetup({
      sessionId: session.id,
      step: 'cta_clicked',
      action
    }).catch(() => undefined);
  }, [service]);
  useEffect(() => {
    const recorder = service?.recordTranslationSetup;
    if (!enabled || !jobId || !recorder || !globalThis.crypto?.randomUUID) return;
    const nowMs = Date.now();
    const candidate = current.current ?? recentTranslationSetupSessions.get(recorder);
    let session: TranslationSetupTraceSession;
    if (candidate && canReuseTranslationSetupSession(candidate, jobId, nowMs)) {
      session = candidate;
      session.jobId = jobId;
      session.unmountedAt = undefined;
    } else {
      session = { id: crypto.randomUUID(), jobId, sent: new Set(), sentActions: new Set() };
    }
    current.current = session;
    recentTranslationSetupSessions.set(recorder, session);
    record('entered');
    if (status === 'blocked') record('blocked', undefined, reason);
    if (status === 'ready' && current.current?.sent.has('blocked')) record('configured');
  }, [enabled, jobId, status, reason, record, service]);
  useEffect(() => {
    return () => {
      if (current.current) {
        current.current.unmountedAt = Date.now();
      }
    };
  }, []);
  return { record, recordAction };
}
