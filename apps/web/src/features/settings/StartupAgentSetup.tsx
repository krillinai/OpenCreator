import SuggestedInput from '../../components/forms/SuggestedInput.js';
import AppSelect from '../../components/forms/Select.js';
import LanguageSelect from '../../components/forms/LanguageSelect.js';
import { creatorProviderCatalogById } from '@opencreator/protocol';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, LogIn, Monitor } from 'lucide-react';
import OpenCreatorMark from '../../components/brand/OpenCreatorMark.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { appLanguageOptions, resolveSystemLanguage } from '../../i18n/language.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { ConnectionService } from '../../services/connection-service.js';
import { inferLlmProviderId, llmProviderOptions } from './llm-provider-selection.js';
import { availableAgentMode, type AgentSetupSnapshot } from './agent-setup-state.js';
import './startup-agent-shell.css';
import './startup-agent-setup.css';
import { GatewayAccountSettingsView } from './GatewayAccountSettingsView.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import type { GatewayAccountState } from '@opencreator/protocol';

type AgentSetupMode = 'codex' | 'custom';

export type AgentSetupService = Pick<ConnectionService,
  | 'getCodexReadiness'
  | 'getCodexProvider'
  | 'updateCodexProvider'>;

export function StartupAgentSetup(props: {
  service: AgentSetupService;
  initialSnapshot?: AgentSetupSnapshot;
  onReady(snapshot: AgentSetupSnapshot): void;
  onSkip(): void;
  gatewayService?: GatewayAccountSettingsService | null;
  gatewayState?: GatewayAccountState;
  onGatewayStateChange?(state: GatewayAccountState): void;
  openExternal?(url: string): Promise<void> | void;
}) {
  const l = useLocalizedCopy();
  const { preference, setPreference, t } = useAppLanguage();
  const systemLanguageName = appLanguageOptions.find(option => option.value === resolveSystemLanguage())?.label ?? 'English';
  const activeRef = useRef(true);
  const gateway = useRef(props.gatewayState);
  const [snapshot, setSnapshot] = useState(props.initialSnapshot);
  const [entry, setEntry] = useState<'choose' | 'local' | 'login'>('choose');
  const [mode, setMode] = useState<AgentSetupMode>(
    props.initialSnapshot !== undefined && availableAgentMode(props.initialSnapshot) !== null ? 'codex' : 'custom'
  );
  const [providerId, setProviderId] = useState(() => props.initialSnapshot?.provider.baseUrl
    ? inferLlmProviderId(props.initialSnapshot.provider.baseUrl, props.initialSnapshot.provider.model)
    : 'openai');
  const [baseUrl, setBaseUrl] = useState(props.initialSnapshot?.provider.baseUrl || creatorProviderCatalogById.llm.openai?.defaultBaseUrl || '');
  const [model, setModel] = useState(props.initialSnapshot?.provider.model || creatorProviderCatalogById.llm.openai?.models[0]?.id || '');
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(props.initialSnapshot === undefined);
  const [retryCount, setRetryCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [modeError, setModeError] = useState<string>();

  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);

  useEffect(() => {
    if (props.initialSnapshot !== undefined) return;
    let canceled = false;
    void Promise.all([props.service.getCodexReadiness(), props.service.getCodexProvider()])
      .then(([readiness, provider]) => {
        if (canceled) return;
        const next = { readiness, provider };
        setSnapshot(next);
        setMode(availableAgentMode(next) === null ? 'custom' : 'codex');
        setProviderId(provider.baseUrl ? inferLlmProviderId(provider.baseUrl, provider.model) : 'openai');
        setBaseUrl(provider.baseUrl || creatorProviderCatalogById.llm.openai?.defaultBaseUrl || '');
        setModel(provider.model || creatorProviderCatalogById.llm.openai?.models[0]?.id || '');
      })
      .catch(cause => { if (!canceled) setError(messageOf(cause)); })
      .finally(() => { if (!canceled) setLoading(false); });
    return () => { canceled = true; };
  }, [props.initialSnapshot, props.service, retryCount]);

  const existingMode = snapshot === undefined ? null : availableAgentMode(snapshot);
  const reusableKey = snapshot?.provider.authentication === 'api_key'
    && snapshot.provider.apiKeyConfigured && baseUrl.trim() === snapshot.provider.baseUrl
    && model.trim() === snapshot.provider.model;

  async function saveProvider() {
    setBusy(true);
    setError(undefined);
    try {
      await selectLocalSource();
      if (reusableKey && apiKey.trim().length === 0 && snapshot !== undefined && existingMode !== null) {
        props.onReady(snapshot);
        return;
      }
      if (!reusableKey || apiKey.trim().length > 0) {
        await props.service.updateCodexProvider({
          baseUrl, model, ...(apiKey.trim().length === 0 ? {} : { apiKey })
        });
      }
      const [readiness, provider] = await Promise.all([
        props.service.getCodexReadiness(), props.service.getCodexProvider()
      ]);
      if (!activeRef.current) return;
      const next = { readiness, provider };
      if (availableAgentMode(next) !== 'api_key') {
        throw new Error(readiness.diagnostics.join('；') || l('模型服务尚未就绪，请检查配置。', 'The model service is not ready. Check your settings.'));
      }
      setApiKey('');
      props.onReady(next);
    } catch (cause) {
      if (activeRef.current) setError(messageOf(cause));
    } finally {
      if (activeRef.current) setBusy(false);
    }
  }

  function selectProvider(id: string) {
    const preset = creatorProviderCatalogById.llm[id];
    if (preset === undefined) return;
    setProviderId(id);
    setBaseUrl(preset.defaultBaseUrl ?? '');
    setModel(preset.models[0]?.id ?? '');
    setApiKey('');
    setError(undefined);
  }

  function updateGateway(next: GatewayAccountState) {
    gateway.current = next;
    props.onGatewayStateChange?.(next);
  }

  async function selectLocalSource() {
    if (!props.gatewayService) return;
    if (gateway.current?.authState === 'authorizing') updateGateway(await props.gatewayService.cancel());
    if (gateway.current?.source === 'gateway') updateGateway(await props.gatewayService.setSource('manual'));
  }

  async function skip() {
    setBusy(true);
    setModeError(undefined);
    try {
      await selectLocalSource();
      activeRef.current = false;
      props.onSkip();
    } catch { setModeError(l('无法切换本地模式，请稍后重试', 'Could not switch to local mode. Try again later.')); }
    finally { if (activeRef.current) setBusy(false); }
  }

  async function back() {
    setBusy(true);
    setModeError(undefined);
    try {
      if (gateway.current?.authState === 'authorizing' && props.gatewayService) updateGateway(await props.gatewayService.cancel());
      setEntry('choose');
    } catch { setModeError(l('无法取消登录，请重试', 'Could not cancel sign-in. Try again.')); }
    finally { if (activeRef.current) setBusy(false); }
  }

  async function login() {
    setEntry('login'); setModeError(undefined);
    if (!props.gatewayService || gateway.current?.authState !== 'signed_in') return;
    setBusy(true);
    try { updateGateway(await props.gatewayService.activate()); }
    catch { if (activeRef.current) setModeError(l('模型服务暂不可用，请重试', 'Model service is unavailable. Try again.')); }
    finally { if (activeRef.current) setBusy(false); }
  }

  return (
    <main className="startup-agent-setup">
      <section className="startup-agent-setup__card" aria-label={l('开始使用 Agent', 'Get started with Agent')}>
        <OpenCreatorMark size={48} aria-hidden="true" />
        <h1>OpenCreator</h1>
        {entry === 'choose' || entry === 'login' ? (
          <p className="startup-agent-setup__trial-credits">
            {l('登录即领 100 免费积分（免配 API Key）', 'Sign in to get 100 free credits (no API key needed)', 'Logga in och få 100 gratis krediter (ingen API-nyckel krävs)')}
          </p>
        ) : null}
        {entry === 'choose' ? <div className="startup-agent-setup__entry">
          <button type="button" className="startup-agent-setup__primary" disabled={busy} onClick={() => void login()}><LogIn size={18}/>{l('登录模式', 'Sign-in mode')}</button>
          <button type="button" disabled={busy} onClick={() => setEntry('local')}><Monitor size={18}/>{l('本地模式', 'Local mode')}</button>
        </div> : <button type="button" className="startup-agent-setup__back" disabled={busy} onClick={() => void back()}><ArrowLeft size={16}/>{l('返回', 'Back')}</button>}
        {entry === 'login' ? <GatewayAccountSettingsView variant="login" service={props.gatewayService ?? null} openExternal={props.openExternal} onStateChange={updateGateway} onBusyChange={setBusy}/> : null}
        {entry === 'local' ? <>
        {loading ? <p role="status">{l('正在检查本机 Codex…', 'Checking local Codex…')}</p> : null}
        {!loading && existingMode !== null ? (
          <>
            <p>{l('本机 Codex 已有可用配置，可直接用于 OpenCreator。', 'Your local Codex is ready to use with OpenCreator.')}</p>
            <div className="startup-agent-setup__detected" role="status">
              <strong>{l('已找到本机 Codex', 'Local Codex found')}</strong>
              <span>{existingMode === 'chatgpt'
                ? l('ChatGPT 登录', 'ChatGPT sign-in')
                : l('API Key 已配置', 'API key configured')}
                {snapshot?.provider.model ? ` · ${snapshot.provider.model}` : ''}</span>
            </div>
            <div className="startup-agent-setup__choices" role="group" aria-label={l('模型服务来源', 'Model source')}>
              <button type="button" disabled={busy} aria-pressed={mode === 'codex'} onClick={() => { setMode('codex'); setError(undefined); }}>
                {l('使用本机 Codex', 'Use local Codex')}
              </button>
              <button type="button" disabled={busy} aria-pressed={mode === 'custom'} onClick={() => { setMode('custom'); setError(undefined); }}>
                {l('自定义模型服务', 'Custom model service')}
              </button>
            </div>
          </>
        ) : !loading && snapshot !== undefined ? (
          <p>{l('配置模型服务后即可开始使用 Agent。', 'Set up a model provider to start using Agent.')}</p>
        ) : null}
        {!loading && mode === 'codex' && existingMode !== null && snapshot !== undefined ? (
          <button type="button" className="startup-agent-setup__primary" disabled={busy} onClick={() => void selectLocalSource().then(() => props.onReady(snapshot)).catch(() => setError(l('无法切换本地模式，请重试', 'Could not switch to local mode. Try again.')))}>
            {l('使用本机 Codex，继续', 'Use local Codex and continue')}
          </button>
        ) : !loading && snapshot !== undefined ? (
          <form className="startup-agent-setup__form" onSubmit={event => { event.preventDefault(); void saveProvider(); }}>
            <label>{l('供应商', 'Provider')}
              <AppSelect value={providerId} onChange={event => selectProvider(event.target.value)}>
                {llmProviderOptions.map(provider => <option key={provider.id} value={provider.id}>{provider.label}</option>)}
              </AppSelect>
            </label>
            <label>{l('模型名称', 'Model name')}
              <SuggestedInput required aria-label={l('模型名称', 'Model name')} value={model}
                suggestions={creatorProviderCatalogById.llm[providerId]?.models.map(option => option.id) ?? []}
                onChange={setModel} placeholder="gpt-6.3-astra" />
            </label>
            <label>Base URL
              <input required={providerId !== 'openai'} type="url" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://api.openai.com/v1" />
            </label>
            <label>API Key
              <input required={!reusableKey} type="password" autoComplete="new-password" value={apiKey} onChange={event => setApiKey(event.target.value)} />
            </label>
            {reusableKey ? <small>{l('现有配置未变，留空可复用 API Key。', 'Leave blank to reuse the existing key when settings are unchanged.')}</small> : null}
            <button className="startup-agent-setup__primary" type="submit" disabled={busy || model.trim().length === 0
              || (providerId !== 'openai' && baseUrl.trim().length === 0) || (apiKey.trim().length === 0 && !reusableKey)}>
              {busy ? l('正在保存…', 'Saving…') : l('保存并开始使用', 'Save and continue')}
            </button>
          </form>
        ) : null}
        {error === undefined ? null : <p className="startup-agent-setup__error" role="alert">{error}</p>}
        {error !== undefined && snapshot === undefined && !loading ? (
          <button type="button" onClick={() => { setLoading(true); setError(undefined); setRetryCount(count => count + 1); }}>
            {l('重新检测', 'Retry detection')}
          </button>
        ) : null}
        </> : null}
        {modeError ? <p className="startup-agent-setup__error" role="alert">{modeError}</p> : null}
        <button className="startup-agent-setup__skip" type="button" disabled={busy} onClick={() => void skip()}>
          {l('稍后配置，进入本地模式', 'Continue locally and set up later')}
        </button>
        <div className="startup-agent-setup__language">
          <LanguageSelect id="startup-display-language" label={t('settings.language')}
            value={preference} systemLabel={t('settings.language.system', { language: systemLanguageName })}
            onChange={setPreference} />
        </div>
      </section>
    </main>
  );
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
