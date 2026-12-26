import { changeControl } from '../../test/select-option.js';
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultCreatorServicesConfig, type CodexProviderConfig, type CreatorArtifact, type CreatorJob, type CreatorJson, type CreatorTtsProvider, type GatewayAccountState } from '@opencreator/protocol';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import type { AppLanguagePreference } from '../../i18n/language.js';
import { CreatorSessionProvider, useCreatorSession } from './creator-session-store.js';
import { readTranslationContinuation, saveTranslationContinuation } from './video-translation-continuation.js';
import VideoTranslationWorkspace from './VideoTranslationWorkspace.js';
import type { RuntimeDependenciesController } from '../../app/use-runtime-dependencies.js';
import type { PlatformConnectionsService } from '../../services/platform-connections-service.js';
import { canOfferSkipPlatformCaptions } from './TranslationFailureInlineRecovery.js';
import { isAsrUnconfigured, translationSetupBlockReason } from './use-translation-model.js';
import { OfficialServicesContext } from './official-services.js';
import DashboardGenerationAccess from './DashboardGenerationAccess.js';

afterEach(() => { vi.useRealTimers(); sessionStorage.clear(); });

function subtitle(id = 'subtitle_1', text = 'Hello'): CreatorArtifact {
  return { id, jobId: 'flow_job', kind: 'target_subtitle', version: 1, status: 'completed', path: '/tmp/translated.srt',
    scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [], createdAt: '2026-10-21T00:00:00Z',
    metadata: { resultVersion: 1, fileName: 'translated.srt', cues: [{ id: 1, start: '00:00:00,000', end: '00:00:01,000', text }] } };
}
function initialJob(state: Record<string, CreatorJson> = {}, artifacts = [subtitle()]): CreatorJob {
  const value: CreatorJob = { id: 'flow_job', projectId: 'project_1', templateId: 'video-translation', templateVersion: 2,
    status: artifacts.length ? 'completed' : 'draft', revision: 1, presetOrigin: null, agentThreadId: null,
    state: { sourceType: 'url', sourceUrl: 'https://www.youtube.com/watch?v=flow-test', sourceLanguage: 'en', targetLanguage: 'zh_cn',
      resultVersion: 1, composeVideo: false, dubbing: false, bilingual: true, subtitlePosition: 'top', videoFormat: 'horizontal', ...state },
    stages: [], artifacts, activities: [], providerRequests: [], createdAt: '2026-10-21T00:00:00Z', updatedAt: '2026-10-21T00:00:00Z' };
  if (artifacts.length) value.state.resultSnapshots = [{ version: 1, createdAt: value.createdAt, action: 'run-stage', stageId: 'subtitle',
    description: 'Translated subtitles', artifactRefs: { target_subtitle: [artifacts[0]!.id] }, changedArtifactIds: [artifacts[0]!.id], staleArtifactIds: [], state: { ...value.state } }];
  return value;
}
function mount(initial = initialJob(), beforeAction?: (action: string) => Promise<void>, services = configuredSpeech(), gateway?: GatewayAccountState | null,
  catalogService?: { getTextCatalog(): Promise<unknown>; getCachedTextCatalog?(): unknown; getState?(options?: { refreshModels?: boolean }): Promise<GatewayAccountState>; cancel?(): Promise<GatewayAccountState> },
  accessGate = false, language: AppLanguagePreference = 'zh-CN',
  runtimeExtras?: { dubbing?: unknown; openArtifact?(artifactId: string): Promise<Response>; runtimeDependencies?: RuntimeDependenciesController; platformConnectionsService?: PlatformConnectionsService | null; uploadSourceVideo?: ReturnType<typeof vi.fn> }) {
  let current = initial;
  const applyAction = vi.fn(async (_id: string, request: { action: string; input: Record<string, CreatorJson> }) => {
    await beforeAction?.(request.action);
    current = { ...current, revision: current.revision + 1 };
    if (request.action === 'update-settings') current.state = { ...current.state, ...request.input.patch as object };
    if (request.action === 'select-result-version') current.state = { ...current.state, resultVersion: request.input.version! };
    if (request.action === 'edit-subtitle') {
      const target = current.artifacts.find(artifact => artifact.id === request.input.artifactId)!;
      current.artifacts = current.artifacts.map(artifact => artifact.id === target.id ? { ...artifact, metadata: { ...artifact.metadata, cues: request.input.cues! } } : artifact);
    }
    return { job: current };
  });
  const onBack = vi.fn();
  const onGatewayStateChange = vi.fn();
  let session!: ReturnType<typeof useCreatorSession>;
  function Remote() { session = useCreatorSession(); return null; }
  const content = () => <><Remote /><VideoTranslationWorkspace embedded={accessGate} onBack={onBack} creatorServicesService={services as never} platformConnectionsService={runtimeExtras?.platformConnectionsService} gatewayAccountService={catalogService as never} runtimeDependencies={runtimeExtras?.runtimeDependencies} /></>;
  const workspace = (account: GatewayAccountState | null | undefined) => <StrictMode><LanguageProvider initialPreference={language}><OfficialServicesContext.Provider value={account}><CreatorSessionProvider initialJob={initial} service={{ applyAction, runAgentTurn: vi.fn(), ...runtimeExtras } as never}>
    {accessGate ? <DashboardGenerationAccess gatewayState={account} gatewayAccountService={catalogService as never} onGatewayStateChange={onGatewayStateChange}>{content()}</DashboardGenerationAccess> : content()}
  </CreatorSessionProvider></OfficialServicesContext.Provider></LanguageProvider></StrictMode>;
  const view = render(workspace(gateway));
  return { unmount: view.unmount, applyAction, onBack, onGatewayStateChange, current: () => current, draft: () => session.state, flush: () => session.flush(),
    updateGateway: (value: GatewayAccountState) => view.rerender(workspace(value)), push: (value: CreatorJob) => { current = value; session.applyRemoteSnapshot(value); } };
}
function stageCalls(applyAction: ReturnType<typeof mount>['applyAction']) {
  return applyAction.mock.calls.map(([, request]) => request).filter(request => request.action === 'run-stage');
}

function configuredSpeech() {
  const config = createDefaultCreatorServicesConfig(); config.tts.openai.apiKey = 'configured';
  config.tts.openai.defaultVoiceId = 'alloy';
  return { getConfig: vi.fn(async () => ({ config, configuredCredentials: ['tts.openai.apiKey'] })),
    getCodexModelStatus: vi.fn(async (): Promise<CodexProviderConfig> => ({ authentication: 'chatgpt', apiKeyConfigured: false, baseUrl: '', model: '' })),
    getCapabilities: vi.fn(async () => ({ transcription: { providers: [] } })),
    getTtsVoices: vi.fn(async (provider: CreatorTtsProvider, _model?: string) => ({ voices: (provider === 'aliyun'
      ? [{ id: 'Cherry', name: '芊悦' }, { id: 'Serena', name: '苏瑶' }]
      : [{ id: 'alloy', name: 'Alloy' }, { id: 'echo', name: 'Echo' }]).map(voice => ({ ...voice, provider, kind: 'builtin' as const })) })), previewTtsVoice: vi.fn() };
}

describe('video translation two-step flow', () => {
  const manual: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive',
    account: null, bindingVersion: null, models: [], activationError: null };
  const catalog = { getTextCatalog: async () => ({ models: [] }) };

  it.each([
    ['zh-CN', '1 步登录，免费领 100 积分（Google / GitHub 免配置直跑）', '开始翻译 · 官方服务'],
    ['en-US', 'Sign in in 1 step for 100 free credits (Google / GitHub — ready to run)', 'Start translation · Official service'],
    ['fr-FR', 'Connectez-vous en 1 étape pour 100 crédits gratuits (Google / GitHub — prêt à l’emploi)', 'Commencer la traduction · Service officiel']
  ] as const)('tracks one setup through login and waits for explicit confirmation (%s)', async (language, login, start) => {
    const recordTranslationSetup = vi.fn(async (_event: { sessionId: string; step: string; action?: string; jobId?: string }) => {});
    const services = { ...configuredSpeech(), recordTranslationSetup };
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const session = mount(initialJob({}, []), undefined, services, manual, catalog, true, language);
    fireEvent.click(await screen.findByRole('button', { name: login }));
    session.updateGateway({ ...manual, source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1',
      models: [{ id: 'vendor/text', modality: 'text', capabilities: ['chat', 'responses'] }] });
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: start }));
    await waitFor(() => expect(recordTranslationSetup).toHaveBeenCalledTimes(5));
    const events = recordTranslationSetup.mock.calls.map(([event]) => event);
    expect(events.map(event => event.step)).toEqual(['entered', 'blocked', 'cta_clicked', 'configured', 'submitted']);
    expect(events[2]?.action).toBe('signin_clicked');
    expect(new Set(events.map(event => event.sessionId)).size).toBe(1);
    expect(events.at(-1)?.jobId).toBe('flow_job');
    expect(JSON.stringify(events)).not.toMatch(/youtube|example.test|apiKey/i);
  });

  it('blocks while loading, retries a read failure, and never starts on retrying settings', async () => {
    const services = configuredSpeech();
    services.getConfig.mockRejectedValue(new Error('unavailable'));
    const session = mount(initialJob({}, []), undefined, services, manual, catalog, true);
    expect(screen.getByRole('button', { name: '正在检查…' })).toBeDisabled();
    expect(await screen.findByText('配置读取失败，请重试。')).toBeVisible();
    services.getConfig.mockResolvedValue(await configuredSpeech().getConfig());
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('button', { name: '开始翻译' })).toBeEnabled();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('opens the official selector for an unavailable selection and never dispatches until confirmed', async () => {
    const session = mount(initialJob({ officialModels: { text: 'unavailable' } }, []), undefined, configuredSpeech(), {
      ...manual, source: 'gateway', authState: 'signed_in', activationState: 'ready', bindingVersion: '1',
      account: { id: 'account', email: 'test@example.test', verified: true },
      models: [{ id: 'vendor/other', name: 'Alternative', modality: 'text', capabilities: ['chat', 'responses'] }]
    }, catalog, true);
    fireEvent.click(screen.getByRole('button', { name: '选择翻译模型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Alternative' }));
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    expect(screen.getByRole('button', { name: '开始翻译 · 官方服务' })).toBeEnabled();
  });

  it('guides a signed-out user without starting translation or losing the draft on cancel', async () => {
    const services = configuredSpeech();
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const session = mount(initialJob({}, []), undefined, services, manual, catalog, true);
    await waitFor(() => expect(services.getCodexModelStatus).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => { fireEvent.submit(screen.getByRole('form', { name: '视频翻译' })); });
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    expect(screen.getByRole('dialog', { name: '登录后继续创作' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '关闭登录窗口' }));
    expect(session.draft()).toMatchObject({ sourceUrl: 'https://www.youtube.com/watch?v=flow-test', targetLanguage: 'zh_cn' });
    fireEvent.click(screen.getByRole('button', { name: '自带 API Key 或本地离线模式（高级）' }));
    fireEvent.click(screen.getByRole('button', { name: '使用自己的模型' }));
    expect(await screen.findByRole('dialog', { name: '翻译模型设置' })).toBeVisible();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('rechecks a masked custom credential on submit and stops before dispatch when removed', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    response.config.llm = { ...response.config.llm, source: 'custom', baseUrl: 'https://example.test/v1', model: 'local-text', apiKey: '' };
    services.getConfig.mockResolvedValue({ ...response, configuredCredentials: ['llm.apiKey'] });
    const session = mount(initialJob({}, []), undefined, services, manual, catalog, true);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '翻译模型' })).toHaveValue('local-text'));
    services.getConfig.mockResolvedValue({ ...response, configuredCredentials: [] });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始翻译' })); });
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    expect(screen.getByText(/API Key 未配置/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '完善模型配置' }));
    const dialog = await screen.findByRole('dialog', { name: '翻译模型设置' });
    services.getConfig.mockResolvedValue({ ...response, configuredCredentials: ['llm.apiKey'] });
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭模型设置' }));
    const start = await screen.findByRole('button', { name: '开始翻译' });
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(start);
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
  });

  it.each(['none', 'chatgpt'] as const)('saving custom settings never submits the translation form (Codex %s)', async authentication => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    services.getCodexModelStatus.mockResolvedValue({ authentication, apiKeyConfigured: false, baseUrl: '', model: '' });
    services.getCapabilities.mockResolvedValue({ transcription: { providers: [
      { provider: response.config.transcription.provider, available: true, kind: 'remote' }
    ] } } as never);
    const saveConfig = vi.fn(async (config: typeof response.config) => {
      const saved = { config: { ...config, llm: { ...config.llm, apiKey: '' } },
        configuredCredentials: config.llm.apiKey ? ['llm.apiKey'] : [] };
      services.getConfig.mockResolvedValue(saved);
      return saved;
    });
    const session = mount(initialJob({}, []), undefined, { ...services, saveConfig } as typeof services, manual, catalog, true);
    if (authentication === 'chatgpt') await screen.findByRole('button', { name: '开始翻译' });
    if (authentication === 'none') {
      fireEvent.click(await screen.findByRole('button', { name: '自带 API Key 或本地离线模式（高级）' }));
    }
    fireEvent.click(await screen.findByRole('button', { name: authentication === 'none' ? '使用自己的模型' : '设置翻译模型' }));
    const dialog = within(await screen.findByRole('dialog', { name: '翻译模型设置' }));
    fireEvent.click(await dialog.findByRole('button', { name: '自定义模型服务' }));
    fireEvent.change(dialog.getByLabelText('Base URL'), { target: { value: 'https://example.test/v1' } });
    fireEvent.change(dialog.getByLabelText('模型'), { target: { value: 'test-model' } });
    if (authentication === 'chatgpt') {
      fireEvent.change(dialog.getByLabelText('API Key'), { target: { value: 'fixture-key' } });
    }
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: '保存配置' })); });
    expect(saveConfig).toHaveBeenCalledTimes(1);
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    if (authentication === 'none') expect(screen.getByText('API Key 未配置')).toBeVisible();
    else expect(screen.getByRole('combobox', { name: '翻译模型' })).toHaveValue('test-model');
    expect(session.onBack).not.toHaveBeenCalled();
  });

  it('focuses a missing credential and returns from saving without auto-starting', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    response.config.llm = { ...response.config.llm, source: 'custom', baseUrl: 'https://example.test/v1', model: 'local-text', apiKey: '' };
    services.getCapabilities.mockResolvedValue({ transcription: { providers: [
      { provider: response.config.transcription.provider, available: true, kind: 'remote' }
    ] } } as never);
    const saveConfig = vi.fn(async () => {
      const saved = { ...response, configuredCredentials: ['llm.apiKey'] };
      services.getConfig.mockResolvedValue(saved);
      return saved;
    });
    const session = mount(initialJob({}, []), undefined, { ...services, saveConfig } as typeof services, manual, catalog, true);
    fireEvent.click(await screen.findByRole('button', { name: '完善模型配置' }));
    const dialog = await screen.findByRole('dialog', { name: '翻译模型设置' });
    await waitFor(() => expect(document.activeElement?.id).toBe('llm-api-key'));
    fireEvent.change(document.activeElement!, { target: { value: 'fixture-key' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存配置' }));
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: '开始翻译' })).toBeEnabled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('blocks a subtitle retry when the previously working local model is no longer configured', async () => {
    const initial = initialJob({}, []);
    initial.status = 'failed';
    initial.stages = [{ id: 'failed_subtitle', jobId: initial.id, stageId: 'subtitle', executor: 'krillinai',
      status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
      idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: { workflow: true },
      errorCode: 'creator_stage_failed', errorMessage: null, startedAt: initial.createdAt, finishedAt: initial.updatedAt }];
    const services = configuredSpeech();
    const session = mount(initial, undefined, services, manual, catalog, true);
    const retry = await within(screen.getByRole('form', { name: '视频翻译' })).findByRole('button', { name: '重试当前阶段' });
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    fireEvent.click(retry);
    expect(await screen.findByRole('button', { name: '完善模型配置' })).toBeVisible();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('keeps the old subtitles when retranslation needs model configuration', async () => {
    const services = configuredSpeech();
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const session = mount(initialJob(), undefined, services, manual, catalog);
    fireEvent.click(screen.getByRole('button', { name: '任务设置' }));
    const settings = within(screen.getByRole('complementary', { name: '任务设置' }));
    changeControl(settings.getByRole('combobox', { name: '翻译为' }), { target: { value: 'de' } });
    expect(await settings.findByText('尚未配置翻译模型，请登录官方服务或配置自定义模型。')).toBeVisible();
    expect(settings.queryByText('本机 Codex 尚未配置')).toBeNull();
    expect(settings.queryByText('Local Codex is not configured')).toBeNull();
    fireEvent.click(settings.getByRole('button', { name: '重新翻译字幕' }));
    fireEvent.click(settings.getByRole('button', { name: '确认重新翻译字幕' }));
    expect(await screen.findByRole('dialog', { name: '翻译模型设置' })).toBeVisible();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    expect(session.current().artifacts[0]?.id).toBe('subtitle_1');
  });

  it.each([
    ['zh-CN', '翻译设置', '自动识别'],
    ['en-US', 'Translation settings', 'Auto detect'],
    ['zh-TW', '翻译设置', '自動偵測']
  ] as const)('defaults a new translation to automatic source and English (%s)', async (locale, settings, auto) => {
    const initial = { ...initialJob({}, []), id: 'pending:new', state: {} };
    const session = mount(initial, undefined, configuredSpeech(), undefined, undefined, true, locale);
    const button = screen.getByRole('button', { name: settings });
    expect(button).toHaveTextContent(`${auto} → English`);
    expect(session.draft()).toMatchObject({ sourceLanguage: 'auto', targetLanguage: 'en' });
    expect(session.applyAction).not.toHaveBeenCalled();
  });

  it('restores only the current account preference on a new translation and remembers manual choices', async () => {
    const initial = { ...initialJob({}, []), id: 'pending:new', state: {} };
    const account: GatewayAccountState = { source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'first', email: 'a@test.com', verified: true }, bindingVersion: '1', models: [], activationError: null,
      translationTargetLanguage: 'ja' };
    const rememberTranslationTarget = vi.fn(async () => ({ ...account, translationTargetLanguage: 'de' }));
    const service = { getTextCatalog: vi.fn(), rememberTranslationTarget };
    const session = mount(initial, undefined, configuredSpeech(), null, service, true);
    session.updateGateway(account);
    const button = screen.getByRole('button', { name: '翻译设置' });
    expect(button).toHaveTextContent('自动识别 → 日本語');
    expect(session.draft().targetLanguage).toBe('ja');
    expect(session.draft().__creatorUserEdited).not.toBe(true);
    session.updateGateway({ ...account, account: { ...account.account!, id: 'second' }, translationTargetLanguage: undefined });
    expect(button).toHaveTextContent('自动识别 → English');
    expect(session.draft().targetLanguage).toBe('en');
    expect(session.draft().__creatorUserEdited).not.toBe(true);
    session.updateGateway(account);
    expect(rememberTranslationTarget).not.toHaveBeenCalled();
    fireEvent.click(button);
    changeControl(screen.getByRole('combobox', { name: '翻译为' }), { target: { value: 'de' } });
    expect(rememberTranslationTarget).toHaveBeenCalledWith('de', 'first');
    expect(session.draft().targetLanguage).toBe('de');
    session.unmount();
    const saved = mount(initialJob({ sourceLanguage: 'fr', targetLanguage: 'es' }), undefined, configuredSpeech(), account, service);
    expect(saved.draft()).toMatchObject({ sourceLanguage: 'fr', targetLanguage: 'es' });
    expect(rememberTranslationTarget).toHaveBeenCalledTimes(1);
    saved.unmount();
    expect(saved.applyAction).not.toHaveBeenCalled();
  });

  it('keeps local and public models visible after returning from unfinished sign-in and cancels authorization on close', async () => {
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    const authorizing: GatewayAccountState = { ...signedOut, source: 'gateway', authState: 'authorizing', activationState: 'loading' };
    const publicModel = { id: 'vendor/text', name: 'Text One', vendor: 'Vendor', modality: 'text' as const, capabilities: ['chat', 'responses'] };
    const catalogService = { getTextCatalog: vi.fn(async () => ({ models: [publicModel] })), cancel: vi.fn(async () => signedOut) };
    const session = mount(initialJob({}, []), undefined, configuredSpeech(), signedOut, catalogService, true);
    const selector = await screen.findByRole('combobox', { name: '翻译模型' });
    await waitFor(() => expect(selector).toHaveValue('本机 Codex'));
    fireEvent.click(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'Text One' }));
    session.updateGateway(authorizing);
    expect(screen.getByRole('dialog', { name: '登录后继续创作' })).toBeInTheDocument();
    await waitFor(() => expect(selector).toHaveValue('Text One'));
    fireEvent.click(screen.getByRole('button', { name: '关闭登录窗口' }));
    await waitFor(() => expect(catalogService.cancel).toHaveBeenCalledTimes(1));
    expect(session.onGatewayStateChange).toHaveBeenCalledWith(signedOut);
    expect(screen.queryByRole('dialog', { name: '登录后继续创作' })).not.toBeInTheDocument();
    fireEvent.click(selector);
    const list = screen.getByRole('listbox', { name: '翻译模型' });
    expect(within(list).getByRole('option', { name: '本机 Codex' })).toBeInTheDocument();
    expect(await within(list).findByRole('option', { name: 'Text One' })).toBeInTheDocument();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(within(list).getByRole('option', { name: '本机 Codex' }));
    session.updateGateway(signedOut);
    fireEvent.click(screen.getByRole('button', { name: '开始翻译' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(screen.queryByRole('dialog', { name: '登录后继续创作' })).not.toBeInTheDocument();
  });

  it('lists local and public translation models, then validates a sign-in selection without starting a task', async () => {
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    const requested = { id: 'vendor/text', name: 'Text One', vendor: 'Vendor', modality: 'text' as const, capabilities: ['chat', 'responses'], price: { version: 'v1', inputPerMillion: 1, outputPerMillion: 2 } };
    const available: GatewayAccountState = { ...signedOut, source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1', models: [requested] };
    const catalogService = { getTextCatalog: vi.fn(async () => ({ models: [requested] })), getState: vi.fn(async () => available) };
    const session = mount(initialJob({}, []), undefined, configuredSpeech(), signedOut, catalogService, true);
    const model = await screen.findByRole('combobox', { name: '翻译模型' });
    await waitFor(() => expect(model).toHaveValue('本机 Codex'));
    fireEvent.click(model);
    const list = screen.getByRole('listbox', { name: '翻译模型' });
    expect(within(list).queryByRole('group')).not.toBeInTheDocument();
    await waitFor(() => expect(within(list).getAllByRole('option').map(option => option.getAttribute('aria-label'))).toEqual(['本机 Codex', 'Text One']));
    expect(within(list).getByRole('option', { name: 'Text One' })).toHaveTextContent('积分');
    fireEvent.click(within(list).getByRole('option', { name: 'Text One' }));
    expect(screen.getByRole('dialog', { name: '登录后继续创作' })).toBeInTheDocument();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    session.updateGateway(available);
    await waitFor(() => expect(catalogService.getState).toHaveBeenCalledWith({ refreshModels: true }));
    await waitFor(() => expect(session.current().state.officialModels).toEqual({ text: requested.id }));
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('starts a local video translation without requiring gateway sign-in', async () => {
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    const session = mount(initialJob({}, []), undefined, configuredSpeech(), signedOut, { getTextCatalog: async () => ({ models: [] }) }, true);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '翻译模型' })).toHaveValue('本机 Codex'));
    fireEvent.click(screen.getByRole('button', { name: '开始翻译' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(screen.queryByRole('dialog', { name: '登录后继续创作' })).not.toBeInTheDocument();
  });

  it.each([
    ['zh-CN', '开始翻译 · 官方服务'], ['zh-TW', '開始翻譯 · 官方服務'],
    ['en-US', 'Start translation · Official service'], ['fr-FR', 'Commencer la traduction · Service officiel']
  ] as const)('confirms the official account in the first start after sign-in (%s)', async (language, label) => {
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    const session = mount(initialJob({}, []), undefined, configuredSpeech(), signedOut, undefined, true, language);
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
    session.updateGateway({
      ...signedOut, source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'official-account', email: 'test@example.test', verified: true }, bindingVersion: '1',
      models: [{ id: 'vendor/text', modality: 'text', capabilities: ['chat', 'responses'] }]
    });
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toEqual([
      { action: 'run-stage', expectedRevision: expect.any(Number), input: { stageId: 'subtitle', workflow: true, officialAccountId: 'official-account' } }
    ]));
  });

  it('offers model settings when the selected local Codex runtime is unavailable', async () => {
    const services = configuredSpeech();
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    mount(initialJob({}, []), undefined, services, signedOut, { getTextCatalog: async () => ({ models: [] }) }, true);
    await waitFor(() => expect(services.getCodexModelStatus).toHaveBeenCalled());
    const model = screen.getByRole('combobox', { name: '翻译模型' });
    expect(model).toHaveValue('选择模型');
    fireEvent.click(model);
    fireEvent.click(screen.getByRole('option', { name: '本机 Codex' }));
    expect(await screen.findByRole('dialog', { name: '翻译模型设置' })).toBeInTheDocument();
  });

  it('refreshes local model availability after closing model settings', async () => {
    const services = configuredSpeech();
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    mount(initialJob({}, []), undefined, services, signedOut, { getTextCatalog: async () => ({ models: [] }) }, true);
    const model = screen.getByRole('combobox', { name: '翻译模型' });
    await waitFor(() => expect(model).toHaveValue('选择模型'));
    fireEvent.click(model);
    fireEvent.click(screen.getByRole('option', { name: '本机 Codex' }));
    const dialog = await screen.findByRole('dialog', { name: '翻译模型设置' });
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'chatgpt', apiKeyConfigured: false, baseUrl: '', model: '' });
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭模型设置' }));
    await waitFor(() => expect(model).toHaveValue('本机 Codex'));
  });

  it('loads the public text catalog on model open and retries silently on the next open', async () => {
    const model = { id: 'vendor/text', name: 'Text One', vendor: 'Vendor', modality: 'text' as const, capabilities: ['chat', 'responses'] };
    const getTextCatalog = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ models: [model] });
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    mount(initialJob({}, []), undefined, configuredSpeech(), signedOut, { getTextCatalog }, true);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '翻译模型' })).toHaveValue('本机 Codex'));
    expect(getTextCatalog).not.toHaveBeenCalled();
    const selector = screen.getByRole('combobox', { name: '翻译模型' });
    fireEvent.click(selector);
    await waitFor(() => expect(getTextCatalog).toHaveBeenCalledOnce());
    expect(screen.getByRole('option', { name: '本机 Codex' })).toBeInTheDocument();
    expect(screen.queryByText('模型列表加载失败，请重试。')).not.toBeInTheDocument();
    fireEvent.keyDown(selector, { key: 'Escape' });
    fireEvent.click(selector);
    expect(await screen.findByRole('option', { name: 'Text One' })).toBeInTheDocument();
    expect(getTextCatalog).toHaveBeenCalledTimes(2);
  });

  it('preserves an explicit model selection made while the login catalog is refreshing', async () => {
    const requested = { id: 'vendor/requested', name: 'Requested', modality: 'text' as const, capabilities: ['chat', 'responses'] };
    const alternative = { ...requested, id: 'vendor/alternative', name: 'Alternative' };
    const signedIn: GatewayAccountState = { ...manual, source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1', models: [requested, alternative] };
    let resolve!: (state: GatewayAccountState) => void;
    const getState = vi.fn(() => new Promise<GatewayAccountState>(done => { resolve = done; }));
    const session = mount(initialJob({}, []), undefined, configuredSpeech(), manual,
      { getTextCatalog: async () => ({ models: [requested] }), getState }, true);
    const selector = screen.getByRole('combobox', { name: '翻译模型' });
    fireEvent.click(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'Requested' }));
    session.updateGateway(signedIn);
    await waitFor(() => expect(getState).toHaveBeenCalled());
    fireEvent.click(selector);
    fireEvent.click(screen.getByRole('option', { name: 'Alternative' }));
    expect(session.draft().officialModels).toEqual({ text: alternative.id });
    await act(async () => resolve(signedIn));
    expect(session.draft().officialModels).toEqual({ text: alternative.id });
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('switches to the account recommendation when a requested public model is unavailable', async () => {
    const signedOut: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    const requested = { id: 'vendor/requested', name: 'Requested', vendor: 'Vendor', modality: 'text' as const, capabilities: ['chat', 'responses'] };
    const replacement = { id: 'vendor/recommended', name: 'Recommended', vendor: 'Vendor', modality: 'text' as const, capabilities: ['chat', 'responses'], recommended: true };
    const alternative = { id: 'vendor/alternative', name: 'Alternative', vendor: 'Vendor', modality: 'text' as const, capabilities: ['chat', 'responses'] };
    const signedIn: GatewayAccountState = { ...signedOut, source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1', models: [replacement, alternative], recommendedModels: { text: replacement.id } };
    const catalogService = { getTextCatalog: vi.fn(async () => ({ models: [requested] })), getState: vi.fn(async () => signedIn) };
    const session = mount(initialJob({}, []), undefined, configuredSpeech(), signedOut, catalogService, true);
    fireEvent.click(await screen.findByRole('combobox', { name: '翻译模型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Requested' }));
    session.updateGateway(signedIn);
    await waitFor(() => expect(session.current().state.officialModels).toEqual({ text: replacement.id }));
    expect(screen.getByRole('status', { name: '翻译模型' })).toHaveTextContent('所选模型当前账户不可用，已切换为可用的翻译模型。');
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(screen.getByRole('combobox', { name: '翻译模型' }));
    fireEvent.click(screen.getByRole('option', { name: 'Alternative' }));
    expect(session.draft().officialModels).toEqual({ text: alternative.id });
    await act(async () => session.flush());
    expect(session.current().state.officialModels).toEqual({ text: alternative.id });
    expect(screen.queryByRole('status', { name: '翻译模型' })).not.toBeInTheDocument();
  });

  it('disables official model selection until the signed-in account is ready', async () => {
    const activating: GatewayAccountState = { source: 'gateway', authState: 'signed_in', activationState: 'loading',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: null, activationError: null,
      models: [{ id: 'vendor/text', modality: 'text', capabilities: ['chat', 'responses'] }] };
    mount(initialJob({}, []), undefined, configuredSpeech(), activating, undefined, true);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '翻译模型' })).toBeDisabled());
  });

  it.each(['text', 'transcription'] as const)('requires confirmation before regenerating a result with a different %s model', async modality => {
    const gateway: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1', activationError: null,
      selectedModels: { text: 'text-old', transcription: 'transcription-old' },
      models: (['text', 'transcription'] as const).flatMap(kind => ['old', 'new'].map(suffix => ({
        id: `${kind}-${suffix}`, modality: kind, catalogSchema: 2,
        capabilities: kind === 'text' ? ['responses', 'chat'] : ['subtitle_timestamps']
      })))
    };
    const session = mount(initialJob({ officialModels: { ...gateway.selectedModels } }), undefined, configuredSpeech(), gateway);
    const originalSnapshots = JSON.stringify(session.current().state.resultSnapshots);
    fireEvent.click(screen.getByRole('button', { name: '任务设置' }));
    const panel = screen.getByRole('complementary', { name: '任务设置' });
    expect(within(panel).queryByRole('button', { name: '重新翻译字幕' })).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('combobox', { name: modality === 'text' ? '翻译模型' : '语音识别模型' }));
    fireEvent.click(screen.getByRole('option', { name: `${modality}-new` }));
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(within(panel).getByRole('button', { name: '重新翻译字幕' }));
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(within(panel).getByRole('button', { name: '确认重新翻译字幕' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(stageCalls(session.applyAction)[0]!.input).toEqual({ stageId: 'subtitle', workflow: true, baseResultVersion: 1,
      ...(modality === 'text' ? { inputResultVersion: 1 } : {}) });
    expect(session.current().state.officialModels).toEqual({ ...gateway.selectedModels, [modality]: `${modality}-new` });
    expect(gateway.selectedModels).toEqual({ text: 'text-old', transcription: 'transcription-old' });
    expect(JSON.stringify(session.current().state.resultSnapshots)).toBe(originalSnapshots);
  });

  it.each([false, true])('keeps a legacy result read-only while browsing (catalog arrives late: %s)', async late => {
    vi.useFakeTimers();
    const gateway: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1', activationError: null,
      selectedModels: { text: 'text-default', speech: 'speech-default' }, models: [
        { id: 'text-default', modality: 'text', capabilities: ['responses', 'chat'] },
        { id: 'speech-default', modality: 'speech', capabilities: [] }
      ]
    };
    const initial = initialJob({ resultTab: 'video' });
    const session = mount(initial, undefined, configuredSpeech(), late ? null : gateway);
    fireEvent.click(screen.getByRole('button', { name: '任务设置' }));
    if (late) session.updateGateway(gateway);
    expect(screen.queryByRole('button', { name: '重新翻译字幕' })).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(800));
    fireEvent.click(screen.getByRole('button', { name: '产出文件' }));
    await act(() => vi.advanceTimersByTimeAsync(800));
    session.unmount();
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(session.applyAction).not.toHaveBeenCalled();
    expect(session.current()).toBe(initial);
  });

  it('saves an explicit style edit but not the following view change', async () => {
    vi.useFakeTimers();
    const session = mount();
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(session.applyAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: '电影感' }));
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(session.current().state).toMatchObject({ subtitleStyle: { fontPreset: 'serif' }, __creatorUserEdited: true });
    expect(session.applyAction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '产出文件' }));
    await act(() => vi.advanceTimersByTimeAsync(800));
    session.unmount();
    expect(session.applyAction).toHaveBeenCalledTimes(1);
  });

  it('lets the user explicitly choose a translation model when the global default is unavailable', async () => {
    const gateway: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1', activationError: null,
      selectedModels: { speech: 'grok-tts' }, models: [
        { id: 'grok-4.7', modality: 'text', capabilities: ['responses', 'chat'], status: 'temporarily_unavailable' },
        { id: 'oc_b093cbfcc00519d1', name: 'deepseek-v4-pro', catalogSchema: 2, modality: 'text', capabilities: ['responses', 'chat'], status: 'ready' },
        { id: 'grok-tts', modality: 'speech', capabilities: [], voices: ['alloy'] }
      ]
    };
    const session = mount(initialJob({ currentStep: 1 }, []), undefined, configuredSpeech(), gateway);
    const model = screen.getByRole('combobox', { name: '翻译模型' });
    expect(model).toHaveValue('选择模型');
    expect(screen.getByText('请选择可用的翻译模型后开始。')).toBeVisible();
    await waitFor(() => expect(session.current().state.officialModels).toEqual({ speech: 'grok-tts' }));
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(model);
    expect(screen.getByRole('option', { name: /grok-4.7/ })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('option', { name: 'deepseek-v4-pro' }));
    await waitFor(() => expect(session.current().state.officialModels).toEqual({ speech: 'grok-tts', text: 'oc_b093cbfcc00519d1' }));
    expect(model).toHaveValue('deepseek-v4-pro');
    expect(screen.queryByText('请选择可用的翻译模型后开始。')).not.toBeInTheDocument();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(within(screen.getByRole('region', { name: '视频翻译操作区' })).getByRole('button', { name: '开始翻译 · 官方服务' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(session.current().state.officialModels).toEqual({ speech: 'grok-tts', text: 'oc_b093cbfcc00519d1' });
    expect(gateway.selectedModels).toEqual({ speech: 'grok-tts' });
  });

  it('shows the saved task LLM and retains it across a reload instead of adopting the account default', async () => {
    const gateway: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'account', email: 'test@example.test', verified: true }, bindingVersion: '1', activationError: null,
      selectedModels: { text: 'global-model' }, models: [
        { id: 'global-model', modality: 'text', capabilities: ['responses', 'chat'] },
        { id: 'oc_b093cbfcc00519d1', name: 'deepseek-v4-pro', catalogSchema: 2, modality: 'text', capabilities: ['responses', 'chat'] }
      ]
    };
    const first = mount(initialJob({ currentStep: 1, officialModels: { text: 'oc_b093cbfcc00519d1' } }, []), undefined, configuredSpeech(), gateway);
    expect(screen.getByRole('combobox', { name: '翻译模型' })).toHaveValue('deepseek-v4-pro');
    await act(async () => { fireEvent(window, new Event('focus')); });
    expect(first.current().state.officialModels).toEqual({ text: 'oc_b093cbfcc00519d1' });
    const saved = first.current();
    first.unmount();
    const second = mount(saved, undefined, configuredSpeech(), gateway);
    expect(screen.getByRole('combobox', { name: '翻译模型' })).toHaveValue('deepseek-v4-pro');
    expect(stageCalls(second.applyAction)).toHaveLength(0);
  });

  it('shows immediate submission feedback and prevents repeated composition requests', async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const session = mount(initialJob(), action => action === 'run-stage' ? pending : Promise.resolve());
    fireEvent.click(screen.getByRole('button', { name: '合成视频' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    const bar = screen.getByRole('region', { name: '当前任务进度' });
    expect(bar).toHaveTextContent('正在启动任务');
    expect(within(bar).getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByRole('button', { name: '正在启动任务' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '正在启动任务' }));
    expect(stageCalls(session.applyAction)).toHaveLength(1);
    await act(async () => finish());
  });

  it('shows recovered dubbing progress without opening an Agent details panel', async () => {
    const initial = initialJob({ composeVideo: true, dubbing: true });
    initial.status = 'running';
    initial.stages = [{ id: 'running_tts', jobId: initial.id, stageId: 'tts', executor: 'test', status: 'running', dispatchStatus: 'claimed',
      claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null, scopeKey: null, inputFingerprint: null,
      progress: { workflow: true, baseResultVersion: 1, inputResultVersion: 1, phase: 'generating_voice', percent: 29, completed: 12, total: 41 },
      errorCode: null, errorMessage: null, startedAt: initial.createdAt, finishedAt: null },
    { id: 'running_source', jobId: initial.id, stageId: 'preview-source-video', executor: 'download', status: 'running', dispatchStatus: 'claimed',
      claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null, scopeKey: null, inputFingerprint: null,
      progress: { backgroundSourceDownload: true, previewSourceUrl: initial.state.sourceUrl!, phase: 'downloading', percent: 50,
        downloadedBytes: 50, totalBytes: 100 },
      errorCode: null, errorMessage: null, startedAt: initial.createdAt, finishedAt: null }];
    const session = mount(initial);
    const bar = screen.getByRole('region', { name: '当前任务进度' });
    expect(bar).toHaveTextContent('正在把字幕转成语音，接下来会让配音和字幕对齐。');
    expect(bar).not.toHaveTextContent(/12\s*\/\s*41/);
    expect(bar).toHaveTextContent('V2');
    expect(within(bar).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '14');
    expect(screen.getByRole('progressbar', { name: '原视频下载进度' })).toHaveAttribute('aria-valuenow', '50');
    await act(async () => session.push({ ...initial, revision: 2, stages: [initial.stages[0]!, {
      ...initial.stages[1]!, progress: { ...initial.stages[1]!.progress, percent: 75, downloadedBytes: 75 }
    }] }));
    expect(within(bar).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '14');
    expect(screen.getByRole('progressbar', { name: '原视频下载进度' })).toHaveAttribute('aria-valuenow', '75');
    expect(screen.getByRole('button', { name: 'AI 助手' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(bar).queryByRole('button', { name: '查看详情' })).not.toBeInTheDocument();
    expect(screen.queryByRole('log', { name: '协作时间线' })).not.toBeInTheDocument();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it.each([
    ['zh-CN', '视频翻译进度', '当前任务进度', '正在生成配音', '已完成', '正在对齐配音和字幕', '配音已就绪', '配音已可预览或下载'],
    ['en-US', 'Video translation steps', 'Current task progress', 'Generating dubbing', 'Completed', 'Aligning dubbing with subtitles', 'Dubbing is ready', 'Dubbing is ready to preview or download'],
    ['sv-SE', 'Steg för videoöversättning', 'Aktuellt uppgiftsförlopp', 'Skapar dubbning', 'Slutfört', 'Synkar dubbningen med undertexterna', 'Dubbningen är klar', 'Dubbningen kan förhandslyssnas eller laddas ned']
  ] as const)('shows %s dubbing progress and waits for composition review', async (language, stepsLabel, progressLabel, generating, completed, aligning, ready, preview) => {
    const initial = initialJob({ compositionReview: true, composeVideo: true, dubbing: true });
    initial.status = 'running';
    const tts = { id: 'review_tts', jobId: initial.id, stageId: 'tts', executor: 'test', status: 'running' as const, dispatchStatus: 'claimed' as const,
      claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null, scopeKey: null, inputFingerprint: null,
      progress: { workflow: true, baseResultVersion: 1, phase: 'generating_voice', percent: 48, completed: 4, total: 11 },
      errorCode: null, errorMessage: null, startedAt: initial.createdAt, finishedAt: null };
    initial.stages = [tts];
    const session = mount(initial, undefined, configuredSpeech(), undefined, undefined, false, language);
    const steps = screen.getByRole('list', { name: stepsLabel });
    const bar = screen.getByRole('region', { name: progressLabel });
    const track = within(bar).getByRole('progressbar');
    expect(within(bar).getByRole('status')).toHaveTextContent(generating);
    expect(bar).toHaveTextContent(`${completed} 4 / 11`);
    expect(track).toHaveAttribute('aria-valuenow', '48');
    expect(within(bar).queryByRole('list')).not.toBeInTheDocument();
    const [, , translation, dubbing, compose] = within(steps).getAllByRole('listitem');
    expect(translation).toHaveAttribute('data-state', 'completed');
    expect(dubbing).toHaveAttribute('aria-current', 'step');
    expect(compose).toHaveAttribute('data-state', 'pending');

    await act(async () => session.push({ ...initial, revision: 2, stages: [{
      ...tts, progress: { ...tts.progress, percent: 90, completed: 11 }
    }] }));
    expect(bar).toHaveTextContent(`${completed} 11 / 11`);
    expect(track).toHaveAttribute('aria-valuenow', '90');
    expect(dubbing).toHaveAttribute('aria-current', 'step');

    await act(async () => session.push({ ...initial, revision: 3, stages: [{
      ...tts, progress: { ...tts.progress, phase: 'fitting_voice', percent: 91, completed: 11 }
    }] }));
    expect(within(bar).getByRole('status')).toHaveTextContent(aligning);
    expect(bar).not.toHaveTextContent('11 / 11');
    expect(track).toHaveAttribute('aria-valuenow', '91');
    expect(compose).toHaveAttribute('data-state', 'pending');

    await act(async () => session.push({ ...initial, revision: 4, status: 'completed', stages: [{
      ...tts, status: 'succeeded', progress: { ...tts.progress, phase: 'completed', percent: 100, completed: 11 }
    }] }));
    expect(within(bar).getByRole('status')).toHaveTextContent(ready);
    expect(bar).toHaveTextContent(preview);
    expect(dubbing).toHaveAttribute('data-state', 'completed');
    expect(compose).toHaveAttribute('data-state', 'pending');
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it.each(['running', 'failed'] as const)('shows the appropriate pre-result view when the task is %s', status => {
    const initial = initialJob({}, []);
    initial.status = status;
    initial.stages = [{ id: 'current_subtitle', jobId: initial.id, stageId: 'subtitle', executor: 'test', status, dispatchStatus: 'claimed',
      claimOwner: null, claimExpiresAt: null, attempt: 1, idempotencyKey: null, scopeKey: null, inputFingerprint: null,
      progress: { workflow: true, phase: 'downloading', percent: 60 },
      errorCode: status === 'failed' ? 'creator_stage_failed' : null,
      errorMessage: status === 'failed' ? 'Download failed' : null,
      startedAt: initial.createdAt, finishedAt: status === 'failed' ? initial.updatedAt : null }];
    const session = mount(initial);
    expect(screen.queryByRole('button', { name: 'AI 助手' })).not.toBeInTheDocument();
    if (status === 'failed') {
      expect(screen.getByText('翻译任务失败', { selector: '.creator-collaboration-context strong' })).toBeVisible();
      expect(screen.queryByRole('button', { name: '查看任务诊断' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: '视频翻译项目产出' })).not.toBeInTheDocument();
      expect(screen.queryByRole('navigation', { name: '翻译流程' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '开始翻译' })).not.toBeInTheDocument();
      expect(screen.getByRole('log', { name: '协作时间线' })).toBeInTheDocument();
    } else {
      expect(within(screen.getByRole('region', { name: '当前任务进度' })).queryByRole('button', { name: '查看详情' })).not.toBeInTheDocument();
      expect(screen.queryByRole('log', { name: '协作时间线' })).not.toBeInTheDocument();
    }
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('offers an official start when the saved subtitle attempt was blocked before execution', async () => {
    const initial = initialJob({}, []);
    initial.status = 'failed';
    initial.stages = [{ id: 'blocked_subtitle', jobId: initial.id, stageId: 'subtitle', executor: 'krillinai',
      status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
      idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: { workflow: true },
      errorCode: 'task_source_mismatch', errorMessage: null, startedAt: null, finishedAt: initial.updatedAt }];
    const session = mount(initial, undefined, configuredSpeech(), {
      source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'official-account', email: 'test@example.test', verified: true }, bindingVersion: '1',
      models: [{ id: 'vendor/text', modality: 'text', capabilities: ['chat', 'responses'] }], activationError: null
    }, undefined, true);
    fireEvent.click(screen.getByRole('button', { name: '开始翻译 · 官方服务' }));
    await waitFor(() => expect(stageCalls(session.applyAction)[0]?.input).toEqual({
      stageId: 'subtitle', workflow: true, officialAccountId: 'official-account'
    }));
  });

  it.each([
    ['audio_transcription_pending', '查询状态'],
    ['audio_transcription_submission_unconfirmed', '重试失败分片']
  ] as const)('continues the original subtitle stage for %s', async (errorCode, action) => {
    const initial = initialJob({ currentStage: 'subtitle', currentStep: 1, workspacePhase: 'result' }, []);
    initial.status = 'failed';
    initial.stages = [{ id: 'failed_transcription', jobId: initial.id, stageId: 'subtitle', executor: 'krillinai',
      status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
      idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: { workflow: true },
      errorCode, errorMessage: null, startedAt: initial.createdAt, finishedAt: initial.updatedAt }];
    const session = mount(initial);
    const failure = screen.getByRole('region', { name: '视频翻译 操作区' });
    fireEvent.click(await within(failure).findByRole('button', { name: action }));
    await waitFor(() => expect(stageCalls(session.applyAction)[0]?.input).toMatchObject({
      stageId: 'subtitle', resumedFromStageRunId: 'failed_transcription', workflow: true
    }));
  });

  it('keeps a failed subtitle task visible while a later source preview runs', async () => {
    const initial = initialJob({ currentStage: 'preview-source-video', currentStep: 1, workspacePhase: 'result' }, []);
    initial.status = 'failed';
    const failedSubtitle = {
      id: 'failed_subtitle', jobId: initial.id, stageId: 'subtitle', executor: 'krillinai', status: 'failed' as const,
      dispatchStatus: 'finished' as const, claimOwner: null, claimExpiresAt: null, attempt: 1,
      idempotencyKey: null, scopeKey: null, inputFingerprint: null,
      progress: { workflow: true, phase: 'reading_platform_captions', percent: 5 },
      errorCode: 'platform_caption_access_failed', errorMessage: 'YouTube sign-in required',
      startedAt: initial.createdAt, finishedAt: initial.updatedAt
    };
    const preview = {
      ...failedSubtitle, id: 'running_preview', stageId: 'preview-source-video', executor: 'download',
      status: 'running' as const, dispatchStatus: 'claimed' as const,
      progress: { previewSourceUrl: initial.state.sourceUrl!, phase: 'downloading', percent: 7 },
      errorCode: null, errorMessage: null, finishedAt: null
    };
    initial.stages = [failedSubtitle, preview];
    const session = mount(initial);
    const failure = screen.getByRole('region', { name: '视频翻译 操作区' });
    expect(screen.getByText('翻译任务失败', { selector: '.creator-collaboration-context strong' })).toBeVisible();
    expect(failure).not.toHaveTextContent('原视频预览准备失败');
    expect(within(failure).getByRole('progressbar', { name: '原视频下载进度' })).toHaveAttribute('aria-valuenow', '7');
    expect(await within(failure).findByRole('button', { name: '重试当前阶段' })).toBeDisabled();

    await act(async () => session.push({ ...initial, revision: 2, stages: [failedSubtitle,
      { ...preview, status: 'failed', dispatchStatus: 'finished', finishedAt: initial.updatedAt }] }));
    const retry = within(failure).getByRole('button', { name: '重试当前阶段' });
    expect(retry).toBeEnabled();
    fireEvent.click(retry);
    await waitFor(() => expect(stageCalls(session.applyAction)[0]?.input.stageId).toBe('subtitle'));
  });

  it('uses current global speech settings for first dubbing despite saved task defaults, including immediate output', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    response.config.tts.provider = 'aliyun';
    response.config.tts.aliyun.apiKey = 'configured';
    response.config.tts.aliyun.model = 'qwen3-tts-flash';
    response.config.tts.aliyun.defaultVoiceId = 'Cherry';
    response.configuredCredentials = ['tts.aliyun.apiKey'];
    const initial = initialJob({ ttsProvider: 'openai', ttsModel: 'gpt-4o-mini-tts', voiceCode: 'marin', voiceName: 'Marin' });
    const originalSnapshots = JSON.stringify(initial.state.resultSnapshots);
    const session = mount(initial, undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    fireEvent.click(screen.getByRole('button', { name: '配音并合成视频' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(session.current().state).toMatchObject({ ttsProvider: 'aliyun', ttsModel: 'qwen3-tts-flash', voiceCode: 'Cherry' });
    expect(screen.getByText('阿里云百炼')).toBeVisible();
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'Cherry');
    expect(JSON.stringify(session.current().state.resultSnapshots)).toBe(originalSnapshots);
    expect(services.getTtsVoices).toHaveBeenLastCalledWith('aliyun', 'qwen3-tts-flash');
  });

  it('preserves generated speech settings on focus until explicitly adopting current settings', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    response.config.tts.provider = 'aliyun';
    response.config.tts.aliyun.apiKey = 'configured';
    response.config.tts.aliyun.defaultVoiceId = 'Cherry';
    response.configuredCredentials.push('tts.aliyun.apiKey');
    const voice: CreatorArtifact = { ...subtitle('voice_1'), kind: 'dubbed_audio', path: '/tmp/voice.mp3', metadata: { resultVersion: 1 } };
    const initial = initialJob({ dubbing: true, ttsProvider: 'openai', ttsModel: 'tts-1-hd', voiceCode: 'echo', voiceName: 'Echo' }, [subtitle(), voice]);
    const snapshots = initial.state.resultSnapshots as Array<Record<string, CreatorJson>>;
    (snapshots[0]!.artifactRefs as Record<string, CreatorJson>).dubbed_audio = [voice.id];
    const originalSnapshots = JSON.stringify(snapshots);
    const session = mount(initial, undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'echo'));
    await act(async () => { fireEvent(window, new Event('focus')); });
    expect(screen.getByText('OpenAI TTS')).toBeVisible();
    expect(screen.getByText('tts-1-hd')).toBeVisible();
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'echo');
    fireEvent.click(screen.getByRole('button', { name: '使用当前设置' }));
    await waitFor(() => expect(screen.getByText('阿里云百炼')).toBeVisible());
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'Cherry');
    fireEvent.click(screen.getByRole('button', { name: '重新配音并合成视频' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(stageCalls(session.applyAction)[0]!.input.stageId).toBe('tts');
    expect(session.current().state).toMatchObject({ ttsProvider: 'aliyun', voiceCode: 'Cherry' });
    expect(JSON.stringify(session.current().state.resultSnapshots)).toBe(originalSnapshots);
  });

  it('keeps task voice choices on ordinary focus and refreshes changed global model and voice together', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    const session = mount(initialJob({ dubbing: true }), undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    const picker = screen.getByRole('combobox', { name: '配音音色' });
    await waitFor(() => expect(picker).toBeEnabled());
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole('option', { name: /Echo/ }));
    await waitFor(() => expect(session.current().state.voiceCode).toBe('echo'));
    await act(async () => { fireEvent(window, new Event('focus')); });
    expect(picker).toHaveAttribute('data-value', 'echo');
    response.config.tts.openai.model = 'tts-1-hd';
    response.config.tts.openai.defaultVoiceId = 'alloy';
    await act(async () => { fireEvent(window, new Event('focus')); });
    await waitFor(() => expect(picker).toHaveAttribute('data-value', 'alloy'));
    expect(screen.getByText('tts-1-hd')).toBeVisible();
    response.config.tts.provider = 'aliyun';
    response.config.tts.aliyun.apiKey = 'configured';
    response.config.tts.aliyun.defaultVoiceId = 'Serena';
    await act(async () => { fireEvent(window, new Event('focus')); });
    await waitFor(() => expect(picker).toHaveAttribute('data-value', 'Serena'));
    expect(screen.getByText('阿里云百炼')).toBeVisible();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('preserves a manually selected task voice after reopening and resets it when adopting current settings', async () => {
    const services = configuredSpeech();
    const first = mount(initialJob({ dubbing: true }), undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    const picker = screen.getByRole('combobox', { name: '配音音色' });
    await waitFor(() => expect(picker).toBeEnabled());
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole('option', { name: /Echo/ }));
    await waitFor(() => expect(first.current().state.voiceCode).toBe('echo'));
    const saved = first.current();
    first.unmount();
    const reopened = mount(saved, undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    await act(async () => { fireEvent(window, new Event('focus')); });
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'echo');
    fireEvent.click(screen.getByRole('button', { name: '使用当前设置' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'alloy'));
    await waitFor(() => expect(reopened.current().state.ttsVoiceSelection).toBeNull());
    expect(stageCalls(reopened.applyAction)).toHaveLength(0);
  });

  it('ignores an older focus response and clears the previous provider voice when switching to Edge TTS', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    const session = mount(initialJob({ dubbing: true }), undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'alloy'));
    let finish!: (value: typeof response) => void;
    const pending = new Promise<typeof response>(resolve => { finish = resolve; });
    services.getConfig.mockImplementation(() => pending);
    await act(async () => { fireEvent(window, new Event('focus')); });
    const updated = structuredClone(response);
    updated.config.tts.provider = 'edge-tts';
    services.getConfig.mockResolvedValue(updated);
    await act(async () => { fireEvent(window, new Event('focus')); });
    await waitFor(() => expect(screen.getByText('Edge TTS')).toBeVisible());
    await act(async () => { finish(response); });
    expect(screen.getByText('Edge TTS')).toBeVisible();
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', '');
    expect(session.draft()).toMatchObject({ ttsProvider: 'edge-tts', ttsModel: '', voiceCode: '' });
    expect(session.applyAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '使用当前设置' }));
    await waitFor(() => expect(session.current().state).toMatchObject({ ttsProvider: 'edge-tts', ttsModel: '', voiceCode: '' }));
  });

  it('restores historical model and voice when switching back from a subtitle-only version', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    response.config.tts.provider = 'aliyun';
    response.config.tts.aliyun.defaultVoiceId = 'Cherry';
    const voice: CreatorArtifact = { ...subtitle('voice_1'), kind: 'dubbed_audio', metadata: { resultVersion: 1 } };
    const second = { ...subtitle('subtitle_2', 'Second version'), version: 2, metadata: { ...subtitle().metadata, resultVersion: 2 } };
    const initial = initialJob({ dubbing: true, ttsProvider: 'openai', ttsModel: 'tts-1-hd', voiceCode: 'echo', voiceName: 'Echo' }, [subtitle(), voice, second]);
    const snapshots = initial.state.resultSnapshots as Array<Record<string, CreatorJson>>;
    (snapshots[0]!.artifactRefs as Record<string, CreatorJson>).dubbed_audio = [voice.id];
    snapshots.push({ version: 2, action: 'run-stage', stageId: 'subtitle', createdAt: initial.createdAt, description: 'Second version',
      artifactRefs: { target_subtitle: [second.id] }, changedArtifactIds: [second.id], staleArtifactIds: [], state: { ...initial.state, resultSnapshots: [], resultVersion: 2 } });
    const original = JSON.stringify(snapshots);
    const session = mount(initial, undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    await waitFor(() => expect(screen.getByText('tts-1-hd')).toBeVisible());
    fireEvent.click(screen.getByRole('button', { name: '历史版本' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /项目 V2/ }));
    await waitFor(() => expect(screen.getByText('阿里云百炼')).toBeVisible());
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'Cherry');
    fireEvent.click(screen.getByRole('button', { name: '历史版本' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /项目 V1/ }));
    await waitFor(() => expect(screen.getByText('tts-1-hd')).toBeVisible());
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'echo');
    expect(JSON.stringify(session.current().state.resultSnapshots)).toBe(original);
  });

  it('does not refresh speech settings while composition is being submitted', async () => {
    const services = configuredSpeech();
    const response = await services.getConfig();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const session = mount(initialJob({ dubbing: true }), async action => { if (action === 'run-stage') await pending; }, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'alloy'));
    fireEvent.click(screen.getByRole('button', { name: '配音并合成视频' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    response.config.tts.provider = 'aliyun';
    await act(async () => { fireEvent(window, new Event('focus')); });
    expect(screen.getByText('OpenAI TTS')).toBeVisible();
    expect(screen.getByRole('combobox', { name: '配音音色' })).toHaveAttribute('data-value', 'alloy');
    await act(async () => { finish(); });
    expect(session.current().state.ttsProvider).toBe('openai');
  });

  it('downloads by default and persists the explicit opt-out before starting subtitles', async () => {
    const session = mount(initialJob({ currentStep: 1 }, []));
    const toggle = screen.getByRole('switch', { name: '暂不下载原视频' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(await within(screen.getByRole('region', { name: '视频翻译操作区' })).findByRole('button', { name: '开始翻译' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(session.current().state.skipVideoDownload).toBe(true);
    expect(stageCalls(session.applyAction)[0]!.input.stageId).toBe('subtitle');
  });

  it.each([42, null])('shows inline download progress (%s) while saving subtitle edits and allowing style changes', async percent => {
    const initial = initialJob();
    initial.stages = [{ id: 'source_download', jobId: initial.id, stageId: 'preview-source-video', executor: 'download',
      status: 'running', dispatchStatus: 'claimed', claimOwner: 'scheduler', claimExpiresAt: null, attempt: 1,
      idempotencyKey: null, scopeKey: null, inputFingerprint: null, errorCode: null, errorMessage: null,
      startedAt: initial.createdAt, finishedAt: null,
      progress: { backgroundSourceDownload: true, previewSourceUrl: initial.state.sourceUrl!, phase: 'downloading', percent,
        downloadedBytes: 42 * 1024 ** 2, totalBytes: percent === null ? null : 100 * 1024 ** 2,
        bytesPerSecond: 2 * 1024 ** 2, remainingSeconds: 29 } }];
    const session = mount(initial);
    const preview = within(screen.getByRole('region', { name: '同步视频预览' }));
    const progress = preview.getByRole('progressbar', { name: '原视频下载进度' });
    if (percent === null) expect(progress).not.toHaveAttribute('aria-valuenow');
    else expect(progress).toHaveAttribute('aria-valuenow', '42');
    expect(preview.getByText(/42.0 MiB.*2.0 MiB\/s/)).toBeVisible();
    const editor = screen.getByRole('textbox', { name: '横屏字幕 1' });
    fireEvent.change(editor, { target: { value: 'Edited during download' } });
    await waitFor(() => expect(session.applyAction.mock.calls.some(([, request]) => request.action === 'edit-subtitle')).toBe(true));
    expect(screen.getByRole('radio', { name: '电影感' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '合成视频' })).toBeDisabled();
    await act(async () => session.push({ ...session.current(), revision: 50,
      stages: [{ ...initial.stages[0]!, status: 'failed', errorMessage: 'Network failed' }] }));
    expect(preview.getByRole('button', { name: '重试下载原视频' })).toBeEnabled();
    expect(editor).toHaveValue('Edited during download');
  });

  it.each([true, false])('preserves burn subtitles=%s when resuming dubbing after service configuration', async burnSubtitles => {
    const services = configuredSpeech();
    const response = await services.getConfig(); response.config.tts.openai.apiKey = ''; response.configuredCredentials = [];
    services.getConfig.mockResolvedValue(response);
    const first = mount(initialJob(), undefined, services);
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    if (!burnSubtitles) {
      fireEvent.click(screen.getByRole('switch', { name: '启用配音' }));
      fireEvent.click(await screen.findByRole('switch', { name: '烧录字幕' }));
      await waitFor(() => expect(first.current().state.composeVideo).toBe(false));
    }
    fireEvent.click(screen.getByRole('button', { name: '配音并合成视频' }));
    const configure = await screen.findByRole('button', { name: '去配置配音服务' });
    expect(stageCalls(first.applyAction)).toHaveLength(0);
    fireEvent.change(screen.getByRole('textbox', { name: '横屏字幕 1' }), { target: { value: 'Manual correction before setup' } });
    fireEvent.click(configure);
    await waitFor(() => expect(readTranslationContinuation()?.status).toBe('configure'));
    expect(readTranslationContinuation()).toMatchObject({ jobId: 'flow_job', version: 1, editor: { panel: 'voice' } });
    expect(window.location.hash).toContain('returnPath=');
    const saved = first.current(); first.unmount();
    saveTranslationContinuation({ ...readTranslationContinuation()!, status: 'ready' });
    const updatedServices = configuredSpeech();
    const updated = await updatedServices.getConfig();
    updated.config.tts.provider = 'aliyun';
    updated.config.tts.aliyun.apiKey = 'configured';
    updated.config.tts.aliyun.defaultVoiceId = 'Serena';
    updated.configuredCredentials = ['tts.aliyun.apiKey'];
    const returned = mount(saved, undefined, updatedServices);
    await waitFor(() => expect(stageCalls(returned.applyAction)).toHaveLength(1));
    expect(stageCalls(returned.applyAction)[0]!.input).toMatchObject({ stageId: 'tts', workflow: true, inputResultVersion: 1 });
    expect(returned.current().state).toMatchObject({ composeVideo: burnSubtitles, dubbing: true, ttsProvider: 'aliyun', voiceCode: 'Serena' });
    expect(screen.getByRole('textbox', { name: '横屏字幕 1' })).toHaveValue('Manual correction before setup');
    expect(screen.getByRole('complementary', { name: '配音' })).toBeVisible();
    expect(readTranslationContinuation()).toBeUndefined();
  });

  it('migrates old final-step drafts to language selection and starts with subtitles only', async () => {
    const session = mount(initialJob({ currentStep: 3, furthestStep: 3, composeVideo: true, dubbing: true }, []));
    const workspace = within(screen.getByRole('region', { name: '视频翻译操作区' }));
    expect(workspace.getByRole('navigation', { name: '翻译流程' }).querySelectorAll('li')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: '设置翻译语言' })).toBeVisible();
    expect(screen.queryByRole('switch', { name: '合成字幕视频' })).not.toBeInTheDocument();
    fireEvent.click(await workspace.findByRole('button', { name: '开始翻译' }));
    await waitFor(() => expect(stageCalls(session.applyAction), document.body.textContent ?? '').toHaveLength(1));
    expect(session.current().state).toMatchObject({ composeVideo: false, dubbing: false });
    expect(stageCalls(session.applyAction)[0]!.input).toMatchObject({ stageId: 'subtitle', workflow: true });
  });

  it('opens completed subtitles with a full-width timeline and preserves settings when collapsing the sidebar', async () => {
    const session = mount();
    expect(screen.getByRole('heading', { name: '视频翻译', level: 2 })).toBeVisible();
    expect(document.querySelector('main')).toHaveAttribute('data-subtitle-immersive', 'true');
    expect(screen.getByRole('textbox', { name: '横屏字幕 1' })).toHaveValue('Hello');
    expect(screen.getByRole('button', { name: '字幕样式' })).toBeVisible();
    const panel = screen.getByRole('complementary', { name: '字幕样式' });
    expect(panel).toBeVisible();
    expect(within(panel).getByRole('button', { name: '合成视频' })).toBeVisible();
    const timeline = screen.getByRole('region', { name: '字幕时间轴' });
    expect(timeline.parentElement).toHaveClass('subtitle-editor-timeline-area');
    expect(timeline.parentElement?.parentElement).toBe(panel.parentElement);
    expect(screen.getByRole('button', { name: '收起时间轴' })).toHaveAttribute('aria-expanded', 'true');
    expect(panel.querySelector('footer')).toBeNull();
    const settingsBody = panel.querySelector('.subtitle-editor-settings-body')!;
    settingsBody.scrollTop = 120;
    fireEvent.click(screen.getByRole('button', { name: '收起设置' }));
    expect(screen.queryByRole('complementary', { name: '字幕样式' })).toBeNull();
    expect(panel).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '字幕时间轴' })).toBe(timeline);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '展开设置' })); });
    expect(screen.getByRole('complementary', { name: '字幕样式' })).toBe(panel);
    expect(settingsBody.scrollTop).toBe(120);
    expect(screen.getByRole('region', { name: '字幕时间轴' })).toBe(timeline);
    expect(screen.queryByRole('button', { name: '深度编辑' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存字幕' })).not.toBeInTheDocument();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('opens the shared Agent panel from the immersive subtitle editor', async () => {
    await act(async () => { mount(); });
    const assistant = screen.getByRole('button', { name: 'AI 助手' });
    const editor = screen.getByRole('textbox', { name: '横屏字幕 1' });
    expect(document.querySelector('.creator-collaboration-panel')).not.toBeInTheDocument();
    fireEvent.click(assistant);
    expect(screen.getByRole('button', { name: 'AI 助手' })).toBe(assistant);
    expect(screen.getByRole('textbox', { name: '横屏字幕 1' })).toBe(editor);
    expect(assistant).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('.creator-collaboration-panel')).toBeInTheDocument();
    fireEvent.click(assistant);
    expect(document.querySelector('.creator-collaboration-panel')).not.toBeInTheDocument();
  });

  it('enters the work area when subtitles arrive and leaves preview preparation optional', async () => {
    const initial = initialJob({}, []);
    initial.status = 'running';
    const session = mount(initial);
    await act(async () => { session.push({ ...initialJob(), revision: 10 }); });
    expect(document.querySelector('main')).toHaveAttribute('data-subtitle-immersive', 'true');
    expect(screen.getByRole('button', { name: '下载原视频并预览' })).toBeVisible();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('keeps subtitle-only work free of video settings', () => {
    mount(initialJob({ sourceType: 'subtitle' }));
    expect(screen.getByRole('heading', { name: '字幕翻译', level: 2 })).toBeVisible();
    expect(screen.queryByRole('button', { name: '合成视频' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '同步视频预览' })).not.toBeInTheDocument();
  });

  it('does not enable rendering when choosing a style and composes with one explicit action', async () => {
    const session = mount();
    fireEvent.click(screen.getByRole('button', { name: '字幕样式' }));
    const settings = within(screen.getByRole('complementary', { name: '字幕样式' }));
    fireEvent.click(settings.getByRole('radio', { name: '电影感' }));
    expect(session.current().state.composeVideo).toBe(false);
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(settings.getByRole('button', { name: '合成视频' }));
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    await waitFor(() => expect(stageCalls(session.applyAction), document.body.textContent ?? '').toHaveLength(1));
    expect(stageCalls(session.applyAction)[0]!.input).toMatchObject({ stageId: 'render-horizontal', workflow: true, inputResultVersion: 1 });
    expect(document.querySelector('main')).toHaveAttribute('data-subtitle-immersive', 'true');
  });

  it('generates dubbing and chains video composition in one action', async () => {
    const session = mount();
    fireEvent.click(screen.getByRole('button', { name: '配音' }));
    const settings = within(screen.getByRole('complementary', { name: '配音' }));
    fireEvent.click(settings.getByRole('switch', { name: '启用配音' }));
    expect(screen.queryByRole('switch', { name: '合成字幕视频' })).not.toBeInTheDocument();
    fireEvent.click(settings.getByRole('button', { name: '配音并合成视频' }));
    await waitFor(() => expect(stageCalls(session.applyAction), document.body.textContent ?? '').toHaveLength(1));
    expect(session.current().state).toMatchObject({ dubbing: true, composeVideo: true });
    expect(stageCalls(session.applyAction)[0]!.input).toMatchObject({ stageId: 'tts', workflow: true, inputResultVersion: 1 });
  });

  it('exposes direct add-dubbing entry points, hides empty segmented dubbing before tts, and generates dubbing in-drawer without requesting composition', async () => {
    const objectURL = vi.stubGlobal('URL', Object.assign(class extends URL {}, {
      createObjectURL: () => 'blob:source-video',
      revokeObjectURL: () => {}
    }));
    const translated = subtitle();
    const sourceVideo: CreatorArtifact = {
      ...translated,
      id: 'source_video_1',
      kind: 'source_video',
      path: '/tmp/source.mp4',
      metadata: { resultVersion: 1, fileName: 'source.mp4' }
    };
    const initial = initialJob({ compositionReview: true, dubbing: false }, [translated, sourceVideo]);
    initial.state.resultSnapshots = [{
      version: 1,
      createdAt: initial.createdAt,
      action: 'run-stage',
      stageId: 'subtitle',
      description: 'Translated subtitles',
      artifactRefs: {
        target_subtitle: [translated.id],
        source_video: [sourceVideo.id]
      },
      changedArtifactIds: [translated.id],
      staleArtifactIds: [],
      state: { ...initial.state, resultSnapshots: null }
    }];
    const dubbingService = {
      list: vi.fn(async () => ({ segments: [{ id: 'seg_1', cueIndex: 1, startMs: 0, endMs: 1000, text: 'Hello' }] })),
      open: vi.fn(),
      generate: vi.fn(),
      decide: vi.fn()
    };
    let session: ReturnType<typeof mount> | undefined;
    try {
      session = mount(
        initial,
        undefined,
        configuredSpeech(),
        undefined,
        undefined,
        false,
        'zh-CN',
        {
          dubbing: dubbingService,
          openArtifact: vi.fn(async () => new Response(new Blob(['video'], { type: 'video/mp4' })))
        }
      );
      const inspector = within(screen.getByRole('region', { name: '同步视频预览' }));
      await waitFor(() => expect(inspector.getByRole('group', { name: '音轨' })).toBeVisible());

      // Empty segmented dubbing shell must not render when translation finished without dubbing
      expect(dubbingService.list).not.toHaveBeenCalled();
      expect(screen.queryByText('分段配音')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /待处理/ })).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '横屏字幕 1' })).toHaveValue('Hello');
      expect(screen.getByRole('button', { name: '确认合成' })).toBeVisible();

      // Header exposes primary "添加配音" button directly (not buried inside "项目设置")
      const headerAddButton = inspector.getByRole('button', { name: '添加配音' });
      expect(headerAddButton).toBeVisible();
      fireEvent.click(headerAddButton);

      const drawer = document.getElementById('subtitle-review-settings')!;
      expect(drawer).not.toBeNull();
      expect(within(drawer).getByRole('switch', { name: '启用配音' })).toBeChecked();
      expect(within(drawer).getByRole('button', { name: '生成配音' })).toBeVisible();
      // Only one "生成配音" CTA on screen (no duplicate in top bar)
      expect(screen.getAllByRole('button', { name: '生成配音' })).toHaveLength(1);

      // Dismissing without generating reverts quick-enabled dubbing back to clean compose state
      fireEvent.click(within(drawer).getByRole('button', { name: '关闭设置' }));
      expect(screen.getByRole('button', { name: '确认合成' })).toBeVisible();

      // Workflow step "配音" shortcut also opens the voice drawer ready to generate
      const steps = within(screen.getByRole('list', { name: '视频翻译进度' }));
      fireEvent.click(steps.getByRole('button', { name: '配音' }));
      fireEvent.click(within(document.getElementById('subtitle-review-settings')!).getByRole('button', { name: '关闭设置' }));

      // Audio bar "配音" shortcut also opens the voice drawer and dispatches tts without composeVideo
      const audioGroup = within(inspector.getByRole('group', { name: '音轨' }));
      const audioDubbingButton = audioGroup.getByRole('button', { name: '配音' });
      expect(audioDubbingButton).toBeEnabled();
      fireEvent.click(audioDubbingButton);

      const activeDrawer = within(document.getElementById('subtitle-review-settings')!);
      expect(activeDrawer.getByRole('switch', { name: '启用配音' })).toBeChecked();
      fireEvent.click(activeDrawer.getByRole('button', { name: '生成配音' }));

      await waitFor(() => expect(stageCalls(session!.applyAction)).toHaveLength(1));
      expect(session!.current().state).toMatchObject({ dubbing: true, composeVideo: false });
      expect(stageCalls(session!.applyAction)[0]!.input).toMatchObject({ stageId: 'tts', workflow: true, inputResultVersion: 1 });
      expect(stageCalls(session!.applyAction)[0]!.input).not.toHaveProperty('compositionConfirmed');
    } finally {
      session?.unmount();
      objectURL.unstubAllGlobals();
    }
  });

  it('keeps completed dubbing ready to compose when the official catalog no longer lists its original voice', async () => {
    const translated = subtitle();
    const audio: CreatorArtifact = { ...translated, id: 'reviewed_audio', kind: 'dubbed_audio', path: '/tmp/dubbed.wav',
      metadata: { resultVersion: 1, dubbingSubtitleId: translated.id } };
    const initial = initialJob({ compositionReview: true, dubbing: true, ttsProvider: 'openai', ttsModel: 'grok-tts', voiceCode: 'zagan' },
      [translated, audio]);
    initial.state.resultSnapshots = [{ version: 1, createdAt: initial.createdAt, action: 'run-stage', stageId: 'tts',
      description: 'Dubbing ready', artifactRefs: { target_subtitle: [translated.id], dubbed_audio: [audio.id] },
      changedArtifactIds: [audio.id], staleArtifactIds: [], state: { ...initial.state, resultSnapshots: null } }];
    initial.state.voiceCode = 'eve';
    const session = mount(initial, undefined, configuredSpeech(), {
      source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'test-account', email: 'test@example.test', verified: true }, bindingVersion: '1',
      models: [{ id: 'grok-tts', modality: 'speech', capabilities: [], voices: ['eve'] }], activationError: null
    });
    expect(await screen.findByRole('button', { name: '确认合成' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '生成配音' })).not.toBeInTheDocument();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('warns about manual edits before retranslating and waits for confirmation', async () => {
    const session = mount();
    fireEvent.click(screen.getByRole('button', { name: '任务设置' }));
    const settings = within(screen.getByRole('complementary', { name: '任务设置' }));
    changeControl(settings.getByRole('combobox', { name: '翻译为' }), { target: { value: 'de' } });
    fireEvent.click(settings.getByRole('button', { name: '重新翻译字幕' }));
    expect(screen.getByText(/人工修改保留在历史版本/)).toBeVisible();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    fireEvent.click(settings.getByRole('button', { name: '确认重新翻译字幕' }));
    await waitFor(() => expect(stageCalls(session.applyAction)[0]!.input.stageId).toBe('subtitle'));
  });

  it('debounces subtitle saves and preserves typing while a save is in flight', async () => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    let saves = 0;
    const session = mount(undefined, async action => { if (action === 'edit-subtitle' && ++saves === 1) await pending; });
    vi.useFakeTimers();
    const editor = screen.getByRole('textbox', { name: '横屏字幕 1' });
    fireEvent.change(editor, { target: { value: 'First edit' } });
    await act(async () => { vi.advanceTimersByTime(900); });
    expect(screen.getByText(/保存中/)).toBeVisible();
    expect(editor).not.toHaveAttribute('readonly');
    fireEvent.change(editor, { target: { value: 'Newer edit' } });
    await act(async () => { release(); });
    expect(editor).toHaveValue('Newer edit');
    await act(async () => { vi.advanceTimersByTime(900); });
    const edits = session.applyAction.mock.calls.map(([, request]) => request).filter(request => request.action === 'edit-subtitle');
    expect(edits).toHaveLength(2);
    expect(edits[0]!.input.cues).toEqual(expect.arrayContaining([expect.objectContaining({ text: 'First edit' })]));
    expect(edits[1]!.input.cues).toEqual(expect.arrayContaining([expect.objectContaining({ text: 'Newer edit' })]));
    expect(screen.getByText(/已保存/)).toBeVisible();
  });

  it('keeps failed edits visible, blocks version switching, and retries saving explicitly', async () => {
    let fail = true;
    const session = mount(undefined, async action => { if (action === 'edit-subtitle' && fail) throw new Error('Save unavailable'); });
    vi.useFakeTimers();
    const editor = screen.getByRole('textbox', { name: '横屏字幕 1' });
    fireEvent.change(editor, { target: { value: 'Keep this draft' } });
    await act(async () => { vi.advanceTimersByTime(900); });
    expect(editor).toHaveValue('Keep this draft');
    expect(screen.getByText(/保存失败/)).toBeVisible();
    expect(screen.getByRole('button', { name: '历史版本' })).toBeDisabled();
    fail = false;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试保存' })); });
    expect(screen.queryByRole('button', { name: '重试保存' })).not.toBeInTheDocument();
    expect(screen.getByText(/已保存/)).toBeVisible();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
  });

  it('waits for edits made during confirmation to save before retranslating', async () => {
    const session = mount();
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: '任务设置' }));
    const settings = within(screen.getByRole('complementary', { name: '任务设置' }));
    changeControl(settings.getByRole('combobox', { name: '翻译为' }), { target: { value: 'de' } });
    fireEvent.click(settings.getByRole('button', { name: '重新翻译字幕' }));
    fireEvent.change(screen.getByRole('textbox', { name: '横屏字幕 1' }), { target: { value: 'Keep my manual correction' } });
    expect(settings.getByRole('button', { name: '确认重新翻译字幕' })).toBeDisabled();
    expect(stageCalls(session.applyAction)).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(900); });
    expect(settings.getByRole('button', { name: '确认重新翻译字幕' })).toBeEnabled();
    await act(async () => { fireEvent.click(settings.getByRole('button', { name: '确认重新翻译字幕' })); });
    expect(stageCalls(session.applyAction)).toHaveLength(1);
    expect(session.current().artifacts[0]!.metadata.cues).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: 'Keep my manual correction' })
    ]));
  });

  it.each([
    { sourceType: 'subtitle', fail: false }, { sourceType: 'subtitle', fail: true },
    { sourceType: 'url', fail: false }, { sourceType: 'url', fail: true }
  ])('saves before returning and keeps the editor open on save failure: $sourceType/$fail', async ({ sourceType, fail }) => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const session = mount(initialJob({ sourceType }), async action => {
      if (action === 'edit-subtitle') { await pending; if (fail) throw new Error('Save unavailable'); }
    });
    const editor = screen.getByRole('textbox', { name: sourceType === 'subtitle' ? '字幕 1' : '横屏字幕 1' });
    fireEvent.change(editor, { target: { value: 'Save before leaving' } });
    await act(async () => {
      fireEvent.click(within(screen.getByRole('region', { name: '视频翻译项目产出' })).getByRole('button', { name: '返回' }));
    });
    expect(session.onBack).not.toHaveBeenCalled();
    expect(editor).toHaveAttribute('readonly');
    await act(async () => { release(); });
    if (fail) {
      expect(session.onBack).not.toHaveBeenCalled();
      expect(editor).toHaveValue('Save before leaving');
      expect(editor).not.toHaveAttribute('readonly');
      expect(screen.getByRole('button', { name: '重试保存' })).toBeVisible();
    } else {
      if (sourceType === 'subtitle') expect(session.onBack).toHaveBeenCalledOnce();
      else {
        expect(session.onBack).not.toHaveBeenCalled();
        expect(screen.getByRole('tab', { name: '作品' })).toHaveAttribute('aria-selected', 'true');
        expect(document.querySelector('main')).not.toHaveAttribute('data-subtitle-immersive');
      }
      expect(session.current().artifacts[0]!.metadata.cues).toEqual(expect.arrayContaining([
        expect.objectContaining({ text: 'Save before leaving' })
      ]));
    }
  });

  it('allows switching between horizontal and vertical previews when dual video formats are selected without dropping segment review', async () => {
    const translated = subtitle();
    const sourceVideo: CreatorArtifact = {
      ...translated,
      id: 'source_video_1',
      kind: 'source_video',
      path: '/tmp/source.mp4',
      metadata: { resultVersion: 1, fileName: 'source.mp4', width: 1920, height: 1080 }
    };
    const audio: CreatorArtifact = {
      ...translated,
      id: 'reviewed_audio',
      kind: 'dubbed_audio',
      path: '/tmp/dubbed.wav',
      metadata: {
        resultVersion: 1,
        dubbingSubtitleId: translated.id,
        dubbingSegments: [{ id: 'seg-1', cueIndex: 1, cueIndexes: [1], startMs: 0, endMs: 1000, text: '你好' }]
      }
    };
    const initial = initialJob({ compositionReview: true, dubbing: true, videoFormat: 'all' }, [translated, sourceVideo, audio]);
    initial.state.resultSnapshots = [{
      version: 1,
      createdAt: initial.createdAt,
      action: 'run-stage',
      stageId: 'tts',
      description: 'Dubbed',
      artifactRefs: { target_subtitle: [translated.id], source_video: [sourceVideo.id], dubbed_audio: [audio.id] },
      changedArtifactIds: [audio.id],
      staleArtifactIds: [],
      state: { ...initial.state, resultSnapshots: null }
    }];
    mount(initial, undefined, configuredSpeech());
    await waitFor(() => expect(screen.getByText('将生成：横屏成片、竖屏成片 · 双语字幕')).toBeVisible());
    const previewRegion = within(screen.getByRole('region', { name: '同步视频预览' }));
    const frame = document.querySelector('.video-result-player-frame');
    expect(frame).toHaveAttribute('data-ratio', '16:9');
    const formatGroup = previewRegion.getByRole('group', { name: '预览画幅' });
    expect(within(formatGroup).getByRole('button', { name: '横屏 16:9' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(formatGroup).getByRole('button', { name: '竖屏 9:16' }));
    expect(frame).toHaveAttribute('data-ratio', '9:16');

    const styleToggle = previewRegion.getByRole('button', { name: '字幕样式' });
    if (styleToggle.getAttribute('aria-expanded') !== 'true') {
      fireEvent.click(styleToggle);
    }
    const styleFormatGroup = previewRegion.getByRole('group', { name: '样式预览画幅' });
    expect(within(styleFormatGroup).getByRole('button', { name: '竖屏 9:16' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(styleFormatGroup).getByRole('button', { name: '横屏 16:9' }));
    expect(frame).toHaveAttribute('data-ratio', '16:9');
  });

  it('syncs preview bar subtitle mode with the style drawer and confirms composition with embedSubtitles=false', async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const objectURL = vi.stubGlobal('URL', Object.assign(class extends URL {}, {
      createObjectURL: vi.fn(() => 'blob:source-video'),
      revokeObjectURL: vi.fn()
    }));
    const translated = subtitle('sub_sync', 'Hello world');
    const source: CreatorArtifact = {
      ...translated,
      id: 'source_sub_sync',
      kind: 'source_subtitle',
      path: '/tmp/source.srt',
      metadata: { resultVersion: 1, fileName: 'source.srt', cues: [{ id: 1, start: '00:00:00,000', end: '00:00:01,000', text: '你好世界' }] }
    };
    const sourceVideo: CreatorArtifact = {
      ...translated,
      id: 'source_video_sync',
      kind: 'source_video',
      path: '/tmp/source.mp4',
      metadata: { resultVersion: 1, fileName: 'source.mp4', width: 1920, height: 1080 }
    };
    const audio: CreatorArtifact = {
      ...translated,
      id: 'reviewed_audio_sync',
      kind: 'dubbed_audio',
      path: '/tmp/dubbed.wav',
      metadata: {
        resultVersion: 1,
        dubbingSubtitleId: translated.id,
        dubbingSegments: [{ id: 'seg-1', cueIndex: 1, cueIndexes: [1], startMs: 0, endMs: 1000, text: 'Hello world' }]
      }
    };
    const initial = initialJob({ compositionReview: true, dubbing: true, videoFormat: 'all', bilingual: true, ttsProvider: 'openai', ttsModel: 'gpt-4o-mini-tts', voiceCode: 'alloy', voiceName: 'alloy' }, [translated, source, sourceVideo, audio]);
    initial.state.resultSnapshots = [{
      version: 1,
      createdAt: initial.createdAt,
      action: 'run-stage',
      stageId: 'tts',
      description: 'Dubbed',
      artifactRefs: { target_subtitle: [translated.id], source_subtitle: [source.id], source_video: [sourceVideo.id], dubbed_audio: [audio.id] },
      changedArtifactIds: [audio.id],
      staleArtifactIds: [],
      state: { ...initial.state, resultSnapshots: null }
    }];
    const dubbing = {
      list: vi.fn(async () => ({ segments: [{ id: 'seg-1', cueIndex: 1, cueIndexes: [1], startMs: 0, endMs: 1000, text: 'Hello world', adopted: { id: 'take-1', text: 'Hello world', durationMs: 800, naturalDurationMs: 800 } }] })),
      open: vi.fn(async () => new Response(new Blob(['audio']))),
      generate: vi.fn(),
      decide: vi.fn(),
      rewrite: vi.fn(),
      undoRewrite: vi.fn()
    };
    let session: ReturnType<typeof mount> | undefined;
    try {
      session = mount(initial, undefined, configuredSpeech(), undefined, undefined, false, 'zh-CN', {
        openArtifact: async () => new Response(new Blob(['video'], { type: 'video/mp4' })),
        dubbing
      });
      const previewRegion = within(screen.getByRole('region', { name: '同步视频预览' }));
      const previewSubtitlesGroup = await previewRegion.findByRole('group', { name: '字幕' });
      expect(await screen.findByText('将生成：横屏成片、竖屏成片 · 双语字幕')).toBeVisible();

      fireEvent.click(within(previewSubtitlesGroup).getByRole('button', { name: '无字幕' }));
      await waitFor(() => expect(session!.current().state.embedSubtitles).toBe(false));
      expect(screen.getByText('将生成：横屏成片、竖屏成片 · 无字幕')).toBeVisible();

      const styleToggle = previewRegion.getByRole('button', { name: '字幕样式' });
      if (styleToggle.getAttribute('aria-expanded') !== 'true') {
        fireEvent.click(styleToggle);
      }
      const modeGroup = previewRegion.getByRole('group', { name: '成片字幕' });
      expect(within(modeGroup).getByRole('button', { name: '无字幕' })).toHaveAttribute('aria-pressed', 'true');
      expect(previewRegion.getByText('合成视频将仅替换配音音轨，不烧录硬字幕；SRT 字幕文件仍可随时下载。')).toBeVisible();

      const confirmCompose = screen.getByRole('button', { name: '确认合成' });
      await waitFor(() => expect(confirmCompose).toBeEnabled());
      fireEvent.click(confirmCompose);
      await waitFor(() => expect(stageCalls(session!.applyAction)[0]?.input).toMatchObject({
        stageId: 'render-horizontal',
        workflow: true,
        compositionConfirmed: true,
        segmentedDubbing: true,
        dubbingTakeIds: ['take-1']
      }));
      expect(session!.current().state.embedSubtitles).toBe(false);
    } finally {
      session?.unmount();
      pause.mockRestore();
      objectURL.unstubAllGlobals();
    }
  });

  it('warns on grok-tts for Vietnamese and switches persistently to free native Edge TTS in official mode', async () => {
    const gateway: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'acc_vi', email: 'vi@example.com', verified: true }, bindingVersion: 'acc_vi:1',
      selectedModels: { text: 'deepseek-flash', speech: 'grok-tts', transcription: 'whisper-1' },
      models: [
        { id: 'deepseek-flash', name: 'DeepSeek Flash', modality: 'text', capabilities: ['responses', 'chat'] },
        { id: 'grok-tts', name: 'Grok TTS', modality: 'speech', capabilities: ['default_voice'], voices: ['alloy'] },
        { id: 'whisper-1', name: 'Whisper 1', modality: 'transcription', capabilities: ['subtitle_timestamps'] }
      ],
      activationError: null
    };
    const job = initialJob({
      dubbing: true,
      targetLanguage: 'vi',
      ttsProvider: 'openai',
      ttsModel: 'grok-tts',
      voiceCode: 'alloy',
      voiceName: 'alloy',
      officialModels: { text: 'deepseek-flash', speech: 'grok-tts', transcription: 'whisper-1' }
    });
    const session = mount(job, undefined, configuredSpeech(), gateway, undefined, false, 'en-US');
    fireEvent.click(screen.getByRole('button', { name: 'Dubbing' }));
    const warning = await screen.findByText(/may produce inaccurate or garbled audio/i);
    expect(warning).toBeVisible();
    const switchBtn = screen.getByRole('button', { name: 'Switch to free Edge TTS (vi-VN-HoaiMyNeural)' });
    fireEvent.click(switchBtn);
    await waitFor(() => expect(session.draft()).toMatchObject({
      ttsProvider: 'edge-tts',
      ttsModel: '',
      voiceCode: 'vi-VN-HoaiMyNeural',
      voiceName: 'vi-VN-HoaiMyNeural'
    }));
    expect(screen.getByText('vi-VN-HoaiMyNeural')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Use official speech model' })).toBeVisible();
    expect(screen.queryByText(/may produce inaccurate or garbled audio/i)).not.toBeInTheDocument();

    // Switching target language while on Edge-TTS syncs the default native voice for low-resource languages
    // and switches cleanly back to official speech for high-resource languages.
    fireEvent.click(screen.getByRole('button', { name: 'Task settings' }));
    const targetSelect = screen.getByRole('combobox', { name: 'Translate to' });
    changeControl(targetSelect, { target: { value: 'th' } });
    await waitFor(() => expect(session.draft()).toMatchObject({
      targetLanguage: 'th',
      ttsProvider: 'edge-tts',
      voiceCode: 'th-TH-PremwadeeNeural',
      voiceName: 'th-TH-PremwadeeNeural'
    }));
    changeControl(targetSelect, { target: { value: 'en' } });
    await waitFor(() => expect(session.draft()).toMatchObject({
      targetLanguage: 'en',
      ttsProvider: 'openai',
      ttsModel: 'grok-tts',
      voiceCode: 'alloy',
      voiceName: 'alloy'
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Dubbing' }));
    expect(screen.queryByRole('button', { name: 'Use official speech model' })).not.toBeInTheDocument();
  });

  it('assigns language-matched Edge-TTS default voices when switching away from low-resource languages in non-official mode', async () => {
    const edgeConfig = createDefaultCreatorServicesConfig();
    edgeConfig.tts.provider = 'edge-tts';
    const edgeServices = {
      ...configuredSpeech(),
      getConfig: vi.fn(async () => ({ config: edgeConfig, configuredCredentials: [] }))
    };
    const job = initialJob({
      dubbing: true,
      targetLanguage: 'vi',
      ttsProvider: 'edge-tts',
      ttsModel: '',
      voiceCode: 'vi-VN-HoaiMyNeural',
      voiceName: 'vi-VN-HoaiMyNeural'
    });
    const session = mount(job, undefined, edgeServices, manual, undefined, false, 'en-US');
    fireEvent.click(screen.getByRole('button', { name: 'Task settings' }));
    const targetSelect = screen.getByRole('combobox', { name: 'Translate to' });
    changeControl(targetSelect, { target: { value: 'en' } });
    await waitFor(() => expect(session.draft()).toMatchObject({
      targetLanguage: 'en',
      ttsProvider: 'edge-tts',
      voiceCode: 'en-US-AriaNeural',
      voiceName: 'en-US-AriaNeural'
    }));
    changeControl(targetSelect, { target: { value: 'ja' } });
    await waitFor(() => expect(session.draft()).toMatchObject({
      targetLanguage: 'ja',
      ttsProvider: 'edge-tts',
      voiceCode: 'ja-JP-NanamiNeural',
      voiceName: 'ja-JP-NanamiNeural'
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Dubbing' }));
    expect(screen.queryByText('zh-CN-XiaoxiaoNeural')).not.toBeInTheDocument();
  });

  it('does not block local file + imported target subtitle + Edge-TTS at zero official credit balance', async () => {
    const gateway: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'acc_zero_target', email: 'z@example.com', verified: true }, bindingVersion: 'acc_zero_target:1',
      selectedModels: { text: 'deepseek-flash', transcription: 'whisper-1', speech: 'grok-tts' },
      models: [
        { id: 'deepseek-flash', name: 'DeepSeek Flash', modality: 'text', capabilities: ['responses', 'chat'], price: { version: 'v1', estimates: { call: { creditUnits: '3000000' } } } },
        { id: 'whisper-1', name: 'Whisper 1', modality: 'transcription', capabilities: ['subtitle_timestamps'], price: { version: 'v1', perMinute: 6 } },
        { id: 'grok-tts', name: 'Grok TTS', modality: 'speech', capabilities: ['default_voice'], voices: ['alloy'] }
      ],
      activationError: null
    };
    const sourceVideo: CreatorArtifact = {
      id: 'source_video_1', jobId: 'flow_job', kind: 'source_video', version: 1, status: 'completed',
      path: '/tmp/input.mp4', scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: [],
      createdAt: '2026-10-21T00:00:00Z', metadata: { source: 'local-upload', fileName: 'input.mp4', size: 1024, duration: 120 }
    };
    const importedTarget: CreatorArtifact = {
      ...subtitle('imported_target_1', 'Xin chao'),
      metadata: { fileName: 'target.srt', cues: [{ id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'Xin chao' }] }
    };
    const job = initialJob({
      sourceType: 'file',
      sourceUrl: '',
      sourceArtifactId: 'source_video_1',
      importedTargetSubtitleId: 'imported_target_1',
      preferPlatformCaptions: false,
      dubbing: true,
      ttsProvider: 'edge-tts',
      ttsModel: '',
      voiceCode: 'vi-VN-HoaiMyNeural',
      voiceName: 'vi-VN-HoaiMyNeural',
      targetLanguage: 'vi',
      officialModels: { text: 'deepseek-flash', transcription: 'whisper-1', speech: 'grok-tts' },
      resultSnapshots: [{
        version: 1,
        createdAt: '2026-10-21T00:00:00Z',
        action: 'import-subtitle',
        stageId: 'import-subtitle',
        description: 'Imported target subtitle',
        artifactRefs: { target_subtitle: ['imported_target_1'] },
        changedArtifactIds: ['imported_target_1'],
        staleArtifactIds: [],
        state: { sourceType: 'file', importedTargetSubtitleId: 'imported_target_1' }
      }]
    }, []);
    job.artifacts = [sourceVideo, importedTarget];
    const getBalance = vi.fn(async () => ({
      status: 'ready' as const,
      value: { availableUnits: '0', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    }));
    const catalogService = {
      getTextCatalog: vi.fn(async () => ({ models: [] })),
      getBalance
    };
    const session = mount(job, undefined, configuredSpeech(), gateway, catalogService as never, false, 'en-US');
    const startBtn = await screen.findByRole('button', { name: 'Start translation' });
    fireEvent.click(startBtn);
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(stageCalls(session.applyAction)[0]?.input).toMatchObject({ stageId: 'subtitle' });
    expect(screen.queryByText(/Not enough credits to start/i)).not.toBeInTheDocument();
  });

  it('shows Buy credits CTA on 402 failure, refreshes balance on window focus, and resumes from checkpoint', async () => {
    const gateway: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'acc_402', email: 'u@example.com', verified: true }, bindingVersion: 'acc_402:1',
      selectedModels: { text: 'deepseek-flash', transcription: 'whisper-1' },
      models: [
        { id: 'deepseek-flash', name: 'DeepSeek Flash', modality: 'text', capabilities: ['responses', 'chat'], price: { version: 'v1', estimates: { call: { creditUnits: '3000000' } } } },
        { id: 'whisper-1', name: 'Whisper 1', modality: 'transcription', capabilities: ['subtitle_timestamps'], price: { version: 'v1', perMinute: 6 } }
      ],
      activationError: null
    };
    const failedJob: CreatorJob = {
      ...initialJob({
        targetLanguage: 'en',
        officialModels: { text: 'deepseek-flash', transcription: 'whisper-1' }
      }, []),
      status: 'failed',
      stages: [{
        id: 'subtitle_402', jobId: 'flow_job', stageId: 'subtitle', scopeKey: null, executor: 'krillinai',
        status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
        idempotencyKey: null, inputFingerprint: null,
        errorCode: 'credits_insufficient', errorMessage: 'Insufficient credits',
        progress: { phase: 'failed', percent: 25, workflow: true },
        startedAt: '2026-10-21T00:00:00Z', finishedAt: '2026-10-21T00:00:05Z'
      }]
    };
    const getBalance = vi.fn()
      .mockResolvedValueOnce({ status: 'ready', value: { availableUnits: '0', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() } })
      .mockResolvedValueOnce({ status: 'ready', value: { availableUnits: '2500000000', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() } });
    const catalogService = {
      getTextCatalog: vi.fn(async () => ({ models: [] })),
      getBalance
    };
    const session = mount(failedJob, undefined, configuredSpeech(), gateway, catalogService as never, false, 'en-US');
    expect(await screen.findByRole('button', { name: 'Buy credits ($5 / ¥39)' })).toBeVisible();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    const resumeBtn = await screen.findByRole('button', { name: 'Resume from checkpoint' });
    fireEvent.click(resumeBtn);
    await waitFor(() => expect(stageCalls(session.applyAction)[0]?.input).toMatchObject({
      stageId: 'subtitle',
      resumedFromStageRunId: 'subtitle_402'
    }));
  });

  it('shows primary retry component download CTA for creator_dependency_prepare_failed and preserves component settings link', async () => {
    const failedJob: CreatorJob = {
      ...initialJob({}, []),
      status: 'failed',
      stages: [{
        id: 'subtitle_dep_fail', jobId: 'flow_job', stageId: 'subtitle', scopeKey: null, executor: 'krillinai',
        status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
        idempotencyKey: null, inputFingerprint: null,
        errorCode: 'creator_dependency_prepare_failed', errorMessage: 'Could not load Whisper.cpp dependencies: connect refused',
        progress: { phase: 'failed', percent: 2, workflow: true },
        startedAt: '2026-10-21T00:00:00Z', finishedAt: '2026-10-21T00:00:05Z'
      }]
    };
    let resolveDownload!: () => void;
    const downloadComponents = vi.fn(() => new Promise<void>(resolve => { resolveDownload = resolve; }));
    const runtimeDependencies: RuntimeDependenciesController = {
      phase: 'idle',
      componentsStatus: {
        platform: 'win32',
        arch: 'x64',
        selectedProvider: 'whisper.cpp',
        selectedModel: 'tiny',
        components: [{
          id: 'whisper.cpp',
          name: 'whisper.cpp',
          available: true,
          version: null,
          supportedVersion: '1.9.2',
          installedAt: null,
          path: 'C:\\deps',
          source: 'GitHub / Hugging Face (HF Mirror) · SHA-256 verified',
          models: [{ id: 'tiny', installed: false, bytes: 77_691_713 }],
          state: 'failed',
          model: 'tiny',
          item: null,
          downloadedBytes: 0,
          totalBytes: null,
          percent: null,
          bytesPerSecond: null,
          remainingSeconds: null,
          error: 'download failed'
        }]
      },
      downloadComponents,
      refreshComponents: vi.fn(async () => {}),
      checkYtDlpUpdate: vi.fn(),
      updateYtDlp: vi.fn()
    };

    const view = mount(failedJob, undefined, configuredSpeech(), manual, catalog, false, 'zh-CN', { runtimeDependencies });
    const retryButton = await screen.findByRole('button', { name: '一键重试下载组件' });
    expect(retryButton).toBeEnabled();
    const settingsLink = screen.getByRole('link', { name: '第三方组件' });
    expect(settingsLink.getAttribute('href')).toContain('tab=local-components');

    fireEvent.click(retryButton);
    expect(downloadComponents).toHaveBeenCalledTimes(1);
    expect(downloadComponents).toHaveBeenCalledWith('whisper.cpp');
    expect(screen.getByRole('button', { name: '正在重新下载组件…' })).toBeDisabled();

    await act(async () => { resolveDownload(); });
    await waitFor(() => expect(screen.getByRole('button', { name: '一键重试下载组件' })).toBeEnabled());
    view.unmount();

    const enWithDeps = mount(failedJob, undefined, configuredSpeech(), manual, catalog, false, 'en-US', { runtimeDependencies });
    expect(await screen.findByRole('button', { name: 'Retry component download' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Third-party Components' }).getAttribute('href')).toContain('tab=local-components');
    enWithDeps.unmount();

    const enView = mount(failedJob, undefined, configuredSpeech(), manual, catalog, false, 'en-US');
    expect(screen.queryByRole('button', { name: 'Retry component download' })).toBeNull();
    expect((await screen.findByRole('link', { name: 'Third-party Components' })).getAttribute('href')).toContain('tab=local-components');
    enView.unmount();
  });

  it('shows honest Windows x64 whisper.cpp sizing, triggers 1-click download, and emits asr_missing trace reason', async () => {
    const recordTranslationSetup = vi.fn(async (_event: { sessionId: string; step: string; reason?: string; jobId?: string }) => {});
    const services = { ...configuredSpeech(), recordTranslationSetup };
    const downloadComponents = vi.fn(async () => {});
    const runtimeDependencies: RuntimeDependenciesController = {
      phase: 'idle',
      componentsStatus: {
        platform: 'win32',
        arch: 'x64',
        selectedProvider: 'whisper.cpp',
        selectedModel: 'tiny',
        components: [{
          id: 'whisper.cpp',
          name: 'whisper.cpp',
          available: true,
          version: null,
          supportedVersion: '1.9.2',
          installedAt: null,
          path: 'C:\\deps',
          source: 'GitHub',
          models: [
            { id: 'tiny', installed: false, bytes: 78 * 1024 * 1024 },
            { id: 'large-v3-turbo', installed: false, bytes: Math.round(1.62 * 1024 ** 3) }
          ],
          state: 'not_installed',
          model: 'tiny',
          item: null,
          downloadedBytes: 0,
          totalBytes: null,
          percent: null,
          bytesPerSecond: null,
          remainingSeconds: null,
          error: null
        }]
      },
      downloadComponents,
      refreshComponents: vi.fn(async () => {}),
      checkYtDlpUpdate: vi.fn(),
      updateYtDlp: vi.fn()
    };

    const view = mount(initialJob({}, []), undefined, services, manual, catalog, true, 'zh-CN', { runtimeDependencies });
    expect(await screen.findByText('tiny（78 MB，快速试用）')).toBeVisible();
    expect(screen.getByText('large-v3-turbo（1.62 GB，纯 CPU 运行）')).toBeVisible();
    await waitFor(() => expect(recordTranslationSetup).toHaveBeenCalledWith(expect.objectContaining({ step: 'blocked', reason: 'asr_missing' })));
    fireEvent.click(screen.getByRole('button', { name: '一键下载本地语音识别' }));
    expect(downloadComponents).toHaveBeenCalledWith('whisper.cpp');
    view.unmount();

    const enView = mount(initialJob({}, []), undefined, configuredSpeech(), manual, catalog, true, 'en-US', { runtimeDependencies });
    expect(await screen.findByText('tiny (78 MB, quick trial)')).toBeVisible();
    expect(screen.getByText('large-v3-turbo (1.62 GB, CPU-only)')).toBeVisible();
    enView.unmount();
  });

  it('shows Intel macOS and Linux unsupported-architecture guidance without a doomed local download button', async () => {
    for (const [platform, arch] of [['darwin', 'x64'], ['linux', 'x64']] as const) {
      const downloadComponents = vi.fn(async () => {});
      const runtimeDependencies: RuntimeDependenciesController = {
        phase: 'idle',
        componentsStatus: {
          platform,
          arch,
          selectedProvider: 'whisper.cpp',
          selectedModel: null,
          components: [{
            id: 'whisper.cpp',
            name: 'whisper.cpp',
            available: false,
            version: null,
            supportedVersion: null,
            installedAt: null,
            path: '/deps',
            source: '',
            models: [],
            state: 'unsupported',
            model: null,
            item: null,
            downloadedBytes: 0,
            totalBytes: null,
            percent: null,
            bytesPerSecond: null,
            remainingSeconds: null,
            error: null
          }]
        },
        downloadComponents,
        refreshComponents: vi.fn(async () => {}),
        checkYtDlpUpdate: vi.fn(),
        updateYtDlp: vi.fn()
      };

      const view = mount(initialJob({}, []), undefined, configuredSpeech(), manual, catalog, true, 'en-US', { runtimeDependencies });
      expect(await screen.findByText(platform === 'darwin'
        ? /not supported on Intel macOS/i
        : /not supported on Linux/i)).toBeVisible();
      expect(screen.queryByRole('button', { name: /Download local ASR/i })).toBeNull();
      expect(downloadComponents).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it('shows Apple Silicon WhisperKit large-v2 live download progress in TranslationSetupCard', async () => {
    const runtimeDependencies: RuntimeDependenciesController = {
      phase: 'idle',
      componentsStatus: {
        platform: 'darwin',
        arch: 'arm64',
        selectedProvider: 'whisperkit',
        selectedModel: 'large-v2',
        components: [{
          id: 'whisperkit',
          name: 'WhisperKit',
          available: true,
          version: null,
          supportedVersion: '1.1.0',
          installedAt: null,
          path: '/deps',
          source: 'Homebrew',
          models: [{ id: 'large-v2', installed: false, bytes: 1024 ** 3 }],
          state: 'downloading',
          model: 'large-v2',
          item: 'large-v2',
          downloadedBytes: 512 * 1024 * 1024,
          totalBytes: 1024 * 1024 * 1024,
          percent: 50,
          bytesPerSecond: 10 * 1024 * 1024,
          remainingSeconds: 50,
          error: null
        }]
      },
      downloadComponents: vi.fn(async () => {}),
      refreshComponents: vi.fn(async () => {}),
      checkYtDlpUpdate: vi.fn(),
      updateYtDlp: vi.fn()
    };
    const view = mount(initialJob({}, []), undefined, configuredSpeech(), manual, catalog, true, 'en-US', { runtimeDependencies });
    expect(await screen.findByText('WhisperKit large-v2')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Local ASR download progress' })).toHaveAttribute('value', '50');
    view.unmount();
  });

  it('collapses secondary BYOK/local drawer by default under codex_unconfigured, auto-expands when !canOfferLogin, and tracks cta_clicked actions once per session', async () => {
    const recordTranslationSetup = vi.fn(async (_event: { sessionId: string; step: string; reason?: string; action?: string; jobId?: string }) => {});
    const services = { ...configuredSpeech(), recordTranslationSetup };
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const downloadComponents = vi.fn(async () => {});
    const runtimeDependencies: RuntimeDependenciesController = {
      phase: 'idle',
      componentsStatus: {
        platform: 'win32',
        arch: 'x64',
        selectedProvider: 'whisper.cpp',
        selectedModel: 'tiny',
        components: [{
          id: 'whisper.cpp',
          name: 'whisper.cpp',
          available: true,
          version: null,
          supportedVersion: '1.9.2',
          installedAt: null,
          path: 'C:\\deps',
          source: 'GitHub',
          models: [{ id: 'tiny', installed: false, bytes: 78 * 1024 * 1024 }],
          state: 'not_installed',
          model: 'tiny',
          item: null,
          downloadedBytes: 0,
          totalBytes: null,
          percent: null,
          bytesPerSecond: null,
          remainingSeconds: null,
          error: null
        }]
      },
      downloadComponents,
      refreshComponents: vi.fn(async () => {}),
      checkYtDlpUpdate: vi.fn(),
      updateYtDlp: vi.fn()
    };

    const view = mount(initialJob({}, []), undefined, services, manual, catalog, true, 'zh-CN', { runtimeDependencies });
    const primaryCta = await screen.findByRole('button', { name: '1 步登录，免费领 100 积分（Google / GitHub 免配置直跑）' });
    expect(primaryCta).toBeVisible();
    const drawerToggle = screen.getByRole('button', { name: '自带 API Key 或本地离线模式（高级）' });
    expect(drawerToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: '使用自己的模型' })).toBeNull();

    fireEvent.click(primaryCta);
    fireEvent.click(screen.getByRole('button', { name: '关闭登录窗口' }));
    fireEvent.click(primaryCta);
    fireEvent.click(screen.getByRole('button', { name: '关闭登录窗口' }));

    fireEvent.click(drawerToggle);
    expect(drawerToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: '使用自己的模型' })).toBeVisible();
    fireEvent.click(drawerToggle);
    fireEvent.click(drawerToggle);

    fireEvent.click(screen.getByRole('button', { name: '一键下载本地语音识别' }));
    fireEvent.click(screen.getByRole('link', { name: '语音识别设置' }));

    await waitFor(() => {
      const ctaEvents = recordTranslationSetup.mock.calls
        .map(([event]) => event)
        .filter(event => event.step === 'cta_clicked');
      expect(ctaEvents.map(event => event.action)).toEqual([
        'signin_clicked',
        'custom_expanded',
        'local_asr_download_clicked',
        'settings_clicked'
      ]);
      expect(new Set(ctaEvents.map(event => event.sessionId)).size).toBe(1);
    });
    view.unmount();

    // Auto-expand secondary drawer when !canOfferLogin (e.g. custom model missing credentials with no gatewayAccountService / configure mode)
    const customMissing = configuredSpeech();
    const customConfig = await customMissing.getConfig();
    customConfig.config.llm = { ...customConfig.config.llm, source: 'custom', baseUrl: 'https://example.test/v1', model: 'local-text', apiKey: '' };
    customMissing.getConfig.mockResolvedValue({ ...customConfig, configuredCredentials: [] });
    const configureView = mount(initialJob({}, []), undefined, customMissing, manual, undefined, true, 'en-US');
    expect(await screen.findByRole('button', { name: 'Custom model service' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Sign in in 1 step/i })).toBeNull();
    configureView.unmount();
  });

  it('keeps URL/file/language inputs enabled under textSetupBlocked and preserves filled URL & languages across Portal login without stale navigation draft', async () => {
    const services = configuredSpeech();
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const session = mount(initialJob({ sourceUrl: '', sourceLanguage: 'auto', targetLanguage: 'en' }, []), undefined, services, manual, catalog, true, 'en-US');

    const primaryCta = await screen.findByRole('button', { name: 'Sign in in 1 step for 100 free credits (Google / GitHub — ready to run)' });
    expect(primaryCta).toBeVisible();

    const urlInput = screen.getByRole('textbox', { name: 'Video link' });
    const fileInput = screen.getByLabelText('Upload video, audio, or SRT subtitles');
    expect(urlInput).toBeEnabled();
    expect(fileInput).toBeEnabled();

    fireEvent.change(urlInput, { target: { value: 'https://www.youtube.com/watch?v=portal-keep-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Translation settings' }));
    const sourceSelect = screen.getByRole('combobox', { name: 'Source language' });
    const targetSelect = screen.getByRole('combobox', { name: 'Translate to' });
    expect(sourceSelect).toBeEnabled();
    expect(targetSelect).toBeEnabled();
    changeControl(sourceSelect, { target: { value: 'ja' } });
    changeControl(targetSelect, { target: { value: 'zh_cn' } });

    fireEvent.click(primaryCta);
    expect(screen.getByRole('dialog', { name: 'Sign in to continue creating' })).toBeVisible();

    // Portal login transitions signed_out -> authorizing -> signed_in without unmounting workspace
    session.updateGateway({ ...manual, source: 'gateway', authState: 'authorizing', activationState: 'loading' });
    session.updateGateway({
      ...manual,
      source: 'gateway',
      authState: 'signed_in',
      activationState: 'ready',
      translationTargetLanguage: 'fr',
      account: { id: 'account_1', email: 'test@example.test', verified: true },
      bindingVersion: '1',
      models: [{ id: 'vendor/text', modality: 'text', capabilities: ['chat', 'responses'] }]
    });

    await waitFor(() => expect(screen.queryByRole('button', { name: /Sign in in 1 step/i })).toBeNull());
    expect(screen.getByRole('textbox', { name: 'Video link' })).toHaveValue('https://www.youtube.com/watch?v=portal-keep-123');
    expect(screen.getByRole('combobox', { name: 'Source language' })).toHaveValue('ja');
    expect(screen.getByRole('combobox', { name: 'Translate to' })).toHaveValue('zh_cn');
    expect(stageCalls(session.applyAction)).toHaveLength(0);

    fireEvent.click(await screen.findByRole('button', { name: 'Start translation · Official service' }));
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(session.draft()).toMatchObject({
      sourceUrl: 'https://www.youtube.com/watch?v=portal-keep-123',
      sourceLanguage: 'ja',
      targetLanguage: 'zh_cn'
    });
    session.unmount();
  });

  it('validates translation URLs on blur/paste without mid-typing flash, allows http YouTube/Bilibili and Douyin share text, and offers inline local video fallback', async () => {
    const services = configuredSpeech();
    const session = mount(initialJob({ sourceUrl: '' }, []), undefined, services, manual, catalog, true, 'en-US');
    const urlInput = await screen.findByRole('textbox', { name: 'Video link' });

    // Typing a partial URL must NOT flash an unsupported error mid-typing
    fireEvent.change(urlInput, { target: { value: 'https://ex' } });
    expect(screen.queryByRole('button', { name: 'Switch to local video file' })).toBeNull();
    expect(screen.queryByText(/not from a supported video platform/i)).toBeNull();

    // Blurring an unsupported URL shows inline warning + Switch to local video file CTA
    fireEvent.change(urlInput, { target: { value: 'https://example.com/video/123' } });
    fireEvent.blur(urlInput);
    expect(await screen.findByText(/not from a supported video platform/i)).toBeVisible();
    const switchBtn = screen.getByRole('button', { name: 'Switch to local video file' });
    expect(switchBtn).toBeVisible();

    // Typing a valid http:// YouTube link clears the error immediately
    fireEvent.change(urlInput, { target: { value: 'http://www.youtube.com/watch?v=abc123' } });
    expect(screen.queryByText(/not from a supported video platform/i)).toBeNull();
    fireEvent.blur(urlInput);
    expect(screen.queryByText(/not from a supported video platform/i)).toBeNull();

    // Douyin share text is accepted cleanly
    fireEvent.change(urlInput, { target: { value: '分享视频 https://v.douyin.com/abc123/ 复制打开抖音' } });
    fireEvent.blur(urlInput);
    expect(screen.queryByText(/not from a supported video platform/i)).toBeNull();

    // Unsupported URL -> clicking Switch to local video file clears URL and switches sourceType to file
    fireEvent.change(urlInput, { target: { value: 'https://unsupported.example.org/watch/9' } });
    fireEvent.blur(urlInput);
    fireEvent.click(await screen.findByRole('button', { name: 'Switch to local video file' }));
    expect(screen.queryByText(/not from a supported video platform/i)).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Video link' })).toHaveValue('');
    session.unmount();
  });

  it('detects default unconfigured openai ASR and mounts reachable draft-state ASR preflight self-recovery with saveConfig before downloadComponents and honest cloud toggle', async () => {
    const defaultOpenAiEmpty = {
      config: {
        llm: { source: 'custom' as const, baseUrl: 'https://example.test/v1', apiKey: '', model: 'local-text' },
        transcription: {
          provider: 'openai' as const,
          openai: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'whisper-1' },
          fasterWhisper: { model: 'medium' as const },
          whisperCpp: { model: 'large-v3-turbo' as const },
          whisperKit: { model: 'large-v2' as const },
          funasr: { baseUrl: '', apiKey: '', model: '' },
          volcengine: { appId: '', accessToken: '', resourceId: '' },
          aliyun: { speech: { accessKeyId: '', accessKeySecret: '', appKey: '' } },
          enableGpuAcceleration: false
        },
        tts: { provider: 'edge-tts' as const, openai: { baseUrl: '', apiKey: '', model: '' }, aliyun: { baseUrl: '', apiKey: '', model: '' }, volcengine: { baseUrl: '', appId: '', accessToken: '', model: '' } },
        image: { provider: 'openai' as const, openai: { baseUrl: '', apiKey: '', model: '' }, gemini: { baseUrl: '', apiKey: '', model: '' }, grok: { baseUrl: '', apiKey: '', model: '' } },
        video: { provider: 'veo' as const, veo: { baseUrl: '', apiKey: '', model: '' }, sora: { baseUrl: '', apiKey: '', model: '' }, grok: { baseUrl: '', apiKey: '', model: '' }, minimax: { baseUrl: '', apiKey: '', model: '' } },
        proxy: ''
      },
      configuredCredentials: ['llm.apiKey']
    };
    expect(isAsrUnconfigured({ official: false, asrConfigResponse: defaultOpenAiEmpty as never })).toBe(true);
    expect(isAsrUnconfigured({ official: true, asrConfigResponse: defaultOpenAiEmpty as never })).toBe(false);

    const callOrder: string[] = [];
    const saveConfig = vi.fn(async (nextConfig: unknown) => {
      callOrder.push('saveConfig');
      return { config: nextConfig, configuredCredentials: ['llm.apiKey'] };
    });
    const downloadComponents = vi.fn(async (id?: string) => {
      callOrder.push(`downloadComponents:${id}`);
    });
    const setSource = vi.fn(async (source: 'gateway' | 'manual') => ({
      ...manual,
      source,
      authState: 'signed_in' as const,
      activationState: 'ready' as const,
      account: { id: 'acct_1', email: 'u@example.test', verified: true },
      bindingVersion: '1',
      models: [{ id: 'vendor/text', modality: 'text' as const, capabilities: ['chat' as const] }]
    }));

    const services = {
      ...configuredSpeech(),
      getConfig: vi.fn(async () => defaultOpenAiEmpty),
      saveConfig
    };
    const runtimeDependencies: RuntimeDependenciesController = {
      phase: 'idle',
      componentsStatus: {
        platform: 'win32',
        arch: 'x64',
        selectedProvider: 'whisper.cpp',
        selectedModel: 'large-v3-turbo',
        components: [{
          id: 'whisper.cpp',
          name: 'whisper.cpp',
          available: true,
          version: null,
          supportedVersion: '1.9.2',
          installedAt: null,
          path: 'C:\\deps',
          source: 'GitHub',
          models: [
            { id: 'tiny', installed: false, bytes: 78 * 1024 * 1024 },
            { id: 'large-v3-turbo', installed: false, bytes: Math.round(1.62 * 1024 ** 3) }
          ],
          state: 'not_installed',
          model: 'large-v3-turbo',
          item: null,
          downloadedBytes: 0,
          totalBytes: null,
          percent: null,
          bytesPerSecond: null,
          remainingSeconds: null,
          error: null
        }]
      },
      downloadComponents,
      refreshComponents: vi.fn(async () => {}),
      checkYtDlpUpdate: vi.fn(),
      updateYtDlp: vi.fn()
    };

    // Draft job with open preflight ASR issue (no failed stageRun!)
    const draftWithAsrPreflight = initialJob({ sourceType: 'file', sourceUrl: '' }, []);
    draftWithAsrPreflight.status = 'draft';
    draftWithAsrPreflight.issues = [{
      id: 'issue_asr_preflight',
      diagnosticId: 'diag_asr_preflight',
      code: 'transcription',
      category: 'configuration',
      source: 'preflight',
      severity: 'error',
      status: 'open',
      stageId: 'subtitle',
      scope: { kind: 'creator-job', jobId: 'flow_job' },
      summaryKey: 'preflight.transcription',
      summaryParams: {},
      fallbackMessage: 'Complete the Base URL, model, and API key for Speech recognition.',
      retryable: false,
      repairActions: [],
      fingerprint: 'fp_asr_preflight',
      occurrenceCount: 1,
      occurredAt: '2026-12-26T00:00:00.000Z',
      lastOccurredAt: '2026-12-26T00:00:00.000Z'
    }];

    const signedInManual: GatewayAccountState = {
      ...manual,
      source: 'manual',
      authState: 'signed_in',
      account: { id: 'acct_1', email: 'u@example.test', verified: true }
    };
    const gwService = { ...catalog, setSource };

    const view = mount(draftWithAsrPreflight, undefined, services as never, signedInManual, gwService as never, true, 'en-US', { runtimeDependencies });
    expect(await screen.findByText('Speech recognition service is not ready')).toBeVisible();
    const downloadTinyBtn = screen.getByRole('button', { name: 'Download local whisper.cpp tiny (78 MB)' });
    fireEvent.click(downloadTinyBtn);

    await waitFor(() => expect(downloadComponents).toHaveBeenCalledWith('whisper.cpp'));
    expect(callOrder).toEqual(['saveConfig', 'downloadComponents:whisper.cpp']);
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({
      transcription: expect.objectContaining({
        provider: 'whisper.cpp',
        whisperCpp: expect.objectContaining({ model: 'tiny' })
      })
    }));

    const cloudBtn = screen.getByRole('button', { name: 'Switch to official cloud service (no download)' });
    fireEvent.click(cloudBtn);
    await waitFor(() => expect(setSource).toHaveBeenCalledWith('gateway'));
    view.unmount();
  });

  it('keeps the standalone local-video file input mounted after clicking Switch to local video file so selecting a file succeeds', async () => {
    const uploadSourceVideo = vi.fn(async (_jobId: string, request: { file: File; expectedRevision: number }) => ({
      job: initialJob({ sourceType: 'file', sourceUrl: '', sourceArtifactId: 'src_uploaded_1' }, [{
        id: 'src_uploaded_1',
        jobId: 'flow_job',
        kind: 'source_video',
        version: 1,
        status: 'completed',
        path: `/tmp/${request.file.name}`,
        scopeKey: null,
        inputFingerprint: null,
        sha256: null,
        sourceArtifactIds: [],
        metadata: { source: 'local-upload', fileName: request.file.name, size: request.file.size, mimeType: request.file.type },
        createdAt: '2026-12-26T00:00:00.000Z'
      }])
    }));
    const view = mount(
      initialJob({ sourceType: 'url', sourceUrl: '' }, []),
      undefined,
      configuredSpeech() as never,
      manual,
      catalog as never,
      false,
      'en-US',
      { uploadSourceVideo }
    );
    const urlInput = screen.getByPlaceholderText(/Paste a video URL/i);
    fireEvent.change(urlInput, { target: { value: 'https://unsupported.example.test/video/1' } });
    fireEvent.blur(urlInput);
    expect(await screen.findByText(/not from a supported video platform/i)).toBeVisible();

    const switchBtn = screen.getByRole('button', { name: 'Switch to local video file' });
    fireEvent.click(switchBtn);

    // Error clears, yet the hidden file input MUST remain mounted so OS file picker change event is not dropped!
    expect(screen.queryByText(/not from a supported video platform/i)).toBeNull();
    const hiddenFileInput = document.querySelector('input[type="file"][aria-label="Switch to local video file"]') as HTMLInputElement | null;
    expect(hiddenFileInput).not.toBeNull();
    const sampleFile = new File(['video-bytes'], 'standalone-sample.mp4', { type: 'video/mp4' });
    fireEvent.change(hiddenFileInput!, { target: { files: [sampleFile] } });
    await waitFor(() => expect(uploadSourceVideo).toHaveBeenCalledWith('flow_job', expect.objectContaining({ file: sampleFile })));
    view.unmount();
  });

  it('persists transcription.provider via saveConfig strictly before downloadComponents when downloading local ASR from TranslationSetupCard secondary drawer', async () => {
    const callOrder: string[] = [];
    const defaultOpenAiEmpty = {
      config: {
        llm: { source: 'codex' as const, baseUrl: '', apiKey: '', model: '' },
        transcription: {
          provider: 'openai' as const,
          enableGpuAcceleration: false,
          openai: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'whisper-1' },
          fasterWhisper: { model: 'medium' as const },
          whisperKit: { model: 'large-v2' as const },
          whisperCpp: { model: 'large-v3-turbo' as const },
          aliyun: { oss: { accessKeyId: '', accessKeySecret: '', bucket: '' }, speech: { accessKeyId: '', accessKeySecret: '', appKey: '' } },
          volcengine: { appId: '', accessToken: '', resourceId: 'volc.bigasr.auc_turbo' },
          funasr: { baseUrl: '', apiKey: '', model: '', timeoutMs: 60000 }
        },
        tts: {
          provider: 'edge-tts' as const,
          openai: { baseUrl: '', apiKey: '', model: '' },
          aliyun: { oss: { accessKeyId: '', accessKeySecret: '', bucket: '' }, speech: { accessKeyId: '', accessKeySecret: '', appKey: '' } },
          volcengine: { appId: '', accessToken: '', model: '' },
          minimax: { baseUrl: '', apiKey: '', model: '' }
        },
        image: { openai: { baseUrl: '', apiKey: '', model: '' }, openrouter: { baseUrl: '', apiKey: '', model: '' } },
        video: { openai: { baseUrl: '', apiKey: '', model: '' }, seedance: { baseUrl: '', apiKey: '', model: '' }, veo: { baseUrl: '', apiKey: '', model: '' } },
        proxy: ''
      },
      configuredCredentials: []
    };
    const saveConfig = vi.fn(async (nextConfig: unknown) => {
      callOrder.push('saveConfig');
      return { config: nextConfig, configuredCredentials: [] };
    });
    const downloadComponents = vi.fn(async (id?: string) => {
      callOrder.push(`downloadComponents:${id}`);
    });
    const services = {
      ...configuredSpeech(),
      getConfig: vi.fn(async () => defaultOpenAiEmpty),
      getCodexModelStatus: vi.fn(async () => ({ authentication: 'none', apiKeyConfigured: false })),
      saveConfig
    };
    const runtimeDependencies: RuntimeDependenciesController = {
      phase: 'idle',
      componentsStatus: {
        platform: 'win32',
        arch: 'x64',
        selectedProvider: 'whisper.cpp',
        selectedModel: 'large-v3-turbo',
        components: [{
          id: 'whisper.cpp',
          name: 'whisper.cpp',
          available: true,
          version: null,
          supportedVersion: '1.9.2',
          installedAt: null,
          path: 'C:\\deps',
          source: 'GitHub',
          models: [
            { id: 'tiny', installed: false, bytes: 78 * 1024 * 1024 },
            { id: 'large-v3-turbo', installed: false, bytes: Math.round(1.62 * 1024 ** 3) }
          ],
          state: 'not_installed',
          model: 'large-v3-turbo',
          item: null,
          downloadedBytes: 0,
          totalBytes: null,
          percent: null,
          bytesPerSecond: null,
          remainingSeconds: null,
          error: null
        }]
      },
      downloadComponents,
      refreshComponents: vi.fn(async () => {}),
      checkYtDlpUpdate: vi.fn(),
      updateYtDlp: vi.fn()
    };

    const signedOutManual: GatewayAccountState = {
      ...manual,
      source: 'manual',
      authState: 'signed_out'
    };
    const view = mount(
      initialJob({ sourceType: 'file', sourceUrl: '' }, []),
      undefined,
      services as never,
      signedOutManual,
      catalog as never,
      true,
      'en-US',
      { runtimeDependencies }
    );
    const drawerToggle = await screen.findByRole('button', { name: /Bring your own API key or local offline mode/i });
    fireEvent.click(drawerToggle);
    const downloadBtn = await screen.findByRole('button', { name: /Download local ASR/i });
    fireEvent.click(downloadBtn);

    await waitFor(() => expect(downloadComponents).toHaveBeenCalledWith('whisper.cpp'));
    expect(callOrder).toEqual(['saveConfig', 'downloadComponents:whisper.cpp']);
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({
      transcription: expect.objectContaining({
        provider: 'whisper.cpp',
        whisperCpp: expect.objectContaining({ model: 'tiny' })
      })
    }));
    view.unmount();
  });

  it('maps all structured TranslationSetupBlockReason values deterministically', () => {
    expect(translationSetupBlockReason({ official: true, modelAction: 'select', localText: { status: 'ready' }, needsText: true, asrBlocked: false })).toBe('model_unselected');
    expect(translationSetupBlockReason({ official: true, modelAction: 'refresh', localText: { status: 'ready' }, needsText: true, asrBlocked: false })).toBe('official_unavailable');
    expect(translationSetupBlockReason({ official: true, modelAction: 'login', localText: { status: 'ready' }, needsText: true, asrBlocked: false })).toBe('llm_missing');
    expect(translationSetupBlockReason({ official: false, modelAction: 'refresh', localText: { status: 'error' }, needsText: true, asrBlocked: false })).toBe('config_error');
    expect(translationSetupBlockReason({ official: false, modelAction: 'login', localText: { status: 'missing', source: 'codex' }, needsText: true, asrBlocked: false })).toBe('codex_unconfigured');
    expect(translationSetupBlockReason({ official: false, modelAction: 'configure', localText: { status: 'missing', source: 'custom' }, needsText: true, asrBlocked: false })).toBe('llm_missing');
    expect(translationSetupBlockReason({ official: false, modelAction: 'ready', localText: { status: 'ready' }, needsText: true, asrBlocked: true })).toBe('asr_missing');
    expect(translationSetupBlockReason({ official: false, modelAction: 'login', localText: { status: 'missing', source: 'codex' }, needsText: false, asrBlocked: false })).toBeUndefined();
  });

  it('does not trigger an LLM-missing blocker for non-auto same-language translation and explains no-LLM & disabled bilingual (#286)', async () => {
    const services = configuredSpeech();
    services.getCodexModelStatus.mockResolvedValue({ authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' });
    const session = mount(initialJob({ sourceLanguage: 'en', targetLanguage: 'en' }, []), undefined, services, manual, catalog, true, 'zh-CN');
    expect(await screen.findByText(/源语言 = 目标语言 \(English\)/)).toBeVisible();
    expect(screen.getByText(/无需翻译模型/)).toBeVisible();
    expect(screen.getByText(/不启用双语字幕/)).toBeVisible();
    expect(screen.queryByRole('button', { name: '登录 · 官方服务' })).toBeNull();
    expect(screen.getByRole('button', { name: '开始翻译' })).toBeEnabled();
    session.unmount();

    const enSession = mount(initialJob({ sourceLanguage: 'en', targetLanguage: 'en' }, []), undefined, services, manual, catalog, true, 'en-US');
    expect(await screen.findByText(/Source language = Target language \(English\)/)).toBeVisible();
    expect(screen.getByText(/without a translation LLM/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Sign in · Official service' })).toBeNull();
    enSession.unmount();
  });

  it('omits dangling baseResultVersion and inputResultVersion on legacy jobs without resultSnapshots across run-stage, commit-version, and segmented dubbing', async () => {
    // Legacy job: has subtitle artifact with resultVersion 1, but NO resultSnapshots entry for version 1.
    const legacy = initialJob({ workspacePhase: 'result', composeVideo: false, dubbing: false, bilingual: true });
    delete legacy.state.resultSnapshots;

    // Place 1: executeRegeneration run-stage omits BOTH baseResultVersion and inputResultVersion
    const runSession = mount(legacy, undefined, configuredSpeech(), manual, catalog);
    fireEvent.click(screen.getByRole('button', { name: '任务设置' }));
    const panel = within(screen.getByRole('complementary', { name: '任务设置' }));
    changeControl(panel.getByRole('combobox', { name: '翻译为' }), { target: { value: 'ja' } });
    fireEvent.click(panel.getByRole('button', { name: '重新翻译字幕' }));
    fireEvent.click(panel.getByRole('button', { name: '确认重新翻译字幕' }));
    await waitFor(() => expect(stageCalls(runSession.applyAction)).toHaveLength(1));
    const runInput = stageCalls(runSession.applyAction)[0]!.input;
    expect(runInput.stageId).toBe('subtitle');
    expect(runInput).not.toHaveProperty('baseResultVersion');
    expect(runInput).not.toHaveProperty('inputResultVersion');
    runSession.unmount();

    // Place 3 (Carbon Execution Note #2): stageId === undefined on legacy job calls flush() instead of commit-version
    const legacyCommit = initialJob({
      workspacePhase: 'result', composeVideo: true, dubbing: true, bilingual: true, videoFormat: 'horizontal',
      ttsProvider: 'openai', ttsModel: 'gpt-4o-mini-tts', voiceCode: 'alloy', voiceName: 'Alloy'
    }, [
      subtitle('subtitle_1', 'Hello'),
      { id: 'voice_legacy', jobId: 'flow_job', kind: 'dubbed_audio', version: 1, status: 'completed', path: '/tmp/voice.wav',
        scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: ['subtitle_1'], createdAt: '2026-10-21T00:00:00Z',
        metadata: { resultVersion: 1, fileName: 'voice.wav' } }
    ]);
    delete legacyCommit.state.resultSnapshots;
    const commitSession = mount(legacyCommit, undefined, configuredSpeech(), manual, catalog);
    fireEvent.click(screen.getByRole('button', { name: '字幕样式' }));
    const commitPanel = within(screen.getByRole('complementary', { name: '字幕样式' }));
    fireEvent.click(within(commitPanel.getByRole('group', { name: '成片字幕' })).getByRole('button', { name: '单语' }));
    fireEvent.click(commitPanel.getByRole('tab', { name: '配音' }));
    fireEvent.click(commitPanel.getByRole('switch', { name: '烧录字幕' }));
    fireEvent.click(await commitPanel.findByRole('button', { name: '保存设置' }));
    await waitFor(() => expect(commitSession.applyAction).toHaveBeenCalledWith('flow_job', expect.objectContaining({ action: 'update-settings' })));
    const commitCalls = commitSession.applyAction.mock.calls.map(([, req]) => req).filter(req => req.action === 'commit-version');
    expect(commitCalls).toHaveLength(0);
    expect(stageCalls(commitSession.applyAction)).toHaveLength(0);
    commitSession.unmount();

    // Place 2: segmented dubbing onRender omits BOTH baseResultVersion and inputResultVersion on legacy job
    const legacyDub = initialJob({
      workspacePhase: 'result', composeVideo: true, dubbing: true, videoFormat: 'horizontal',
      ttsProvider: 'openai', ttsModel: 'gpt-4o-mini-tts', voiceCode: 'alloy', voiceName: 'Alloy'
    }, [
      subtitle('subtitle_1', 'Hello'),
      { id: 'voice_1', jobId: 'flow_job', kind: 'dubbed_audio', version: 1, status: 'completed', path: '/tmp/voice.wav',
        scopeKey: null, inputFingerprint: null, sha256: null, sourceArtifactIds: ['subtitle_1'], createdAt: '2026-10-21T00:00:00Z',
        metadata: { resultVersion: 1, fileName: 'voice.wav' } }
    ]);
    delete legacyDub.state.resultSnapshots;
    const dubbingApi = {
      list: vi.fn(async () => ({
        segments: [{ id: 'seg_1', cueIndex: 1, cueIndexes: [1], startMs: 0, endMs: 1000, text: 'Hello',
          adopted: { id: 'take_1', text: 'Hello', durationMs: 900, naturalDurationMs: 900 } }]
      })),
      open: vi.fn(async () => new Response(new Blob(['audio']))),
      generate: vi.fn(),
      decide: vi.fn(),
      rewrite: vi.fn(),
      undoRewrite: vi.fn()
    };
    const segSession = mount(legacyDub, undefined, configuredSpeech(), manual, catalog, false, 'zh-CN', { dubbing: dubbingApi });
    fireEvent.click(await screen.findByRole('button', { name: '编辑本段配音' }));
    const renderBtn = await screen.findByRole('button', { name: '合成配音视频' });
    await waitFor(() => expect(renderBtn).toBeEnabled());
    fireEvent.click(renderBtn);
    await waitFor(() => expect(stageCalls(segSession.applyAction)).toHaveLength(1));
    const segInput = stageCalls(segSession.applyAction)[0]!.input;
    expect(segInput.segmentedDubbing).toBe(true);
    expect(segInput).not.toHaveProperty('baseResultVersion');
    expect(segInput).not.toHaveProperty('inputResultVersion');
    segSession.unmount();
  });

  it('renders inline platform connect, Finish sign-in, .txt cookie import, and local video fallback inside the failure card', async () => {
    const failedJob = initialJob({
      workspacePhase: 'result', sourceType: 'url', sourceUrl: 'https://www.douyin.com/video/7400000000000000001',
      sourceLanguage: 'zh_cn', targetLanguage: 'en', bilingual: true
    }, []);
    failedJob.status = 'failed';
    failedJob.stages = [{
      id: 'failed_douyin', jobId: failedJob.id, stageId: 'subtitle', executor: 'krillinai',
      status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
      idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: { phase: 'failed', workflow: true },
      errorCode: 'platform_session_required', errorMessage: 'Douyin requires browser verification',
      startedAt: failedJob.createdAt, finishedAt: failedJob.updatedAt
    }];

    let douyinState: { platform: 'douyin'; status: 'disconnected' | 'connecting' | 'connected'; actionRequired?: 'complete-login'; message?: string } = {
      platform: 'douyin', status: 'disconnected'
    };
    const platformConnectionsService: PlatformConnectionsService = {
      getYouTube: vi.fn(async () => ({ platform: 'youtube' as const, status: 'disconnected' as const })),
      connectYouTube: vi.fn(async () => ({ platform: 'youtube' as const, status: 'connecting' as const })),
      completeYouTubeLogin: vi.fn(async () => ({ platform: 'youtube' as const, status: 'connected' as const })),
      cancelYouTube: vi.fn(async () => ({ platform: 'youtube' as const, status: 'disconnected' as const })),
      disconnectYouTube: vi.fn(async () => ({ platform: 'youtube' as const, status: 'disconnected' as const })),
      importYouTube: vi.fn(async () => ({ platform: 'youtube' as const, status: 'connected' as const })),
      getDouyin: vi.fn(async () => douyinState),
      connectDouyin: vi.fn(async () => douyinState = { platform: 'douyin', status: 'connecting', actionRequired: 'complete-login', message: '请完成验证' }),
      completeDouyinLogin: vi.fn(async () => douyinState = { platform: 'douyin', status: 'connected' }),
      cancelDouyin: vi.fn(async () => douyinState = { platform: 'douyin', status: 'disconnected' }),
      disconnectDouyin: vi.fn(async () => douyinState = { platform: 'douyin', status: 'disconnected' }),
      importDouyin: vi.fn(async () => douyinState = { platform: 'douyin', status: 'connected' })
    };
    const uploadSourceVideo = vi.fn(async (_id: string, { file }: { file: File }) => ({
      job: {
        ...failedJob, revision: failedJob.revision + 1,
        state: { ...failedJob.state, sourceType: 'file', sourceUrl: '', sourceFileName: file.name }
      },
      artifact: { ...subtitle('local_vid', ''), kind: 'source_video' as const }
    }));

    const session = mount(failedJob, undefined, configuredSpeech(), manual, catalog, false, 'zh-CN', {
      platformConnectionsService,
      uploadSourceVideo
    });
    const alert = await screen.findByRole('alert');
    fireEvent.click(within(alert).getByRole('button', { name: '连接抖音账号' }));
    await waitFor(() => expect(platformConnectionsService.connectDouyin).toHaveBeenCalledTimes(1));
    fireEvent.click(await within(alert).findByRole('button', { name: '完成登录' }));
    await waitFor(() => expect(platformConnectionsService.completeDouyinLogin).toHaveBeenCalledTimes(1));

    const cookieFile = new File(['# Netscape HTTP Cookie File\n'], 'douyin.txt', { type: 'text/plain' });
    Object.defineProperty(cookieFile, 'text', { value: async () => '# Netscape HTTP Cookie File\n' });
    fireEvent.change(within(alert).getByLabelText('导入 .txt Cookie 文件'), { target: { files: [cookieFile] } });
    await waitFor(() => expect(platformConnectionsService.importDouyin).toHaveBeenCalledWith('# Netscape HTTP Cookie File\n'));

    const localVideo = new File(['video-bytes'], 'fallback.mp4', { type: 'video/mp4' });
    fireEvent.change(within(alert).getByLabelText('选择本地视频文件'), { target: { files: [localVideo] } });
    await waitFor(() => expect(uploadSourceVideo).toHaveBeenCalledTimes(1));
    expect(session.draft()).toMatchObject({ sourceType: 'file', sourceLanguage: 'zh_cn', targetLanguage: 'en', bilingual: true });
    session.unmount();
  });

  it('enforces the 4-condition gate for Skip platform captions and reruns subtitle with preferPlatformCaptions=false', async () => {
    const base = {
      sourceType: 'url' as const,
      videoUrl: 'https://www.youtube.com/watch?v=rate429',
      errorCode: 'platform_caption_access_failed',
      errorMessage: 'HTTP Error 429: Too Many Requests while downloading subtitles',
      preferPlatformCaptions: true,
      asrReady: true
    };
    expect(canOfferSkipPlatformCaptions(base)).toBe(true);
    expect(canOfferSkipPlatformCaptions({ ...base, errorMessage: 'failed to parse subtitle vtt' })).toBe(true);
    // (i) Non-YouTube URL fails
    expect(canOfferSkipPlatformCaptions({ ...base, videoUrl: 'https://www.douyin.com/video/123456' })).toBe(false);
    // (ii) login_required, Douyin 403/session, cookie expired, or timeout fails
    expect(canOfferSkipPlatformCaptions({ ...base, errorCode: 'login_required' })).toBe(false);
    expect(canOfferSkipPlatformCaptions({ ...base, errorCode: 'platform_session_required' })).toBe(false);
    expect(canOfferSkipPlatformCaptions({ ...base, errorMessage: 'HTTP Error 403: Forbidden' })).toBe(false);
    expect(canOfferSkipPlatformCaptions({ ...base, errorMessage: 'yt-dlp subtitle metadata: Operation timed out' })).toBe(false);
    // (iii) preferPlatformCaptions === false fails
    expect(canOfferSkipPlatformCaptions({ ...base, preferPlatformCaptions: false })).toBe(false);
    // (iv) ASR not ready fails
    expect(canOfferSkipPlatformCaptions({ ...base, asrReady: false })).toBe(false);

    // End-to-end UI click test when all 4 hold
    const failed429 = initialJob({
      workspacePhase: 'result', sourceType: 'url', sourceUrl: 'https://www.youtube.com/watch?v=rate429',
      preferPlatformCaptions: true
    }, []);
    failed429.status = 'failed';
    failed429.stages = [{
      id: 'failed_429', jobId: failed429.id, stageId: 'subtitle', executor: 'krillinai',
      status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null, attempt: 1,
      idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: { phase: 'failed', workflow: true },
      errorCode: 'platform_caption_access_failed',
      errorMessage: 'downloadYouTubeSubtitle: HTTP Error 429: Too Many Requests',
      startedAt: failed429.createdAt, finishedAt: failed429.updatedAt
    }];
    const readyDeps: RuntimeDependenciesController = {
      phase: 'idle',
      componentsStatus: {
        platform: 'darwin', arch: 'arm64', selectedProvider: 'whisperkit', selectedModel: 'large-v2',
        components: [{
          id: 'whisperkit', name: 'WhisperKit', available: true, version: '1.1.0', supportedVersion: '1.1.0',
          installedAt: '2026-10-21T00:00:00Z', path: '/deps', source: 'Homebrew',
          models: [{ id: 'large-v2', installed: true, bytes: 1024 ** 3 }],
          state: 'ready', model: 'large-v2', item: null, downloadedBytes: 0, totalBytes: null,
          percent: null, bytesPerSecond: null, remainingSeconds: null, error: null
        }]
      },
      downloadComponents: vi.fn(async () => {}),
      refreshComponents: vi.fn(async () => {}),
      checkYtDlpUpdate: vi.fn(),
      updateYtDlp: vi.fn()
    };
    const session = mount(failed429, undefined, configuredSpeech(), manual, catalog, false, 'zh-CN', { runtimeDependencies: readyDeps });
    const skipBtn = await screen.findByRole('button', { name: '跳过平台字幕，改用语音识别' });
    fireEvent.click(skipBtn);
    await waitFor(() => expect(stageCalls(session.applyAction)).toHaveLength(1));
    expect(session.current().state.preferPlatformCaptions).toBe(false);
    expect(stageCalls(session.applyAction)[0]!.input).toMatchObject({ stageId: 'subtitle', workflow: true });
    session.unmount();
  });

});
