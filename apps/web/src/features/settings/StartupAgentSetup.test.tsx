import { selectOption } from '../../test/select-option.js';
import type { CodexProviderConfig, CodexRuntimeReadiness, GatewayAccountState } from '@opencreator/protocol';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import {
  StartupAgentSetup, type AgentSetupService
} from './StartupAgentSetup.js';
import { availableAgentMode, hasLegacyAgentSetupConfirmation, type AgentSetupSnapshot } from './agent-setup-state.js';

function readiness(accountStatus: 'signed_out' | 'signed_in' | 'expired', state: 'ready' | 'degraded' | 'blocked' = 'ready'): CodexRuntimeReadiness {
  return {
    state,
    mode: 'bundled', version: 'test', commit: null, binaryPath: '/codex',
    codexHome: '/tmp/codex', checkedAt: new Date(0).toISOString(),
    account: { status: accountStatus === 'signed_in' ? 'ready' : 'not_authenticated', accountStatus },
    binary: { status: 'ready' }, protocol: { status: 'ready' }, models: { status: 'ready' },
    skills: { status: 'ready' }, toolServer: { status: 'ready' }, diagnostics: []
  };
}

function createService(): AgentSetupService {
  let provider: CodexProviderConfig = { baseUrl: '', model: '', apiKeyConfigured: false, authentication: 'none' };
  let accountStatus: 'signed_in' | 'signed_out' = 'signed_out';
  return {
    getCodexReadiness: vi.fn(async () => readiness(accountStatus)),
    getCodexProvider: vi.fn(async () => provider),
    updateCodexProvider: vi.fn(async input => {
      accountStatus = 'signed_in';
      provider = { baseUrl: input.baseUrl, model: input.model, apiKeyConfigured: true, authentication: 'api_key' };
      return provider;
    })
  };
}

function mount(service: AgentSetupService, initialSnapshot?: AgentSetupSnapshot) {
  const onReady = vi.fn();
  const onSkip = vi.fn();
  render(<LanguageProvider initialPreference="zh-CN">
    <StartupAgentSetup service={service} initialSnapshot={initialSnapshot} onReady={onReady} onSkip={onSkip} />
  </LanguageProvider>);
  return { onReady, onSkip };
}

describe('StartupAgentSetup', () => {
  afterEach(() => { cleanup(); window.localStorage.clear(); });

  it('starts in English and updates the selector and both modes when the language changes', async () => {
    window.localStorage.clear();
    render(<LanguageProvider>
      <StartupAgentSetup service={createService()} onReady={vi.fn()} onSkip={vi.fn()} />
    </LanguageProvider>);
    const user = userEvent.setup();
    expect(document.documentElement).toHaveAttribute('lang', 'en-US');
    expect(screen.getByRole('region', { name: 'Get started with Agent' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign-in mode' })).toBeInTheDocument();
    expect(screen.getByText('Sign in to get 100 free credits (no API key needed)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Local mode' })).toBeInTheDocument();
    const englishSelector = screen.getByRole('combobox', { name: 'Display language' });
    expect(englishSelector).toHaveAttribute('data-value', 'en-US');
    expect(englishSelector).toHaveValue('English');
    const localModeButton = screen.getByRole('button', { name: 'Local mode' });
    expect(englishSelector.compareDocumentPosition(localModeButton) & Node.DOCUMENT_POSITION_PRECEDING).not.toBe(0);

    await user.click(englishSelector);
    await user.click(screen.getByRole('option', { name: /Chinese \(Simplified\)/ }));
    expect(document.documentElement).toHaveAttribute('lang', 'zh-CN');
    expect(screen.getByRole('button', { name: '登录模式' })).toBeInTheDocument();
    expect(screen.getByText('登录即领 100 免费积分（免配 API Key）')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '本地模式' })).toBeInTheDocument();
    const chineseSelector = screen.getByRole('combobox', { name: '显示语言' });
    expect(chineseSelector).toHaveAttribute('data-value', 'zh-CN');
    expect(chineseSelector).toHaveValue('简体中文 · Chinese (Simplified)');

    await user.click(chineseSelector);
    await user.click(screen.getByRole('option', { name: 'English' }));
    await user.click(screen.getByRole('button', { name: 'Sign-in mode' }));
    expect(screen.getByRole('button', { name: 'Sign in to OpenCreator' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Local mode' }));
    expect(await screen.findByRole('combobox', { name: 'Provider' })).toBeInTheDocument();
    expect(window.localStorage.getItem('opencreator.preferences.language')).toBe('en-US');
  });

  it('only offers reuse for a ready Codex with usable credentials', () => {
    const provider: CodexProviderConfig = { baseUrl: 'https://gateway.example.test/v1', model: 'model-1', apiKeyConfigured: true, authentication: 'api_key' };
    expect(availableAgentMode({ readiness: readiness('signed_out', 'degraded'), provider })).toBe('api_key');
    expect(availableAgentMode({ readiness: readiness('signed_out', 'degraded'), provider: { ...provider, model: '' } })).toBeNull();
    expect(availableAgentMode({ readiness: readiness('signed_out', 'degraded'), provider: { ...provider, apiKeyConfigured: false } })).toBeNull();
    expect(availableAgentMode({ readiness: readiness('signed_out', 'degraded'), provider: { ...provider, baseUrl: '' } })).toBeNull();
    expect(availableAgentMode({ readiness: readiness('signed_out', 'blocked'), provider })).toBeNull();
    expect(availableAgentMode({ readiness: readiness('expired', 'degraded'), provider: {
      ...provider, baseUrl: '', apiKeyConfigured: false, authentication: 'chatgpt'
    } })).toBeNull();
  });

  it('recognizes legacy confirmation as prior use without consulting live credentials', () => {
    expect(hasLegacyAgentSetupConfirmation()).toBe(false);
    window.localStorage.setItem('opencreator.agent-setup-confirmed.v1', JSON.stringify(JSON.stringify([
      '/tmp/old-runtime/codex', 'api_key', 'api_key', 'https://model.example.test/v1', 'old-model', true
    ])));
    expect(hasLegacyAgentSetupConfirmation()).toBe(true);
  });

  it('confirms an existing ChatGPT sign-in without a second detection or a key form', async () => {
    const service = createService();
    const provider: CodexProviderConfig = { baseUrl: '', model: 'gpt-test', apiKeyConfigured: false, authentication: 'chatgpt' };
    const snapshot = { readiness: readiness('signed_in'), provider };
    const { onReady } = mount(service, snapshot);
    await userEvent.setup().click(screen.getByRole('button', { name: '本地模式' }));
    expect(screen.getByText('已找到本机 Codex')).toBeInTheDocument();
    expect(screen.getByText(/ChatGPT 登录 · gpt-test/)).toBeInTheDocument();
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: '使用本机 Codex，继续' }));
    expect(onReady).toHaveBeenCalledWith(snapshot);
    expect(service.getCodexReadiness).not.toHaveBeenCalled();
    expect(service.getCodexProvider).not.toHaveBeenCalled();
    expect(service.updateCodexProvider).not.toHaveBeenCalled();
  });

  it('lets users choose a different provider even when local Codex is available', async () => {
    const service = createService();
    const snapshot: AgentSetupSnapshot = { readiness: readiness('signed_in'), provider: {
      baseUrl: '', model: 'gpt-test', apiKeyConfigured: false, authentication: 'chatgpt'
    } };
    const { onReady } = mount(service, snapshot);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '本地模式' }));
    await user.click(screen.getByRole('button', { name: '自定义模型服务' }));
    expect(screen.getByRole('combobox', { name: '供应商' })).toBeInTheDocument();
    await selectOption(screen.getByRole('combobox', { name: '供应商' }), 'deepseek');
    expect(screen.getByLabelText('Base URL')).toHaveValue('https://api.deepseek.com');
    expect(screen.getByLabelText('模型名称')).toHaveValue('deepseek-v4-pro');
    await user.type(screen.getByLabelText('API Key'), 'custom-key');
    await user.click(screen.getByRole('button', { name: '保存并开始使用' }));
    expect(service.updateCodexProvider).toHaveBeenCalledWith({
      baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro', apiKey: 'custom-key'
    });
    await waitFor(() => expect(onReady).toHaveBeenCalledOnce());
  });

  it('reuses a custom provider token without ChatGPT login or a second request', async () => {
    const service = createService();
    const provider: CodexProviderConfig = { baseUrl: 'https://gateway.example.test/v1', model: 'model-1', apiKeyConfigured: true, authentication: 'api_key' };
    const snapshot = { readiness: readiness('signed_out', 'degraded'), provider };
    const { onReady } = mount(service, snapshot);
    await userEvent.setup().click(screen.getByRole('button', { name: '本地模式' }));
    expect(screen.getByText(/API Key 已配置 · model-1/)).toBeInTheDocument();
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: '使用本机 Codex，继续' }));
    expect(onReady).toHaveBeenCalledWith(snapshot);
    expect(service.getCodexReadiness).not.toHaveBeenCalled();
    expect(service.getCodexProvider).not.toHaveBeenCalled();
    expect(service.updateCodexProvider).not.toHaveBeenCalled();
  });

  it('shows provider configuration only after choosing local mode', async () => {
    const service = createService();
    const { onReady } = mount(service);
    const user = userEvent.setup();
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '本地模式' }));
    const providerSelect = await screen.findByRole('combobox', { name: '供应商' });
    expect(providerSelect).toHaveValue('openai');
    expect(screen.getByLabelText('Base URL')).toHaveValue('https://api.openai.com/v1');
    expect(screen.getByLabelText('模型名称')).toHaveValue('gpt-6.3-astra');
    await user.click(screen.getByRole('combobox', { name: '模型名称推荐选项' }));
    expect(screen.getByRole('option', { name: 'gpt-6.3-astra' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'gpt-5.6-sol' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await selectOption(providerSelect, 'minimax');
    expect(screen.queryByRole('button', { name: '使用 ChatGPT 登录' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '使用本机 Codex，继续' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Base URL')).toHaveValue('https://api.minimax.io');
    expect(screen.getByLabelText('模型名称')).toHaveValue('MiniMax-M2.7');
    await user.type(screen.getByLabelText('API Key'), 'secret');
    await user.click(screen.getByRole('button', { name: '保存并开始使用' }));
    await waitFor(() => expect(onReady).toHaveBeenCalledOnce());
    expect(service.updateCodexProvider).toHaveBeenCalledWith({ baseUrl: 'https://api.minimax.io', model: 'MiniMax-M2.7', apiKey: 'secret' });
    expect(screen.getByLabelText('API Key')).toHaveValue('');
  });

  it('only reuses a saved key without editing the existing provider', async () => {
    const service = createService();
    const provider: CodexProviderConfig = { baseUrl: 'https://gateway.example.test/v1', model: 'model-1', apiKeyConfigured: true, authentication: 'api_key' };
    const snapshot = { readiness: readiness('signed_out', 'degraded'), provider };
    const { onReady } = mount(service, snapshot);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '本地模式' }));
    await user.click(screen.getByRole('button', { name: '自定义模型服务' }));
    await user.clear(screen.getByLabelText('模型名称'));
    await user.type(screen.getByLabelText('模型名称'), 'new-model');
    expect(screen.getByRole('button', { name: '保存并开始使用' })).toBeDisabled();
    await user.clear(screen.getByLabelText('模型名称'));
    await user.type(screen.getByLabelText('模型名称'), 'model-1');
    await user.click(screen.getByRole('button', { name: '保存并开始使用' }));
    expect(onReady).toHaveBeenCalledWith(snapshot);
    expect(service.updateCodexProvider).not.toHaveBeenCalled();
  });

  it('retains the key on a failed save', async () => {
    const service = createService();
    vi.mocked(service.getCodexReadiness).mockResolvedValue(readiness('signed_out', 'blocked'));
    const { onReady } = mount(service);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '本地模式' }));
    await selectOption(await screen.findByRole('combobox', { name: '供应商' }), 'openai');
    await user.type(screen.getByLabelText('API Key'), 'secret');
    await user.click(screen.getByRole('button', { name: '保存并开始使用' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('模型服务尚未就绪');
    expect(screen.getByLabelText('API Key')).toHaveValue('secret');
    expect(onReady).not.toHaveBeenCalled();
  });

  it('allows the default OpenAI endpoint without a Base URL', async () => {
    const service = createService();
    const { onReady } = mount(service);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '本地模式' }));
    await screen.findByRole('combobox', { name: '供应商' });
    await user.clear(screen.getByLabelText('Base URL'));
    await user.type(screen.getByLabelText('API Key'), 'secret');
    await user.click(screen.getByRole('button', { name: '保存并开始使用' }));
    expect(service.updateCodexProvider).toHaveBeenCalledWith({ baseUrl: '', model: 'gpt-6.3-astra', apiKey: 'secret' });
    await waitFor(() => expect(onReady).toHaveBeenCalledOnce());
  });

  it('preserves a legacy gpt-5.6-sol model loaded from an existing config', async () => {
    const service = createService();
    const provider: CodexProviderConfig = {
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5.6-sol',
      apiKeyConfigured: true,
      authentication: 'api_key'
    };
    const snapshot = { readiness: readiness('signed_out', 'degraded'), provider };
    const { onReady } = mount(service, snapshot);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '本地模式' }));
    expect(screen.getByText(/API Key 已配置 · gpt-5\.6-sol/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '自定义模型服务' }));
    expect(screen.getByRole('combobox', { name: '供应商' })).toHaveValue('openai');
    expect(screen.getByLabelText('模型名称')).toHaveValue('gpt-5.6-sol');
    await user.click(screen.getByRole('button', { name: '保存并开始使用' }));
    expect(onReady).toHaveBeenCalledWith(snapshot);
    expect(service.updateCodexProvider).not.toHaveBeenCalled();
  });

  it('retries initial detection after a transient error', async () => {
    const service = createService();
    vi.mocked(service.getCodexProvider).mockRejectedValueOnce(new Error('暂时无法读取')).mockResolvedValue({
      baseUrl: 'https://gateway.example.test/v1', model: 'model-1', apiKeyConfigured: true, authentication: 'api_key'
    });
    const { onReady } = mount(service);
    await userEvent.setup().click(screen.getByRole('button', { name: '本地模式' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('暂时无法读取');
    await userEvent.setup().click(screen.getByRole('button', { name: '重新检测' }));
    expect(await screen.findByText('已找到本机 Codex')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: '使用本机 Codex，继续' }));
    expect(onReady).toHaveBeenCalledOnce();
  });

  it('supports skipping without changing local Codex', async () => {
    const service = createService();
    const { onSkip } = mount(service);
    await userEvent.setup().click(screen.getByRole('button', { name: '稍后配置，进入本地模式' }));
    expect(onSkip).toHaveBeenCalledOnce();
    expect(service.updateCodexProvider).not.toHaveBeenCalled();
  });

  it('offers both modes and never exposes provider fields in sign-in mode', async () => {
    mount(createService());
    expect(screen.getByRole('heading', { name: 'OpenCreator' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '本地模式' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: '登录模式' }));
    expect(screen.getByRole('button', { name: '登录 OpenCreator' })).toBeDisabled();
    expect(screen.queryByLabelText('Base URL')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
  });

  it('cancels browser authorization before returning to the local mode selector', async () => {
    let state: GatewayAccountState = { source: 'manual', authState: 'signed_out', activationState: 'inactive', account: null, bindingVersion: null, models: [], activationError: null };
    const gateway: GatewayAccountSettingsService = {
      getState: vi.fn(async () => state),
      start: vi.fn(async () => { state = { ...state, authState: 'authorizing' }; return { attemptId: 'a', authorizationUrl: 'https://gateway.example/device', expiresAt: '2026-11-01T00:00:00Z' }; }),
      cancel: vi.fn(async () => { state = { ...state, authState: 'signed_out' }; return state; }),
      activate: vi.fn(), logout: vi.fn(), setSource: vi.fn(), selectModel: vi.fn(), getBalance: vi.fn(), getSummary: vi.fn(), getPlans: vi.fn(), getOrders: vi.fn(), getOrder: vi.fn(), getCreditGrants: vi.fn(), checkout: vi.fn(), portal: vi.fn()
    };
    render(<LanguageProvider initialPreference="zh-CN"><StartupAgentSetup service={createService()} gatewayService={gateway} onReady={vi.fn()} onSkip={vi.fn()}/></LanguageProvider>);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '登录模式' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '登录 OpenCreator' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: '登录 OpenCreator' }));
    expect(await screen.findByText('请在浏览器中完成登录')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(gateway.cancel).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: '本地模式' }));
    expect(await screen.findByLabelText('API Key')).toBeInTheDocument();
  });
});
