import { useCallback, useEffect, useRef, useState } from 'react';
import { translationModelIssues, type OpenAiCompatibleConfig, type TranslationSetupEvent } from '@opencreator/protocol';
import type { CreatorServicesSettingsService } from '../../services/creator-services-service.js';
import type { LocalizeCopy } from '../../i18n/useLocalizedCopy.js';

type ModelCheck = {
  status: 'checking' | 'error' | 'missing' | 'ready';
  source?: 'custom' | 'codex';
  model?: string;
  unconfigured?: boolean;
  fields?: (keyof OpenAiCompatibleConfig)[];
};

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
  return { source, model: model.trim(), fields, unconfigured: !llm.baseUrl.trim() && !hasCredential,
    status: fields.length ? 'missing' : 'ready' };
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
  if (check.source === 'codex') return l('本机 Codex 尚未配置', 'Local Codex is not configured');
  return check.fields?.map(field => ({
    baseUrl: l('请输入有效的 HTTP 或 HTTPS 地址', 'Enter a valid HTTP or HTTPS URL'),
    model: l('请填写模型名称', 'Model is required'),
    apiKey: l('API Key 未配置', 'API Key not configured')
  })[field]).join(' · ');
}

export function useTranslationSetupTrace(service: CreatorServicesSettingsService | null | undefined,
  jobId: string | undefined, enabled: boolean, status: 'checking' | 'blocked' | 'ready') {
  const current = useRef<{ id: string; jobId: string; sent: Set<TranslationSetupEvent['step']> }>();
  const record = useCallback((step: TranslationSetupEvent['step'], submittedJob?: string) => {
    const session = current.current;
    if (!service?.recordTranslationSetup || !session || session.sent.has(step)) return;
    session.sent.add(step);
    void service.recordTranslationSetup({ sessionId: session.id, step,
      ...(submittedJob ? { jobId: submittedJob } : {}) }).catch(() => undefined);
  }, [service]);
  useEffect(() => {
    if (!enabled || !jobId || !service?.recordTranslationSetup || !globalThis.crypto?.randomUUID) return;
    const session = current.current;
    if (!session || (session.jobId !== jobId && (!session.jobId.startsWith('pending:') || jobId.startsWith('pending:')))) {
      current.current = { id: crypto.randomUUID(), jobId, sent: new Set() };
    } else session.jobId = jobId;
    record('entered');
    if (status === 'blocked') record('blocked');
    if (status === 'ready' && current.current?.sent.has('blocked')) record('configured');
  }, [enabled, jobId, status, record, service]);
  return record;
}
