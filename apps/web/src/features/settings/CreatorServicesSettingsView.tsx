import SuggestedInput from '../../components/forms/SuggestedInput.js';
import AppSelect from '../../components/forms/Select.js';
import {
  createDefaultCreatorServicesConfig,
  creatorProviderCatalogById,
  creatorProviderOfKind,
  defaultVideoGenerationModels,
  videoGenerationModelIds,
  type CodexProviderConfig,
  type AliyunOssConfig,
  type AliyunSpeechConfig,
  type CreatorServicesCapabilitiesResponse,
  type CreatorServicesConfig,
  type CreatorServicesCredentialField,
  type CreatorTranscriptionProvider,
  type CreatorTranscriptionProviderCapability,
  type KlingAiConfig,
  type OpenAiCompatibleConfig,
  type VolcengineAsrConfig,
  type VolcengineTtsConfig,
  volcengineTtsUsesApiKey
} from '@opencreator/protocol';
import {
  AudioLines,
  Check,
  ChevronDown,
  CircleAlert,
  Clapperboard,
  Cloud,
  Eye,
  EyeOff,
  HardDriveDownload,
  Image,
  Languages,
  LoaderCircle,
  Mic2,
  RotateCcw,
  Save,
  Send
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { readTranslationContinuation, saveTranslationContinuation, ttsServiceConfigured } from '../dashboard/video-translation-continuation.js';
import { useConfirmDialog } from '../../components/dialogs/ConfirmDialogProvider.js';
import { TtsVoicePicker } from '../../components/tts/TtsVoicePicker.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { CreatorServicesSettingsService } from '../../services/creator-services-service.js';
import type { ConnectionService } from '../../services/connection-service.js';
import { IssueList } from '../issues/IssuePresenter.js';
import { usePageIssueState } from '../issues/page-issue-state.js';
import { inferLlmProviderId, llmProviderOptions } from './llm-provider-selection.js';
import './creator-services-settings.css';

const CodexImageStatusNotice = lazy(async () => {
  const module = await import('./CodexImageStatusNotice.js');
  return { default: module.CodexImageStatusNotice };
});

export type CreatorServicesSection = 'text' | 'transcription' | 'tts' | 'image' | 'video' | 'publishing';
type ModelSettingsService = Pick<ConnectionService, 'getCodexProvider' | 'updateCodexProvider'> & {
  getCodexModels?: ConnectionService['getCodexModels'];
};
type ModelFieldErrors = Partial<Record<'baseUrl' | 'apiKey' | 'model' | 'proxy', string>>;
type TextModelMode = 'codex' | 'custom';

export function CreatorServicesSettingsView(props: {
  connected: boolean;
  service: CreatorServicesSettingsService | null;
  modelService?: ModelSettingsService | null;
  initialSection?: CreatorServicesSection;
  initialTextField?: 'baseUrl' | 'model' | 'apiKey';
  onTextSaved?(): void;
  modeControls?: ReactNode;
  onReturnToTranslation?(): void;
}) {
  const l = useLocalizedCopy();
  const confirm = useConfirmDialog();
  const [activeSection, setActiveSection] = useState<CreatorServicesSection>(
    props.initialSection ?? 'text'
  );
  const [config, setConfig] = useState<CreatorServicesConfig>();
  const [savedImageProvider, setSavedImageProvider] = useState<CreatorServicesConfig['image']['provider']>();
  const [capabilities, setCapabilities] = useState<CreatorServicesCapabilitiesResponse>();
  const [modelProvider, setModelProvider] = useState<CodexProviderConfig>();
  const [textModelMode, setTextModelMode] = useState<TextModelMode>('codex');
  const [modelProviderId, setModelProviderId] = useState('custom');
  const [runtimeModelIds, setRuntimeModelIds] = useState<string[]>([]);
  const [modelBaseUrl, setModelBaseUrl] = useState('');
  const [modelName, setModelName] = useState('');
  const [modelApiKey, setModelApiKey] = useState('');
  const [configuredCredentials, setConfiguredCredentials] = useState<ReadonlySet<CreatorServicesCredentialField>>(new Set());
  const [clearCredentials, setClearCredentials] = useState<ReadonlySet<CreatorServicesCredentialField>>(new Set());
  const [savedTranscriptionSelection, setSavedTranscriptionSelection] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string>();
  const [modelFieldErrors, setModelFieldErrors] = useState<ModelFieldErrors>({});
  const [notice, setNotice] = useState<string>();
  const [reloadToken, setReloadToken] = useState(0);
  const pageIssues = usePageIssueState('settings-creator-services');
  const settingsRoot = useRef<HTMLElement>(null);
  useEffect(() => {
    if (loading || !props.initialTextField || activeSection !== 'text') return;
    const field = { baseUrl: 'base-url', model: 'model', apiKey: 'api-key' }[props.initialTextField];
    settingsRoot.current?.querySelector<HTMLElement>(`#llm-${field}`)?.focus();
  }, [loading, props.initialTextField, activeSection]);

  useEffect(() => {
    if (props.initialSection !== undefined) setActiveSection(props.initialSection);
  }, [props.initialSection]);

  useEffect(() => {
    let active = true;
    if (!props.connected || props.service === null) {
      setLoading(false);
      setConfig(undefined);
      setCapabilities(undefined);
      setModelProvider(undefined);
      pageIssues.clearIssues();
      return () => {
        active = false;
      };
    }
    setLoading(true);
    setValidationError(undefined);
    void Promise.allSettled([
      props.service.getConfig(),
      props.service.getCapabilities(),
      props.service.getCodexModelStatus?.() ?? props.modelService?.getCodexProvider()
        ?? Promise.reject(new Error('Model provider configuration is unavailable'))
      ,props.modelService?.getCodexModels?.()
        ?? Promise.reject(new Error('Model catalog is unavailable'))
      ,props.service.getLocalVideoConfig?.() ?? Promise.resolve(undefined)
    ])
      .then(([configResult, capabilitiesResult, providerResult, modelsResult, localVideoResult]) => {
        if (!active) return;
        if (configResult.status === 'rejected' || capabilitiesResult.status === 'rejected') {
          setConfig(undefined);
          setCapabilities(undefined);
          pageIssues.captureOperationFailure(
            'settings.creator-services.load',
            configResult.status === 'rejected'
              ? configResult.reason
              : capabilitiesResult.status === 'rejected'
                ? capabilitiesResult.reason
                : undefined,
            l('无法读取 AI 服务配置，请重试。', 'Could not load AI service settings. Try again.'),
            { retryable: true }
          );
          return;
        }
        pageIssues.resolveOperation('settings.creator-services.load');
        const response = configResult.value;
        const localVideo = localVideoResult.status === 'fulfilled' ? localVideoResult.value : undefined;
        const displayedConfig = localVideo ? { ...response.config, video: localVideo.config.video } : response.config;
        setRuntimeModelIds(modelsResult.status === 'fulfilled'
          ? modelsResult.value.models.map(model => model.model)
          : []);
        setConfig(displayedConfig);
        setSavedImageProvider(response.config.image.provider);
        setTextModelMode(response.config.llm.source);
        setCapabilities(capabilitiesResult.value);
        setConfiguredCredentials(new Set([
          ...response.configuredCredentials.filter(field => !field.startsWith('video.')),
          ...(localVideo?.configuredCredentials ?? response.configuredCredentials).filter(field => field.startsWith('video.'))
        ]));
        setClearCredentials(new Set());
        setSavedTranscriptionSelection(transcriptionSelection(response.config));
        const useLegacyTextModel = response.config.llm.source === 'custom';
        if (providerResult.status === 'fulfilled') {
          const provider = providerResult.value;
          setModelProvider(provider);
          setModelProviderId(inferLlmProviderId(
            useLegacyTextModel ? response.config.llm.baseUrl : provider.baseUrl,
            useLegacyTextModel ? response.config.llm.model : provider.model
          ));
          setModelBaseUrl(useLegacyTextModel ? response.config.llm.baseUrl : provider.baseUrl);
          setModelName(useLegacyTextModel ? response.config.llm.model : provider.model);
          pageIssues.resolveOperation('settings.creator-services.load-model-provider');
        } else {
          setModelProvider(undefined);
          setModelProviderId('custom');
          setModelBaseUrl(response.config.llm.baseUrl);
          setModelName(response.config.llm.model);
          if (props.service?.getCodexModelStatus !== undefined || props.modelService != null) {
            pageIssues.captureOperationFailure(
              'settings.creator-services.load-model-provider',
              providerResult.reason,
              l(
                '模型服务暂不可用，语音、图像和视频服务仍可正常配置。',
                'The model provider is unavailable. Speech, image, and video services can still be configured.'
              ),
              { retryable: true }
            );
          }
        }
        if (modelsResult.status === 'fulfilled') {
          pageIssues.resolveOperation('settings.creator-services.load-models');
        } else if (props.modelService?.getCodexModels !== undefined) {
          pageIssues.captureOperationFailure(
            'settings.creator-services.load-models',
            modelsResult.reason,
            l('无法读取模型列表，仍可手动填写模型。', 'Could not load the model list. You can still enter a model manually.'),
            { retryable: true }
          );
        }
        setModelApiKey('');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    pageIssues.captureOperationFailure,
    pageIssues.clearIssues,
    pageIssues.resolveOperation,
    props.connected,
    props.modelService,
    props.service,
    reloadToken
  ]);

  const sections: Array<{
    id: CreatorServicesSection;
    label: string;
    icon: typeof Languages;
  }> = [
    { id: 'text', label: l('模型服务', 'Models'), icon: Languages },
    { id: 'transcription', label: l('语音识别', 'Transcription'), icon: Mic2 },
    { id: 'tts', label: l('配音服务', 'Voice'), icon: AudioLines },
    { id: 'image', label: l('图像生成', 'Images'), icon: Image },
    { id: 'video', label: l('视频生成', 'Video'), icon: Clapperboard },
    { id: 'publishing', label: l('发布', 'Publishing'), icon: Send }
  ];

  function updateConfig(mutator: (draft: CreatorServicesConfig) => void) {
    setConfig(current => {
      const next = structuredClone(current ?? createDefaultCreatorServicesConfig());
      mutator(next);
      return next;
    });
    setModelFieldErrors({});
    setValidationError(undefined);
    setNotice(undefined);
  }

  function setCredentialCleared(field: CreatorServicesCredentialField, cleared: boolean) {
    setClearCredentials(current => {
      const next = new Set(current);
      if (cleared) next.add(field);
      else next.delete(field);
      return next;
    });
  }

  async function save() {
    if (config === undefined || capabilities === undefined || props.service === null) return;
    const selectedCapability = transcriptionCapability(
      capabilities,
      config.transcription.provider
    );
    if (selectedCapability?.available !== true) {
      setValidationError(l(
        '当前 Runtime 不支持已选语音识别服务，请重新选择后保存。',
        'The selected transcription provider is unavailable on this Runtime. Choose another provider before saving.'
      ));
      return;
    }
    if (
      selectedCapability?.kind === 'local'
      && transcriptionSelection(config) !== savedTranscriptionSelection
    ) {
      const confirmed = await confirm({
        title: l('启用本地语音识别', 'Enable local transcription'),
        description: l(
          `保存后，KrillinAI 下次启动时会检查并按需下载 ${transcriptionProviderLabel(config.transcription.provider, l)} ${selectedTranscriptionModel(config)}。首次准备可能需要较长时间。`,
          `After saving, KrillinAI will check and download ${transcriptionProviderLabel(config.transcription.provider, l)} ${selectedTranscriptionModel(config)} when it next starts. Initial preparation may take a while.`
        ),
        confirmLabel: l('保存并启用', 'Save and enable')
      });
      if (!confirmed) return;
    }
    if (activeSection === 'text') {
      const fieldErrors = textModelMode === 'custom'
        ? validateModelFields(modelBaseUrl, modelName, modelApiKey, config.proxy, l)
        : validateModelFields('', 'codex', '', config.proxy, l);
      setModelFieldErrors(fieldErrors);
      if (Object.keys(fieldErrors).length > 0) {
        setValidationError(l(
          '模型服务配置有误，请修改标出的字段。',
          'The model provider settings are invalid. Fix the highlighted fields.'
        ));
        return;
      }
    }
    setSaving(true);
    setValidationError(undefined);
    setNotice(undefined);
    const savingStage: 'model' | 'services' = activeSection === 'text' ? 'model' : 'services';
    try {
      let nextConfig = structuredClone(config);
      if (activeSection === 'text') {
        if (textModelMode === 'codex') {
          nextConfig.llm = { ...nextConfig.llm, apiKey: '', source: 'codex' };
        } else {
          nextConfig.llm = {
            ...nextConfig.llm,
            baseUrl: modelBaseUrl,
            apiKey: modelApiKey,
            model: modelName,
            source: 'custom'
          };
        }
      }
      const credentialsToClear = [...clearCredentials];
      const response = activeSection === 'video' && props.service.saveLocalVideoConfig
        ? await props.service.saveLocalVideoConfig(nextConfig.video, credentialsToClear.filter(field => field.startsWith('video.')))
        : credentialsToClear.length === 0
          ? await props.service.saveConfig(nextConfig)
          : await props.service.saveConfig(nextConfig, credentialsToClear);
      const savedConfig = activeSection === 'video' && props.service.saveLocalVideoConfig
        ? { ...nextConfig, video: response.config.video } : response.config;
      setConfig(savedConfig);
      setSavedImageProvider(savedConfig.image.provider);
      setConfiguredCredentials(current => new Set(activeSection === 'video' && props.service?.saveLocalVideoConfig
        ? [...[...current].filter(field => !field.startsWith('video.')), ...response.configuredCredentials.filter(field => field.startsWith('video.'))]
        : response.configuredCredentials));
      setClearCredentials(new Set());
      setSavedTranscriptionSelection(transcriptionSelection(savedConfig));
      pageIssues.resolveOperation('settings.creator-services.save');
      setNotice(l('配置已安全保存', 'Settings saved securely'));
      if (activeSection === 'text') props.onTextSaved?.();
      const pending = readTranslationContinuation();
      if (activeSection === 'tts' && props.onReturnToTranslation && pending?.status === 'configure') {
        if (!ttsServiceConfigured(response, response.config.tts.provider)) {
          setValidationError(l('请填写所选配音服务的必需凭据后继续。', 'Enter the required credentials for the selected dubbing service to continue.'));
          return;
        }
        saveTranslationContinuation({ ...pending, status: 'ready' });
        props.onReturnToTranslation();
      }
    } catch (cause) {
      const message = readableSaveError(cause, l);
      const field = modelFieldFromError(message);
      if (activeSection === 'text' && savingStage === 'model' && field !== undefined) {
        setModelFieldErrors({ [field]: modelFieldFailure(field, l) });
      }
      pageIssues.captureOperationFailure(
        'settings.creator-services.save',
        cause,
        savingStage === 'model'
          ? l('模型服务保存失败，请检查标出的字段后重试。', 'Could not save the model provider. Check the highlighted fields and retry.')
          : l('创作服务保存失败，请检查配置后重试。', 'Could not save creator services. Check the settings and retry.'),
        { retryable: true }
      );
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (props.service === null) return;
    const confirmed = await confirm({
      title: l('恢复默认配置', 'Restore default settings'),
      description: l(
        '这会清除语音、图像、视频和发布服务的 Key 与设置；模型服务配置会保留。',
        'This clears speech, image, video, and publishing service keys and settings. The model provider configuration is kept.'
      ),
      confirmLabel: l('恢复默认', 'Restore defaults'),
      destructive: true
    });
    if (!confirmed) return;
    setSaving(true);
    setValidationError(undefined);
    setNotice(undefined);
    try {
      const response = await props.service.resetConfig();
      setConfig(response.config);
      setSavedImageProvider(response.config.image.provider);
      setConfiguredCredentials(new Set(response.configuredCredentials));
      setSavedTranscriptionSelection(transcriptionSelection(response.config));
      pageIssues.resolveOperation('settings.creator-services.reset');
      setNotice(l('已恢复默认配置', 'Default settings restored'));
    } catch (cause) {
      pageIssues.captureOperationFailure(
        'settings.creator-services.reset',
        cause,
        l('无法恢复默认配置，请重试。', 'Could not restore default settings. Try again.')
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section ref={settingsRoot} className="settings-section creator-services-settings" aria-labelledby="creator-services-title">
      <header className="creator-services-header">
        <div>
          <h1 id="creator-services-title">{l('AI 服务', 'AI Services')}</h1>
          <p>{l(
            '配置文本、语音、图像和视频生成使用的模型服务。',
            'Configure the model services used for text, speech, image, and video generation.'
          )}</p>
        </div>
      </header>

      {props.modeControls}

      <div className="creator-services-tabs" role="tablist" aria-label={l('AI 服务分类', 'AI service categories')}>
        {sections.map(section => {
          const Icon = section.icon;
          return (
            <button
              key={section.id}
              type="button"
              role="tab"
              aria-selected={activeSection === section.id}
              aria-controls={`creator-services-panel-${section.id}`}
              onClick={() => setActiveSection(section.id)}
            >
              <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
              {section.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="creator-services-state">
          <LoaderCircle className="creator-services-spinner" size={18} aria-hidden="true" />
          {l('正在读取配置', 'Loading settings')}
        </div>
      ) : !props.connected || props.service === null ? (
        <div className="creator-services-state">
          {l('连接本地 Runtime 后即可管理 AI 服务配置。', 'Connect the local Runtime to manage AI service settings.')}
        </div>
      ) : config === undefined || capabilities === undefined ? (
        <div className="creator-services-state">
          {l('配置暂不可用', 'Settings are unavailable')}
        </div>
      ) : (
        <form
          className="creator-services-form"
          id={`creator-services-panel-${activeSection}`}
          role="tabpanel"
          onSubmit={event => {
            event.preventDefault();
            void save();
          }}
        >
          {activeSection === 'text' ? (
            <TextModelSettings
              config={config}
              update={updateConfig}
              configuredCredentials={configuredCredentials}
              provider={modelProvider}
              mode={textModelMode}
              onModeChange={setTextModelMode}
              baseUrl={modelBaseUrl}
              model={modelName}
              apiKey={modelApiKey}
              fieldErrors={modelFieldErrors}
              onProviderChange={value => {
                setModelBaseUrl(value.baseUrl);
                setModelName(value.model);
                setModelApiKey(value.apiKey);
                setModelFieldErrors({});
                setValidationError(undefined);
                setNotice(undefined);
              }}
              providerId={modelProviderId}
              runtimeModelIds={runtimeModelIds}
              onProviderIdChange={id => {
                const preset = creatorProviderCatalogById.llm[id];
                if (preset === undefined) return;
                setModelProviderId(id);
                setModelBaseUrl(preset.defaultBaseUrl ?? '');
                setModelName(preset.models[0]?.id ?? '');
                setModelApiKey('');
                setModelFieldErrors({});
                setValidationError(undefined);
                setNotice(undefined);
              }}
            />
          ) : null}
          {activeSection === 'transcription' ? (
            <TranscriptionSettings
              config={config}
              update={updateConfig}
              configuredCredentials={configuredCredentials}
              capabilities={capabilities}
              onCredentialClearChange={setCredentialCleared}
            />
          ) : null}
          {activeSection === 'tts' ? (
            <TtsSettings
              config={config}
              update={updateConfig}
              configuredCredentials={configuredCredentials}
              service={props.service}
              onCredentialClearChange={setCredentialCleared}
            />
          ) : null}
          {activeSection === 'image' ? (
            <ImageSettings config={config} update={updateConfig} configuredCredentials={configuredCredentials} service={props.service} enabled={savedImageProvider === config.image.provider} />
          ) : null}
          {activeSection === 'video' ? (
            <VideoSettings config={config} update={updateConfig} configuredCredentials={configuredCredentials} />
          ) : null}
          {activeSection === 'publishing' ? (
            <PublishingSettings config={config} update={updateConfig} configuredCredentials={configuredCredentials} />
          ) : null}

          <footer className="creator-services-actions">
            <div aria-live="polite">
              {validationError ? <p className="settings-error" role="alert">{validationError}</p> : null}
              {notice ? <p className="settings-notice">{notice}</p> : null}
            </div>
            <button
              className="settings-secondary-button"
              type="button"
              disabled={saving}
              onClick={() => void reset()}
            >
              <RotateCcw size={15} aria-hidden="true" />
              {l('恢复默认', 'Restore defaults')}
            </button>
            <button
              className="settings-primary-button"
              type="submit"
              disabled={
                saving
                || (
                  activeSection === 'text'
                  && textModelMode === 'codex'
                  && modelProvider === undefined
                )
              }
            >
              {saving ? (
                <LoaderCircle className="creator-services-spinner" size={15} aria-hidden="true" />
              ) : (
                <Save size={15} aria-hidden="true" />
              )}
              {saving ? l('保存中', 'Saving') : activeSection === 'tts' && props.onReturnToTranslation && readTranslationContinuation()?.status === 'configure'
                ? l('保存并继续配音合成', 'Save and continue composing') : l('保存配置', 'Save settings')}
            </button>
          </footer>
        </form>
      )}
      <IssueList
        issues={pageIssues.issues}
        actions={{ retryOperations: {
          'settings.creator-services.load': () => setReloadToken(value => value + 1),
          'settings.creator-services.load-model-provider': () => setReloadToken(value => value + 1),
          'settings.creator-services.load-models': () => setReloadToken(value => value + 1),
          'settings.creator-services.save': save
        } }}
        onDismiss={pageIssues.dismissIssue}
      />
    </section>
  );
}

function TextModelSettings(props: SettingsGroupProps & {
  provider?: CodexProviderConfig;
  mode: TextModelMode;
  onModeChange(value: TextModelMode): void;
  baseUrl: string;
  model: string;
  apiKey: string;
  error?: string;
  fieldErrors: ModelFieldErrors;
  onProviderChange(value: OpenAiCompatibleConfig): void;
  providerId: string;
  runtimeModelIds: readonly string[];
  onProviderIdChange(value: string): void;
}) {
  const l = useLocalizedCopy();
  const legacyApiKeyConfigured = props.config.llm.source === 'custom'
    && props.configuredCredentials.has('llm.apiKey');
  const providerApiKeyConfigured = props.provider?.apiKeyConfigured === true;
  const codexAvailable = props.provider !== undefined
    && (props.provider.authentication === 'chatgpt' || providerApiKeyConfigured);
  const textTasksAvailable = props.mode === 'codex'
    ? codexAvailable
    : legacyApiKeyConfigured || props.apiKey.trim().length > 0;
  const selectedModeAvailable = props.mode === 'codex' ? codexAvailable : textTasksAvailable;
  const TextTaskStatusIcon = textTasksAvailable ? Check : CircleAlert;
  const modelCredentials = legacyApiKeyConfigured
    ? new Set<CreatorServicesCredentialField>(['llm.apiKey'])
    : new Set<CreatorServicesCredentialField>();
  return (
    <>
      <SettingsFieldset
        title={l('模型服务', 'Model provider')}
        description={l(
          '选择使用本机 Codex，或继续配置独立的 OpenAI 兼容模型服务。',
          'Use the local Codex runtime or configure a separate OpenAI-compatible model service.'
        )}
      >
        <div className="creator-services-segmented is-wide" role="group" aria-label={l('文本任务运行方式', 'Text task execution mode')}>
          <button
            type="button"
            aria-pressed={props.mode === 'codex'}
            onClick={() => props.onModeChange('codex')}
          >
            {l('Codex 本机运行时', 'Local Codex runtime')}
          </button>
          <button
            type="button"
            aria-pressed={props.mode === 'custom'}
            onClick={() => props.onModeChange('custom')}
          >
            {l('自定义模型服务', 'Custom model service')}
          </button>
        </div>
        {props.mode === 'custom' ? <label className="creator-services-field is-wide">
          <span>{l('供应商', 'Provider')}</span>
          <AppSelect value={props.providerId} onChange={event => props.onProviderIdChange(event.target.value)}>
            {llmProviderOptions.map(provider => (
              <option key={provider.id} value={provider.id}>{provider.label}</option>
            ))}
          </AppSelect>
        </label> : null}
        {props.mode === 'custom' ? <OpenAiFields
          id="llm"
          credential="llm.apiKey"
          configuredCredentials={modelCredentials}
          value={{
            baseUrl: props.baseUrl,
            apiKey: props.apiKey,
            model: props.model
          }}
          modelPlaceholder="gpt-6.3-astra"
          modelSuggestions={props.providerId === 'openai' && props.runtimeModelIds.length > 0
            ? [...new Set([
                ...(creatorProviderCatalogById.llm.openai?.models.map(model => model.id) ?? []),
                ...props.runtimeModelIds
              ])]
            : creatorProviderCatalogById.llm[props.providerId]?.models.map(model => model.id)}
          errors={props.fieldErrors}
          onChange={props.onProviderChange}
        /> : (
          <p className="creator-services-runtime-note">
            {props.provider === undefined
              ? l('未检测到可用的本机 Codex Runtime', 'No local Codex runtime was detected')
              : props.provider.authentication === 'chatgpt'
              ? l('已连接本机 Codex · ChatGPT 登录', 'Local Codex connected · ChatGPT sign-in')
              : l(`已连接本机 Codex · ${props.provider.model || 'Runtime'}`, `Local Codex connected · ${props.provider.model || 'Runtime'}`)}
          </p>
        )}
        <div className="creator-services-model-status is-wide" role="status">
          <span className={selectedModeAvailable ? '' : 'is-warning'}>
            <TextTaskStatusIcon size={15} aria-hidden="true" />
            {textTasksAvailable
              ? l('文本任务可用', 'Text tasks ready')
              : props.mode === 'codex'
                ? l('本机 Codex 尚未配置', 'Local Codex is not configured')
                : l('文本任务需要 API Key', 'Text tasks require an API key')}
          </span>
        </div>
        {props.mode === 'codex' && props.config.llm.source === 'codex' && codexAvailable ? (
          <p className="creator-services-inline-note">{l(
            '已自动启用本机 Codex，无需保存即可使用。手动更改服务后，请保存配置。',
            'Local Codex is enabled automatically and ready without saving. Save settings after changing the service.',
            'Lokala Codex aktiveras automatiskt och kan användas utan att spara. Spara inställningarna efter att du bytt tjänst.'
          )}</p>
        ) : null}
        {props.error === undefined ? null : (
          <p className="creator-services-inline-note is-warning" role="alert">
            {props.error}
          </p>
        )}
      </SettingsFieldset>
    </>
  );
}

function validateModelFields(
  baseUrl: string,
  model: string,
  apiKey: string,
  proxy: string,
  l: (zh: string, en: string) => string
): ModelFieldErrors {
  const errors: ModelFieldErrors = {};
  if (model.trim().length === 0) {
    errors.model = l('模型不能为空', 'Model is required');
  }
  if (baseUrl.trim().length > 0 && !isHttpUrl(baseUrl)) {
    errors.baseUrl = l(
      '请输入有效的 HTTP 或 HTTPS 地址',
      'Enter a valid HTTP or HTTPS URL'
    );
  }
  if (apiKey.length > 0 && apiKey.trim().length === 0) {
    errors.apiKey = l('API Key 不能只包含空格', 'API Key cannot contain only spaces');
  }
  if (proxy.trim().length > 0 && !isHttpUrl(proxy)) {
    errors.proxy = l(
      '请输入有效的 HTTP 或 HTTPS 代理地址',
      'Enter a valid HTTP or HTTPS proxy URL'
    );
  }
  return errors;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function readableSaveError(
  cause: unknown,
  l: (zh: string, en: string) => string
): string {
  if (cause instanceof Error && cause.message.trim().length > 0) return cause.message;
  return l('本地 Runtime 未返回具体原因', 'The local Runtime did not return a reason');
}

function modelFieldFromError(message: string): keyof ModelFieldErrors | undefined {
  const normalized = message.toLowerCase();
  if (normalized.includes('base url') || normalized.includes('baseurl')) return 'baseUrl';
  if (normalized.includes('api key') || normalized.includes('apikey')) return 'apiKey';
  if (normalized.includes('proxy') || normalized.includes('代理')) return 'proxy';
  if (normalized.includes('model') || normalized.includes('模型')) return 'model';
  return undefined;
}

function modelFieldFailure(
  field: keyof ModelFieldErrors,
  l: (zh: string, en: string) => string
): string {
  if (field === 'baseUrl') return l('请检查 Base URL。', 'Check the Base URL.');
  if (field === 'apiKey') return l('请检查 API Key。', 'Check the API key.');
  if (field === 'proxy') return l('请检查代理地址。', 'Check the proxy URL.');
  return l('请检查模型名称。', 'Check the model name.');
}

function TranscriptionSettings(props: SettingsGroupProps & {
  capabilities: CreatorServicesCapabilitiesResponse;
  onCredentialClearChange(field: CreatorServicesCredentialField, cleared: boolean): void;
}) {
  const l = useLocalizedCopy();
  const provider = props.config.transcription.provider;
  const [funasrTest, setFunasrTest] = useState<string>();
  const selectedCapability = transcriptionCapability(props.capabilities, provider);
  const mode = selectedCapability?.kind
    ?? (isLocalTranscriptionProvider(provider) ? 'local' : 'cloud');
  const availableCloudProviders = props.capabilities.transcription.providers.filter(
    candidate => candidate.kind === 'cloud' && candidate.available
  );
  const availableLocalProviders = props.capabilities.transcription.providers.filter(
    candidate => candidate.kind === 'local' && candidate.available
  );
  const visibleProviders = mode === 'cloud'
    ? availableCloudProviders
    : selectedCapability?.kind === 'local' && !selectedCapability.available
      ? [selectedCapability, ...availableLocalProviders]
      : availableLocalProviders;

  function selectMode(nextMode: 'cloud' | 'local') {
    const nextProvider = (nextMode === 'cloud'
      ? availableCloudProviders
      : availableLocalProviders)[0];
    if (nextProvider === undefined) return;
    props.update(config => {
      config.transcription.provider = nextProvider.provider;
    });
  }

  return (
    <SettingsFieldset
      title={l('语音识别', 'Speech transcription')}
      description={l(
        '选择实际需要语音识别时使用的服务。KrillinAI 会严格使用保存的配置，不会在云端与本地服务之间自动切换。',
        'Choose the provider used when speech recognition is actually required. KrillinAI follows the saved setting and never switches automatically between cloud and local providers.'
      )}
    >
      <p className="creator-services-runtime-note">
        {l('当前 Runtime', 'Current Runtime')}
        <strong>{formatRuntimeLabel(props.capabilities.platform, props.capabilities.arch)}</strong>
      </p>
      <TranscriptionModeField
        value={mode}
        localAvailable={availableLocalProviders.length > 0}
        onChange={selectMode}
      />
      <SelectField
        id="transcription-provider"
        label={l('语音识别服务', 'Transcription provider')}
        value={provider}
        options={visibleProviders.map(candidate => [
          candidate.provider,
          candidate.available
            ? transcriptionProviderLabel(candidate.provider, l)
            : l(
              `${transcriptionProviderLabel(candidate.provider, l)}（当前不可用）`,
              `${transcriptionProviderLabel(candidate.provider, l)} (unavailable)`
            )
        ] as [string, string])}
        onChange={value => props.update(config => {
          config.transcription.provider = value as CreatorTranscriptionProvider;
        })}
      />
      {selectedCapability?.available === false ? (
        <p className="creator-services-inline-note is-warning" role="alert">
          {l(
            `当前 ${formatRuntimeLabel(props.capabilities.platform, props.capabilities.arch)} 不支持 ${transcriptionProviderLabel(provider, l)} 的受控安装，请重新选择可用服务。`,
            `${transcriptionProviderLabel(provider, l)} cannot be installed by the current ${formatRuntimeLabel(props.capabilities.platform, props.capabilities.arch)} Runtime. Choose an available provider.`
          )}
        </p>
      ) : null}
      {provider === 'openai' ? (
        <>
          <OpenAiFields
            id="transcription-openai"
            credential="transcription.openai.apiKey"
            configuredCredentials={props.configuredCredentials}
            value={props.config.transcription.openai}
            modelPlaceholder="whisper-1"
            modelReadonly
            onChange={value => props.update(config => {
              config.transcription.openai = value;
            })}
          />
          {!props.configuredCredentials.has('transcription.openai.apiKey')
            && props.config.transcription.openai.apiKey.trim().length === 0 ? (
              <p className="creator-services-inline-note">
                {l(
                  'API Key 可以暂不填写。只有任务实际调用语音识别时才会提示配置；直接使用平台字幕的任务不会校验此 Key。',
                  'The API key may be left blank for now. It is requested only when a task actually calls speech recognition; tasks using platform captions do not validate it.'
                )}
              </p>
            ) : null}
        </>
      ) : null}
      {provider === 'faster-whisper' ? (
        <>
          <SelectField
            id="faster-whisper-model"
            label={l('本地模型', 'Local model')}
            value={props.config.transcription.fasterWhisper.model}
            options={(selectedCapability?.models ?? []).map(model => [model, model])}
            onChange={value => props.update(config => {
              config.transcription.fasterWhisper.model = value as 'tiny' | 'medium' | 'large-v2';
            })}
          />
          {selectedCapability?.gpuAcceleration ? (
            <ToggleField
              label={l('GPU 加速', 'GPU acceleration')}
              description={l('仅在当前设备已正确配置 CUDA 时开启。', 'Enable only when CUDA is configured correctly on this device.')}
              checked={props.config.transcription.enableGpuAcceleration}
              onChange={checked => props.update(config => {
                config.transcription.enableGpuAcceleration = checked;
              })}
            />
          ) : null}
        </>
      ) : null}
      {provider === 'whisperkit' ? (
        <ReadonlyModelField
          label={l('本地模型', 'Local model')}
          value={selectedCapability?.models[0] ?? props.config.transcription.whisperKit.model}
        />
      ) : null}
      {provider === 'whisper.cpp' ? (
        <SelectField
          id="whisper-cpp-model"
          label={l('本地模型', 'Local model')}
          value={props.config.transcription.whisperCpp.model}
          options={(selectedCapability?.models ?? []).map(model => [model, model])}
          onChange={value => props.update(config => {
            config.transcription.whisperCpp.model = value as 'tiny' | 'medium' | 'large-v2' | 'large-v3-turbo';
          })}
        />
      ) : null}
      {provider === 'aliyun' ? (
        <AliyunFields
          id="transcription-aliyun"
          credentialPrefix="transcription.aliyun"
          configuredCredentials={props.configuredCredentials}
          oss={props.config.transcription.aliyun.oss}
          speech={props.config.transcription.aliyun.speech}
          onOssChange={value => props.update(config => {
            config.transcription.aliyun.oss = value;
          })}
          onSpeechChange={value => props.update(config => {
            config.transcription.aliyun.speech = value;
          })}
        />
      ) : null}
      {provider === 'funasr' ? (
        <OpenAiFields id="transcription-funasr" credential="transcription.funasr.apiKey" configuredCredentials={props.configuredCredentials} value={props.config.transcription.funasr} modelPlaceholder="sensevoice" onChange={value => props.update(config => { config.transcription.funasr = { ...value, timeoutMs: config.transcription.funasr.timeoutMs }; })} />
      ) : null}
      {provider === 'funasr' ? <button type="button" className="secondary" onClick={() => { setFunasrTest('Testing…'); void props.service?.testTranscriptionConnection?.(props.config.transcription.funasr).then(result => setFunasrTest(`Connected · ${result.models.join(', ') || result.model}`)).catch(error => setFunasrTest(error instanceof Error ? error.message : 'Connection failed')); }}>Test connection</button> : null}
      {funasrTest ? <p className="creator-services-inline-note" role="status">{funasrTest}</p> : null}
      {provider === 'volcengine' ? (
        <>
          <VolcengineAsrFields
            configuredCredentials={props.configuredCredentials}
            value={props.config.transcription.volcengine}
            onChange={value => props.update(config => {
              config.transcription.volcengine = value;
            })}
            onAppIdClearChange={cleared => props.onCredentialClearChange(
              'transcription.volcengine.appId',
              cleared
            )}
          />
          <p className="creator-services-inline-note">
            {l(
              '豆包语音控制台：旧版填 App ID 和 Access Token，新版只填 API Key（App ID 留空）。录音文件识别、TTS V1 与 TTS V3 共用同一凭据，仅请求头字段名不同。',
              'Doubao Voice console: fill App ID plus Access Token for the old console, or leave App ID empty and use only the API Key for the new one. File recognition, TTS V1, and TTS V3 share that credential; only the HTTP field names differ.'
            )}
          </p>
        </>
      ) : null}
      {selectedCapability?.kind === 'local' && selectedCapability.available ? (
        <p className="creator-services-inline-note">
          {l(
            '保存后，KrillinAI 下次启动时会检查所选本地模型，缺失时才开始下载。未选择本地 Whisper 时不会下载。',
            'After saving, KrillinAI checks the selected local model the next time it starts and downloads it only if missing. No model is downloaded unless local Whisper is selected.'
          )}
        </p>
      ) : null}
      {selectedCapability?.kind === 'local' && selectedCapability.available
        ? <TranscriptionModelDetails capability={selectedCapability} model={selectedTranscriptionModel(props.config)} />
        : null}
    </SettingsFieldset>
  );
}

function TranscriptionModeField(props: {
  value: 'cloud' | 'local';
  localAvailable: boolean;
  onChange(value: 'cloud' | 'local'): void;
}) {
  const l = useLocalizedCopy();
  return (
    <div className="creator-services-field is-wide">
      <span>{l('运行方式', 'Mode')}</span>
      <div
        className="creator-services-segmented"
        role="group"
        aria-label={l('语音识别运行方式', 'Transcription mode')}
      >
        <button
          type="button"
          aria-pressed={props.value === 'cloud'}
          onClick={() => props.onChange('cloud')}
        >
          <Cloud size={16} aria-hidden="true" />
          {l('云端 API', 'Cloud API')}
        </button>
        <button
          type="button"
          aria-pressed={props.value === 'local'}
          disabled={!props.localAvailable && props.value !== 'local'}
          onClick={() => props.onChange('local')}
        >
          <HardDriveDownload size={16} aria-hidden="true" />
          {l('本地 Whisper', 'Local Whisper')}
        </button>
      </div>
    </div>
  );
}

function TtsSettings(props: SettingsGroupProps & {
  onCredentialClearChange(field: CreatorServicesCredentialField, cleared: boolean): void;
}) {
  const l = useLocalizedCopy();
  const provider = props.config.tts.provider;
  return (
    <SettingsFieldset
      title={l('配音服务', 'Dubbing and speech synthesis')}
      description={l(
        '统一配置视频翻译和文本转语音使用的服务商、模型与默认音色。',
        'Configure the provider, model, and default voice shared by video translation and Text to Speech.'
      )}
    >
      <SelectField
        id="tts-provider"
        label={l('服务商', 'Provider')}
        value={provider}
        options={[
          ['openai', 'OpenAI TTS'],
          ['minimax', 'MiniMax'],
          ['aliyun', l('阿里云百炼', 'Alibaba Cloud Model Studio')],
          ['volcengine', l('火山引擎', 'Volcengine')],
          ['edge-tts', 'Edge TTS']
        ]}
        onChange={value => props.update(config => {
          config.tts.provider = value as CreatorServicesConfig['tts']['provider'];
          const preset = creatorProviderOfKind('tts', value);
          if (preset?.defaultBaseUrl !== undefined && value !== 'edge-tts') {
            const target = config.tts[value as 'openai' | 'minimax' | 'aliyun'];
            target.baseUrl = target.baseUrl || preset.defaultBaseUrl;
            if (!target.model && preset.models[0] !== undefined) target.model = preset.models[0].id;
          }
        })}
      />
      {provider === 'openai' ? (
        <OpenAiFields
          id="tts-openai"
          credential="tts.openai.apiKey"
          configuredCredentials={props.configuredCredentials}
          value={props.config.tts.openai}
          modelPlaceholder="gpt-4o-mini-tts"
          modelSuggestions={creatorProviderOfKind('tts', 'openai-tts')?.models.map(model => model.id)}
          onChange={value => props.update(config => {
            config.tts.openai = { ...config.tts.openai, ...value };
          })}
        />
      ) : null}
      {provider === 'minimax' ? (
        <OpenAiFields
          id="tts-minimax"
          credential="tts.minimax.apiKey"
          configuredCredentials={props.configuredCredentials}
          value={props.config.tts.minimax}
          modelPlaceholder="speech-2.8-hd"
          modelSuggestions={creatorProviderOfKind('tts', 'minimax-tts')?.models.map(model => model.id)}
          baseUrlPlaceholder="https://api.minimax.io"
          onChange={value => props.update(config => {
            config.tts.minimax = { ...config.tts.minimax, ...value };
          })}
        />
      ) : null}
      {provider === 'aliyun' ? (
        <OpenAiFields
          id="tts-aliyun"
          credential="tts.aliyun.apiKey"
          configuredCredentials={props.configuredCredentials}
          value={props.config.tts.aliyun}
          modelPlaceholder="qwen3-tts-flash"
          modelSuggestions={creatorProviderOfKind('tts', 'aliyun-tts')?.models.map(model => model.id)}
          baseUrlPlaceholder="https://dashscope.aliyuncs.com/api/v1"
          onChange={value => props.update(config => {
            config.tts.aliyun = { ...config.tts.aliyun, ...value };
          })}
        />
      ) : null}
      {provider === 'volcengine' ? (
        <>
          <VolcengineTtsFields
            configuredCredentials={props.configuredCredentials}
            value={props.config.tts.volcengine}
            onAppIdClearChange={cleared => props.onCredentialClearChange(
              'tts.volcengine.appId',
              cleared
            )}
            onChange={value => props.update(config => {
              const previousModel = config.tts.volcengine.model;
              config.tts.volcengine = { ...config.tts.volcengine, ...value };
              if (value.model !== previousModel) {
                config.tts.volcengine.defaultVoiceId = defaultVoiceForVolcengineCluster(value.model);
              }
            })}
          />
          <p className="creator-services-inline-note">
            {l(
              '豆包语音 2.0 使用 API Key；旧版小模型使用 App ID 和 Access Token。可在音色列表选择官方音色，或填写克隆 Speaker ID（S_ 开头）。',
              'Doubao TTS 2.0 uses an API key. Legacy small models use an App ID and Access Token. Pick an official voice or enter a cloned Speaker ID starting with S_.'
            )}
          </p>
        </>
      ) : null}
      {provider !== 'edge-tts' ? (
        <div className="creator-services-tts-voice">
          <TtsVoicePicker
            id={`tts-${provider}-default-voice`}
            provider={provider}
            model={props.config.tts[provider].model}
            value={props.config.tts[provider].defaultVoiceId}
            service={props.service ?? null}
            allowCustomVoice={provider === 'volcengine'}
            onChange={voiceId => props.update(config => {
              config.tts[provider].defaultVoiceId = voiceId;
            })}
          />
        </div>
      ) : null}
      {provider === 'edge-tts' ? (
        <p className="creator-services-inline-note">
          {l('无需填写凭据。运行时会使用本地 Edge TTS 服务。', 'No credentials required. The Runtime will use the local Edge TTS service.')}
        </p>
      ) : null}
    </SettingsFieldset>
  );
}

function ImageSettings(props: SettingsGroupProps & {
  service: CreatorServicesSettingsService | null;
  enabled: boolean;
}) {
  const l = useLocalizedCopy();
  const provider = props.config.image.provider;
  return (
    <SettingsFieldset
      title={l('图像生成', 'Image generation')}
      description={l('选择本机 Codex 生图，或配置其他图像生成服务。', 'Use local Codex image generation or configure another image provider.')}
    >
      <SelectField
        id="image-provider"
        label={l('服务商', 'Provider')}
        value={provider}
        options={[
          ['codex-native', l('本机 Codex 生图', 'Local Codex image generation')],
          ['openai', 'GPT Image'],
          ['jimeng', l('即梦', 'Jimeng')],
          ['kling', l('可灵', 'Kling')],
          ['gemini', 'Gemini']
        ]}
        onChange={value => props.update(config => {
          const nextProvider = value as CreatorServicesConfig['image']['provider'];
          config.image.provider = nextProvider;
          if (nextProvider === 'codex-native') return;
          const preset = creatorProviderOfKind('image', nextProvider);
          const target = config.image[nextProvider];
          if (preset?.defaultBaseUrl !== undefined && !target.baseUrl) target.baseUrl = preset.defaultBaseUrl;
          if (!target.model && preset?.models[0] !== undefined) target.model = preset.models[0].id;
        })}
      />
      {provider === 'codex-native' ? (
        <Suspense fallback={<div className="creator-services-inline-note" role="status">{l('正在检查 Codex 生图配置…', 'Checking Codex image configuration…', 'Kontrollerar bildinställningar för Codex…')}</div>}>
          <CodexImageStatusNotice service={props.service} enabled={props.enabled} />
        </Suspense>
      ) : null}
      {provider === 'openai' ? <OpenAiFields id="image-openai" credential="image.openai.apiKey" configuredCredentials={props.configuredCredentials} value={props.config.image.openai} modelPlaceholder="gpt-image-2" modelSuggestions={creatorProviderOfKind('image', 'openai')?.models.map(model => model.id)} onChange={value => props.update(config => { config.image.openai = value; })} /> : null}
      {provider === 'jimeng' ? <OpenAiFields id="image-jimeng" credential="image.jimeng.apiKey" configuredCredentials={props.configuredCredentials} value={props.config.image.jimeng} modelPlaceholder="doubao-seedream-4-0-250828" modelSuggestions={creatorProviderOfKind('image', 'jimeng')?.models.map(model => model.id)} baseUrlPlaceholder="https://ark.cn-beijing.volces.com/api/v3" onChange={value => props.update(config => { config.image.jimeng = value; })} /> : null}
      {provider === 'kling' ? <KlingFields id="image-kling" accessKeyCredential="image.kling.accessKey" secretKeyCredential="image.kling.secretKey" configuredCredentials={props.configuredCredentials} value={props.config.image.kling} modelPlaceholder="kling-v2-1" modelSuggestions={creatorProviderOfKind('image', 'kling')?.models.map(model => model.id)} onChange={value => props.update(config => { config.image.kling = value; })} /> : null}
      {provider === 'gemini' ? <OpenAiFields id="image-gemini" credential="image.gemini.apiKey" configuredCredentials={props.configuredCredentials} value={props.config.image.gemini} modelPlaceholder="gemini-2.5-flash-image" modelSuggestions={creatorProviderOfKind('image', 'gemini')?.models.map(model => model.id)} baseUrlPlaceholder="https://generativelanguage.googleapis.com/v1beta" onChange={value => props.update(config => { config.image.gemini = value; })} /> : null}
    </SettingsFieldset>
  );
}

function VideoSettings(props: SettingsGroupProps) {
  const l = useLocalizedCopy();
  const provider = props.config.video.provider;
  return (
    <SettingsFieldset
      title={l('视频生成', 'Video generation')}
      description={l(
        '配置 Seedance、可灵或 Veo 视频生成服务，以及新任务使用的默认模型。',
        'Configure Seedance, Kling, or Veo video generation and the default model for new tasks.'
      )}
    >
      <SelectField
        id="video-provider"
        label={l('服务商', 'Provider')}
        value={provider}
        options={[
          ['seedance', 'Seedance'],
          ['kling', l('可灵', 'Kling')],
          ['veo', 'Gemini Omni Flash']
        ]}
        onChange={value => props.update(config => {
          const nextProvider = value as CreatorServicesConfig['video']['provider'];
          config.video.provider = nextProvider;
          const catalogId = nextProvider === 'kling' ? 'kling-video' : nextProvider;
          const preset = creatorProviderOfKind('video', catalogId);
          const target = config.video[nextProvider];
          if (preset?.defaultBaseUrl !== undefined && !target.baseUrl) target.baseUrl = preset.defaultBaseUrl;
          if (!target.model && preset?.models[0] !== undefined) target.model = preset.models[0].id;
        })}
      />
      {provider === 'seedance' ? <OpenAiFields id="video-seedance" credential="video.seedance.apiKey" configuredCredentials={props.configuredCredentials} value={props.config.video.seedance} modelLabel={l('默认模型', 'Default model')} modelPlaceholder={defaultVideoGenerationModels.seedance} modelSuggestions={videoGenerationModelIds.seedance} baseUrlPlaceholder="https://ark.cn-beijing.volces.com/api/v3" onChange={value => props.update(config => { config.video.seedance = value; })} /> : null}
      {provider === 'kling' ? <KlingFields id="video-kling" accessKeyCredential="video.kling.accessKey" secretKeyCredential="video.kling.secretKey" configuredCredentials={props.configuredCredentials} value={props.config.video.kling} modelLabel={l('默认模型', 'Default model')} modelPlaceholder={defaultVideoGenerationModels.kling} modelSuggestions={creatorProviderOfKind('video', 'kling-video')?.models.map(model => model.id)} onChange={value => props.update(config => { config.video.kling = value; })} /> : null}
      {provider === 'veo' ? <OpenAiFields id="video-veo" credential="video.veo.apiKey" configuredCredentials={props.configuredCredentials} value={props.config.video.veo} modelLabel={l('默认模型', 'Default model')} modelPlaceholder={defaultVideoGenerationModels.veo} modelReadonly baseUrlPlaceholder="https://generativelanguage.googleapis.com/v1beta" onChange={value => props.update(config => { config.video.veo = { ...value, model: defaultVideoGenerationModels.veo }; })} /> : null}
    </SettingsFieldset>
  );
}

function PublishingSettings(props: SettingsGroupProps) {
  const l = useLocalizedCopy();
  const uploadPost = props.config.publishing.uploadPost;
  return (
    <SettingsFieldset
      title={l('发布到社交平台', 'Publish to social platforms')}
      description={l(
        '通过 Upload-Post 将视频发布到 TikTok、Instagram、YouTube、LinkedIn、Facebook、X、Threads 和 Bluesky。先在 upload-post.com 创建 Profile 并连接账号，再填写 API Key 和 Profile 名称。每次发布都需要你在结果页确认。',
        'Publish finished videos to TikTok, Instagram, YouTube, LinkedIn, Facebook, X, Threads, and Bluesky through Upload-Post. Create a profile at upload-post.com, connect your accounts to it, then enter the API key and profile name. Every publish needs your confirmation on the results page.'
      )}
    >
      <PasswordField
        id="publishing-upload-post-api-key"
        label="Upload-Post API Key"
        value={uploadPost.apiKey}
        configured={props.configuredCredentials.has('publishing.uploadPost.apiKey')}
        onChange={apiKey => props.update(config => { config.publishing.uploadPost.apiKey = apiKey; })}
      />
      <TextField
        id="publishing-upload-post-profile"
        label={l('Profile 名称', 'Profile name')}
        value={uploadPost.profile}
        placeholder="my-brand"
        onChange={profile => props.update(config => { config.publishing.uploadPost.profile = profile; })}
      />
    </SettingsFieldset>
  );
}

type SettingsGroupProps = {
  config: CreatorServicesConfig;
  configuredCredentials: ReadonlySet<CreatorServicesCredentialField>;
  service?: CreatorServicesSettingsService | null;
  update(mutator: (draft: CreatorServicesConfig) => void): void;
};

function SettingsFieldset(props: { title: string; description: string; children: ReactNode }) {
  return (
    <fieldset className="creator-services-fieldset">
      <legend>{props.title}</legend>
      <p>{props.description}</p>
      <div className="creator-services-grid">{props.children}</div>
    </fieldset>
  );
}

function OpenAiFields(props: {
  id: string;
  credential: CreatorServicesCredentialField;
  configuredCredentials: ReadonlySet<CreatorServicesCredentialField>;
  value: OpenAiCompatibleConfig;
  modelPlaceholder: string;
  modelLabel?: string;
  modelSuggestions?: readonly string[];
  modelReadonly?: boolean;
  baseUrlPlaceholder?: string;
  errors?: ModelFieldErrors;
  onChange(value: OpenAiCompatibleConfig): void;
}) {
  const l = useLocalizedCopy();
  return (
    <>
      <TextField
        id={`${props.id}-base-url`}
        label={l('Base URL', 'Base URL')}
        value={props.value.baseUrl}
        placeholder={props.baseUrlPlaceholder ?? 'https://api.openai.com/v1'}
        error={props.errors?.baseUrl}
        onChange={baseUrl => props.onChange({ ...props.value, baseUrl })}
        wide
      />
      <PasswordField
        id={`${props.id}-api-key`}
        label="API Key"
        value={props.value.apiKey}
        configured={props.configuredCredentials.has(props.credential)}
        error={props.errors?.apiKey}
        onChange={apiKey => props.onChange({ ...props.value, apiKey })}
      />
      {props.modelReadonly ? (
        <ReadonlyModelField label={props.modelLabel ?? l('模型', 'Model')} value={props.modelPlaceholder} />
      ) : (
        <ModelField
          id={`${props.id}-model`}
          label={props.modelLabel ?? l('模型', 'Model')}
          value={props.value.model}
          placeholder={props.modelPlaceholder}
          suggestions={props.modelSuggestions}
          error={props.errors?.model}
          onChange={model => props.onChange({ ...props.value, model })}
        />
      )}
    </>
  );
}

function KlingFields(props: {
  id: string;
  accessKeyCredential: CreatorServicesCredentialField;
  secretKeyCredential: CreatorServicesCredentialField;
  configuredCredentials: ReadonlySet<CreatorServicesCredentialField>;
  value: KlingAiConfig;
  modelPlaceholder: string;
  modelLabel?: string;
  modelSuggestions?: readonly string[];
  onChange(value: KlingAiConfig): void;
}) {
  return (
    <>
      <TextField id={`${props.id}-base-url`} label="Base URL" value={props.value.baseUrl} placeholder="https://api-beijing.klingai.com" onChange={baseUrl => props.onChange({ ...props.value, baseUrl })} wide />
      <PasswordField id={`${props.id}-access-key`} label="Access Key" value={props.value.accessKey} configured={props.configuredCredentials.has(props.accessKeyCredential)} onChange={accessKey => props.onChange({ ...props.value, accessKey })} />
      <PasswordField id={`${props.id}-secret-key`} label="Secret Key" value={props.value.secretKey} configured={props.configuredCredentials.has(props.secretKeyCredential)} onChange={secretKey => props.onChange({ ...props.value, secretKey })} />
      <ModelField id={`${props.id}-model`} label={props.modelLabel ?? 'Model'} value={props.value.model} placeholder={props.modelPlaceholder} suggestions={props.modelSuggestions} onChange={model => props.onChange({ ...props.value, model })} />
    </>
  );
}

function VolcengineAsrFields(props: {
  configuredCredentials: ReadonlySet<CreatorServicesCredentialField>;
  value: VolcengineAsrConfig;
  onChange(value: VolcengineAsrConfig): void;
  onAppIdClearChange(cleared: boolean): void;
}) {
  const l = useLocalizedCopy();
  // The wire form is still decided by App ID presence, but that alone cannot
  // express intent: an empty App ID is both "newer-console API Key" and "legacy
  // mode, not filled in yet". The toggle carries that intent and drives which
  // fields are shown; the legacy headers only actually apply once an App ID is
  // present, which `legacyActive` reports separately.
  const hasAppId = props.value.appId.trim().length > 0
    || props.configuredCredentials.has('transcription.volcengine.appId');
  const [useLegacy, setUseLegacy] = useState(hasAppId);
  const legacyActive = useLegacy && hasAppId;
  return (
    <>
      <ToggleField
        label={l('使用旧版凭据', 'Use legacy credentials')}
        description={l(
          '关闭时使用新版控制台的单个 API Key（X-Api-Key）；开启后填写旧版控制台的 App ID 与 Access Token。',
          'Off uses the newer-console single API Key (X-Api-Key). On switches to the legacy console App ID and Access Token pair.'
        )}
        checked={useLegacy}
        onChange={next => {
          setUseLegacy(next);
          // Leaving legacy mode clears the App ID, which is what actually
          // selects the API Key wire form for the request.
          props.onAppIdClearChange(!next);
          if (!next) props.onChange({ ...props.value, appId: '' });
        }}
      />
      {useLegacy ? (
        <PasswordField
          id="transcription-volcengine-app-id"
          label="App ID"
          value={props.value.appId}
          configured={props.configuredCredentials.has('transcription.volcengine.appId')}
          onChange={appId => props.onChange({ ...props.value, appId })}
        />
      ) : null}
      <PasswordField
        id="transcription-volcengine-access-token"
        label={useLegacy ? 'Access Token' : 'API Key'}
        value={props.value.accessToken}
        configured={props.configuredCredentials.has('transcription.volcengine.accessToken')}
        onChange={accessToken => props.onChange({ ...props.value, accessToken })}
      />
      {useLegacy && !legacyActive ? (
        <p className="creator-services-inline-note">
          {l(
            '旧版模式需要 App ID 才会按旧版协议发送；App ID 留空时该凭据仍会作为新版 API Key 以 X-Api-Key 发送。',
            'Legacy mode only takes effect once an App ID is set; while it is empty the credential is still sent as a newer-console API Key via X-Api-Key.'
          )}
        </p>
      ) : null}
      <TextField
        id="transcription-volcengine-resource-id"
        label={l('资源 ID', 'Resource ID')}
        value={props.value.resourceId}
        placeholder="volc.seedasr.auc"
        onChange={resourceId => props.onChange({ ...props.value, resourceId })}
      />
      <TextField
        id="transcription-volcengine-base-url"
        label="Base URL"
        value={props.value.baseUrl}
        placeholder="https://openspeech.bytedance.com"
        onChange={baseUrl => props.onChange({ ...props.value, baseUrl })}
        wide
      />
    </>
  );
}

function VolcengineTtsFields(props: {
  configuredCredentials: ReadonlySet<CreatorServicesCredentialField>;
  value: VolcengineTtsConfig;
  onAppIdClearChange(cleared: boolean): void;
  onChange(value: VolcengineTtsConfig): void;
}) {
  const l = useLocalizedCopy();
  const supportsApiKey = volcengineTtsUsesApiKey(props.value.model);
  const hasAppId = props.value.appId.trim().length > 0
    || props.configuredCredentials.has('tts.volcengine.appId');
  const [useLegacy, setUseLegacy] = useState(hasAppId);
  const apiKeyActive = supportsApiKey && !useLegacy;
  return (
    <>
      <TextField
        id="tts-volcengine-base-url"
        label="Base URL"
        value={props.value.baseUrl}
        placeholder="https://openspeech.bytedance.com"
        onChange={baseUrl => props.onChange({ ...props.value, baseUrl })}
        wide
      />
      {supportsApiKey ? (
        <ToggleField
          label={l('使用旧版凭据', 'Use legacy credentials')}
          description={l(
            '关闭时使用新版控制台的单个 API Key（X-Api-Key）；开启后填写旧版控制台的 App ID 与 Access Token。',
            'Off uses the newer-console single API Key (X-Api-Key). On switches to the legacy console App ID and Access Token pair.'
          )}
          checked={useLegacy}
          onChange={next => {
            setUseLegacy(next);
            props.onAppIdClearChange(!next);
            if (!next) props.onChange({ ...props.value, appId: '' });
          }}
        />
      ) : null}
      {!supportsApiKey || useLegacy ? (
        <PasswordField
          id="tts-volcengine-app-id"
          label="App ID"
          value={props.value.appId}
          configured={props.configuredCredentials.has('tts.volcengine.appId')}
          onChange={appId => props.onChange({ ...props.value, appId })}
        />
      ) : null}
      <PasswordField
        id="tts-volcengine-access-token"
        label={apiKeyActive ? 'API Key' : 'Access Token'}
        value={props.value.accessToken}
        configured={props.configuredCredentials.has('tts.volcengine.accessToken')}
        onChange={accessToken => props.onChange({ ...props.value, accessToken })}
      />
      {supportsApiKey && useLegacy && !hasAppId ? (
        <p className="creator-services-inline-note">
          {l(
            '旧版模式需要 App ID 才会按旧版协议发送；App ID 留空时该凭据仍会作为新版 API Key 以 X-Api-Key 发送。',
            'Legacy mode only takes effect once an App ID is set; while it is empty the credential is still sent as a newer-console API Key via X-Api-Key.'
          )}
        </p>
      ) : null}
      <SelectField
        id="tts-volcengine-cluster"
        label={l('接口 / 集群', 'API / cluster')}
        value={props.value.model}
        options={volcengineClusterOptions(l, props.value.model)}
        onChange={model => props.onChange({ ...props.value, model })}
      />
    </>
  );
}

function AliyunFields(props: {
  id: string;
  credentialPrefix: 'transcription.aliyun';
  configuredCredentials: ReadonlySet<CreatorServicesCredentialField>;
  oss: AliyunOssConfig;
  speech: AliyunSpeechConfig;
  onOssChange(value: AliyunOssConfig): void;
  onSpeechChange(value: AliyunSpeechConfig): void;
}) {
  const l = useLocalizedCopy();
  return (
    <>
      <h3 className="creator-services-subheading">{l('OSS 存储', 'OSS storage')}</h3>
      {(['accessKeyId', 'accessKeySecret'] as const).map(field => (
        <PasswordField
          key={field}
          id={`${props.id}-oss-${field === 'accessKeyId' ? 'access-key-id' : 'access-key-secret'}`}
          label={field === 'accessKeyId' ? 'Access Key ID' : 'Access Key Secret'}
          value={props.oss[field]}
          configured={props.configuredCredentials.has(`${props.credentialPrefix}.oss.${field}` as CreatorServicesCredentialField)}
          onChange={value => props.onOssChange({ ...props.oss, [field]: value })}
        />
      ))}
      <PasswordField
        id={`${props.id}-oss-bucket`}
        label="Bucket"
        value={props.oss.bucket}
        onChange={bucket => props.onOssChange({ ...props.oss, bucket })}
      />
      <TextField
        id={`${props.id}-oss-region`}
        label={l('OSS 地域', 'OSS region')}
        value={props.oss.region}
        placeholder="cn-shanghai"
        onChange={region => props.onOssChange({ ...props.oss, region })}
      />
      <TextField
        id={`${props.id}-oss-endpoint`}
        label={l('OSS Endpoint（可选）', 'OSS endpoint (optional)')}
        value={props.oss.endpoint}
        placeholder={`https://oss-${props.oss.region || 'cn-shanghai'}.aliyuncs.com`}
        onChange={endpoint => props.onOssChange({ ...props.oss, endpoint })}
      />
      <p className="creator-services-inline-note">{l(
        '地域需与 Bucket 一致；Endpoint 留空时使用该地域的公网地址。填写时请使用不含 Bucket 的公网服务地址，供语音服务读取音频。',
        'Use the bucket region. Leave endpoint blank for its public endpoint, or enter a public service endpoint without the bucket name so the speech service can read the audio.'
      )}</p>
      <h3 className="creator-services-subheading">{l('语音服务', 'Speech service')}</h3>
      {(['accessKeyId', 'accessKeySecret', 'appKey'] as const).map(field => (
        <PasswordField
          key={field}
          id={`${props.id}-speech-${field === 'appKey' ? 'app-key' : field === 'accessKeyId' ? 'access-key-id' : 'access-key-secret'}`}
          label={field === 'appKey' ? 'App Key' : field === 'accessKeyId' ? 'Access Key ID' : 'Access Key Secret'}
          value={props.speech[field]}
          configured={props.configuredCredentials.has(`${props.credentialPrefix}.speech.${field}` as CreatorServicesCredentialField)}
          onChange={value => props.onSpeechChange({ ...props.speech, [field]: value })}
        />
      ))}
    </>
  );
}

function TextField(props: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  suggestions?: readonly string[];
  wide?: boolean;
  error?: string;
  onChange(value: string): void;
}) {
  return (
    <label className={props.wide ? 'creator-services-field is-wide' : 'creator-services-field'} htmlFor={props.id}>
      <span>{props.label}</span>
      <SuggestedInput
        id={props.id}
        aria-label={props.label}
        type="text"
        value={props.value}
        placeholder={props.placeholder}
        suggestions={props.suggestions ?? []}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={props.error === undefined ? undefined : true}
        aria-describedby={props.error === undefined ? undefined : `${props.id}-error`}
        onChange={props.onChange}
      />
      {props.error === undefined ? null : (
        <span id={`${props.id}-error`} className="creator-services-field-error">{props.error}</span>
      )}
    </label>
  );
}

function ModelField(props: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  suggestions?: readonly string[];
  error?: string;
  onChange(value: string): void;
}) {
  const l = useLocalizedCopy();
  const valueIsCustom = props.suggestions?.includes(props.value) !== true;
  const [customSelected, setCustomSelected] = useState(valueIsCustom);
  const showCustomInput = customSelected || valueIsCustom;
  const suggestionKey = props.suggestions?.join('\u0000') ?? '';
  useEffect(() => {
    if (props.suggestions?.includes(props.value) === true) setCustomSelected(false);
  }, [props.value, suggestionKey]);
  return (
    <label className="creator-services-field" htmlFor={props.id}>
      <span>{props.label}</span>
      {props.suggestions?.length ? (
        <AppSelect
          aria-label={props.label}
          value={showCustomInput ? '__custom__' : props.value}
          aria-invalid={props.error === undefined ? undefined : true}
          aria-describedby={props.error === undefined ? undefined : `${props.id}-error`}
          onChange={event => {
            if (event.target.value === '__custom__') {
              setCustomSelected(true);
              return;
            }
            setCustomSelected(false);
            props.onChange(event.target.value);
          }}
        >
          {props.suggestions.map(value => <option key={value} value={value}>{value}</option>)}
          <option value="__custom__">{l('自定义模型', 'Custom model')}</option>
        </AppSelect>
      ) : null}
      {(!props.suggestions?.length || showCustomInput) ? (
        <input
          id={props.id}
          aria-label={props.label}
          type="text"
          value={props.value}
          placeholder={props.placeholder}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={props.error === undefined ? undefined : true}
          aria-describedby={props.error === undefined ? undefined : `${props.id}-error`}
          onChange={event => props.onChange(event.target.value)}
        />
      ) : null}
      {props.error === undefined ? null : (
        <span id={`${props.id}-error`} className="creator-services-field-error">{props.error}</span>
      )}
    </label>
  );
}

function PasswordField(props: {
  id: string;
  label: string;
  value: string;
  configured?: boolean;
  error?: string;
  onChange(value: string): void;
}) {
  const l = useLocalizedCopy();
  const [visible, setVisible] = useState(false);
  return (
    <label className="creator-services-field" htmlFor={props.id}>
      <span>{props.label}</span>
      <span className="creator-services-secret-input">
        <input
          id={props.id}
          aria-label={props.label}
          type={visible ? 'text' : 'password'}
          value={props.value}
          placeholder={props.configured
            ? l('已配置，留空则保持', 'Configured; leave blank to keep')
            : l('输入密钥', 'Enter key')}
          spellCheck={false}
          autoComplete="new-password"
          aria-invalid={props.error === undefined ? undefined : true}
          aria-describedby={props.error === undefined ? undefined : `${props.id}-error`}
          onChange={event => props.onChange(event.target.value)}
        />
        <button
          type="button"
          aria-label={visible ? l('隐藏密钥', 'Hide key') : l('显示密钥', 'Show key')}
          title={visible ? l('隐藏密钥', 'Hide key') : l('显示密钥', 'Show key')}
          onClick={() => setVisible(current => !current)}
        >
          {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
      </span>
      {props.error === undefined ? null : (
        <span id={`${props.id}-error`} className="creator-services-field-error">{props.error}</span>
      )}
    </label>
  );
}

function SelectField(props: {
  id: string;
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange(value: string): void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedLabel = props.options.find(([value]) => value === props.value)?.[1] ?? props.value;
  const labelId = `${props.id}-label`;
  const listboxId = `${props.id}-listbox`;

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    });
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [open]);

  function select(value: string) {
    props.onChange(value);
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function moveOptionFocus(event: KeyboardEvent<HTMLElement>, direction: -1 | 1 | 'first' | 'last') {
    const options = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    if (options.length === 0) return;
    event.preventDefault();
    const currentIndex = options.indexOf(document.activeElement as HTMLElement);
    const nextIndex = direction === 'first'
      ? 0
      : direction === 'last'
        ? options.length - 1
        : (Math.max(0, currentIndex) + direction + options.length) % options.length;
    options[nextIndex]?.focus();
  }

  return (
    <div
      className="creator-services-field creator-services-select"
      ref={rootRef}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <span id={labelId}>{props.label}</span>
      <button
        ref={triggerRef}
        id={props.id}
        className="creator-services-select-trigger"
        type="button"
        role="combobox"
        aria-labelledby={labelId}
        aria-controls={listboxId}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen(current => !current)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span>{selectedLabel}</span>
        <ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={listboxId}
          className="creator-services-select-menu"
          role="listbox"
          aria-labelledby={labelId}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setOpen(false);
              triggerRef.current?.focus();
            } else if (event.key === 'ArrowDown') {
              moveOptionFocus(event, 1);
            } else if (event.key === 'ArrowUp') {
              moveOptionFocus(event, -1);
            } else if (event.key === 'Home') {
              moveOptionFocus(event, 'first');
            } else if (event.key === 'End') {
              moveOptionFocus(event, 'last');
            }
          }}
        >
          {props.options.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="option"
              aria-selected={value === props.value}
              onClick={() => select(value)}
            >
              <span>{label}</span>
              {value === props.value ? <Check size={15} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ReadonlyModelField(props: { label: string; value: string }) {
  return (
    <div className="creator-services-field">
      <span>{props.label}</span>
      <output>{props.value}</output>
    </div>
  );
}

function TranscriptionModelDetails(props: {
  capability: CreatorTranscriptionProviderCapability;
  model: string;
}) {
  const l = useLocalizedCopy();
  const diskBytes = props.capability.modelDetails?.[props.model]?.diskBytes;
  if (diskBytes === undefined) return null;
  return (
    <p className="creator-services-inline-note">
      {l(`本地执行 · 预计占用磁盘 ${formatDiskSize(diskBytes)}`, `Local execution · estimated disk usage ${formatDiskSize(diskBytes)}`)}
    </p>
  );
}

function formatDiskSize(bytes: number): string {
  const gibibytes = bytes / (1024 ** 3);
  return gibibytes >= 1 ? `${gibibytes.toFixed(2)} GiB` : `${(bytes / (1024 ** 2)).toFixed(0)} MiB`;
}

function ToggleField(props: {
  label: string;
  description?: string;
  checked: boolean;
  onChange(checked: boolean): void;
}) {
  return (
    <label className="creator-services-toggle">
      <span>
        <strong>{props.label}</strong>
        {props.description === undefined ? null : <small>{props.description}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={props.checked}
        onChange={event => props.onChange(event.target.checked)}
      />
    </label>
  );
}

type LocalizedCopy = (zh: string, en: string) => string;

function volcengineClusterOptions(
  l: LocalizedCopy,
  current: string
): Array<[string, string]> {
  const options: Array<[string, string]> = [
    ['volcano_tts', l('小模型 TTS（volcano_tts）', 'Small-model TTS (volcano_tts)')],
    ['seed-tts-2.0', l('豆包语音 2.0（推荐音质）', 'Doubao TTS 2.0 (recommended quality)')],
    ['seed-tts-1.0', l('豆包语音 1.0', 'Doubao TTS 1.0')],
    ['seed-icl-2.0', l('声音复刻 2.0', 'Voice clone 2.0')],
    ['seed-icl-1.0', l('声音复刻 1.0', 'Voice clone 1.0')],
    ['volcano_icl', l('声音复刻 ICL（V1）', 'Voice clone ICL (V1)')],
    ['volcano_icl_concurr', l('声音复刻 ICL 并发（V1）', 'Voice clone ICL concurrent (V1)')],
    ['seed-tts-1.0-concurr', l('豆包语音 1.0 并发', 'Doubao TTS 1.0 concurrent')],
    ['seed-icl-1.0-concurr', l('声音复刻 1.0 并发', 'Voice clone 1.0 concurrent')],
    ['volcano_mega', l('声音复刻 MEGA（旧）', 'Voice clone MEGA (legacy)')],
    ['volcano_mega_concurr', l('声音复刻 MEGA 并发（旧）', 'Voice clone MEGA concurrent (legacy)')]
  ];
  if (current && !options.some(([id]) => id === current)) {
    options.push([current, current]);
  }
  return options;
}

function defaultVoiceForVolcengineCluster(model: string): string {
  const normalized = model.trim() || 'volcano_tts';
  if (normalized.startsWith('seed-tts-2')) return 'zh_female_cancan_uranus_bigtts';
  if (normalized.startsWith('seed-tts-1')) return 'zh_female_tianmeitaozi_mars_bigtts';
  if (
    normalized.startsWith('seed-icl')
    || normalized.startsWith('volcano_icl')
    || normalized.startsWith('volcano_mega')
  ) {
    return '';
  }
  return 'BV001_streaming';
}

function transcriptionCapability(
  capabilities: CreatorServicesCapabilitiesResponse,
  provider: CreatorTranscriptionProvider
): CreatorTranscriptionProviderCapability | undefined {
  return capabilities.transcription.providers.find(candidate => (
    candidate.provider === provider
  ));
}

function isLocalTranscriptionProvider(provider: CreatorTranscriptionProvider): boolean {
  return provider === 'faster-whisper'
    || provider === 'whisperkit'
    || provider === 'whisper.cpp';
}

function transcriptionSelection(config: CreatorServicesConfig): string {
  return `${config.transcription.provider}:${selectedTranscriptionModel(config)}`;
}

function selectedTranscriptionModel(config: CreatorServicesConfig): string {
  switch (config.transcription.provider) {
    case 'openai':
      return config.transcription.openai.model;
    case 'faster-whisper':
      return config.transcription.fasterWhisper.model;
    case 'whisperkit':
      return config.transcription.whisperKit.model;
    case 'whisper.cpp':
      return config.transcription.whisperCpp.model;
    case 'aliyun':
      return '';
    case 'funasr':
      return config.transcription.funasr.model;
    case 'volcengine':
      return config.transcription.volcengine.resourceId;
  }
}

function transcriptionProviderLabel(
  provider: CreatorTranscriptionProvider,
  l: LocalizedCopy
): string {
  switch (provider) {
    case 'openai':
      return 'OpenAI Whisper';
    case 'faster-whisper':
      return 'FasterWhisper';
    case 'whisperkit':
      return 'WhisperKit';
    case 'whisper.cpp':
      return 'Whisper.cpp';
    case 'aliyun':
      return l('阿里云百炼', 'Alibaba Cloud Model Studio');
    case 'funasr':
      return l('FunASR / SenseVoice', 'FunASR / SenseVoice');
    case 'volcengine':
      return l('火山引擎', 'Volcengine');
  }
}

function formatRuntimeLabel(platform: string, arch: string): string {
  const platformLabel = platform === 'darwin'
    ? 'macOS'
    : platform === 'win32'
      ? 'Windows'
      : platform === 'linux'
        ? 'Linux'
        : platform;
  const archLabel = platform === 'darwin' && arch === 'arm64'
    ? 'Apple Silicon'
    : arch === 'x64'
      ? 'x64'
      : arch === 'arm64'
        ? 'ARM64'
        : arch;
  return `${platformLabel} · ${archLabel}`;
}
