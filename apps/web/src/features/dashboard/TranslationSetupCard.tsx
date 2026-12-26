import { useEffect, useId, useState } from 'react';
import type { CreatorRuntimeComponent, TranslationSetupCardAction } from '@opencreator/protocol';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  ExternalLink,
  LoaderCircle,
  LogIn,
  SlidersHorizontal
} from 'lucide-react';
import type { RuntimeDependenciesController } from '../../app/use-runtime-dependencies.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { componentProgressText } from '../settings/RuntimeManagedComponents.js';
import { localComponentPreparationMessage } from '../settings/local-component-copy.js';
import './translation-setup-card.css';

export type TranslationSetupCardProps = {
  canOfferLogin: boolean;
  loginLabel: string;
  onSignIn(): void;
  canConfigureCustomModel: boolean;
  onOpenCustomModelSettings(): void;
  modelNotice?: string;
  runtimeDependencies?: RuntimeDependenciesController;
  localAsrUnready: boolean;
  defaultExpandSecondary?: boolean;
  onDownloadLocalAsr?(componentId: CreatorRuntimeComponent['id']): Promise<void>;
  onAction?(action: TranslationSetupCardAction): void;
  onBeforeNavigateToSettings?(): void;
};

export function TranslationSetupCard(props: TranslationSetupCardProps) {
  const l = useLocalizedCopy();
  const drawerId = useId();
  const [downloadStarting, setDownloadStarting] = useState(false);

  const shouldDefaultExpand = !props.canOfferLogin || Boolean(props.defaultExpandSecondary);
  const [secondaryExpanded, setSecondaryExpanded] = useState(shouldDefaultExpand);

  useEffect(() => {
    if (shouldDefaultExpand) {
      setSecondaryExpanded(true);
    }
  }, [shouldDefaultExpand]);

  const status = props.runtimeDependencies?.componentsStatus;
  const platform = status?.platform;
  const arch = status?.arch;
  const isWindowsX64 = platform === 'win32' && arch === 'x64';
  const isAppleSilicon = platform === 'darwin' && arch === 'arm64';
  const isIntelMac = platform === 'darwin' && arch === 'x64';
  const isLinux = platform === 'linux';

  const managedComponent: CreatorRuntimeComponent | undefined = status?.components.find(
    component => component.id === status.selectedProvider && component.available
  ) ?? status?.components.find(component => component.available);

  const unsupportedLocalArch = Boolean(
    status && (isIntelMac || isLinux || !managedComponent)
  );
  const componentBusy = Boolean(
    managedComponent && ['downloading', 'verifying', 'extracting'].includes(managedComponent.state)
  );
  const componentReady = managedComponent?.state === 'ready';
  const canDownloadLocalAsr = Boolean(
    managedComponent
    && managedComponent.available
    && !unsupportedLocalArch
    && !componentReady
    && (props.onDownloadLocalAsr || props.runtimeDependencies?.downloadComponents)
  );

  const transcriptionSettingsHref = `#/settings?${new URLSearchParams({
    tab: 'ai-services',
    section: 'transcription',
    from: 'video-translation',
    returnPath: typeof window !== 'undefined' ? window.location.hash : ''
  })}`;

  function handlePrimarySignIn() {
    props.onAction?.('signin_clicked');
    props.onSignIn();
  }

  function handleToggleSecondary() {
    setSecondaryExpanded(previous => {
      const next = !previous;
      if (next) props.onAction?.('custom_expanded');
      return next;
    });
  }

  async function startLocalAsrDownload() {
    const download = props.onDownloadLocalAsr ?? props.runtimeDependencies?.downloadComponents;
    if (!download || !managedComponent || downloadStarting || componentBusy) return;
    props.onAction?.('local_asr_download_clicked');
    setDownloadStarting(true);
    try {
      await download(managedComponent.id);
    } finally {
      setDownloadStarting(false);
    }
  }

  function handleSettingsClick() {
    props.onAction?.('settings_clicked');
    props.onBeforeNavigateToSettings?.();
  }

  return (
    <section
      className="translation-service-guide translation-setup-card"
      aria-label={l('开始视频翻译前的服务配置', 'Video translation setup')}
    >
      {props.modelNotice ? (
        <p className="translation-setup-card-notice" role="status">
          {props.modelNotice}
        </p>
      ) : null}

      <div className="translation-setup-stack">
        {props.canOfferLogin ? (
          <div className="translation-setup-option is-primary">
            <div className="translation-setup-option-head">
              <span className="translation-setup-badge">
                <Cloud size={13} aria-hidden="true" />
                {l('推荐 · 免下载模型', 'Recommended · No download')}
              </span>
              <h3>{l('官方云端服务（Google / GitHub 登录）', 'Official cloud service (Google / GitHub)')}</h3>
              <p>
                {l(
                  '使用 Google 或 GitHub 登录即刻开始，符合条件的新账号最高可获 100 免费积分，无需下载本地模型或配置 API Key。',
                  'Sign in with Google or GitHub to start right away. Eligible new accounts get up to 100 free credits with no local model download or API key needed.'
                )}
              </p>
            </div>
            <div className="translation-setup-option-actions">
              <button
                type="button"
                className="translation-setup-primary-cta"
                onClick={handlePrimarySignIn}
              >
                <LogIn size={15} aria-hidden="true" />
                {l(
                  '1 步登录，免费领 100 积分（Google / GitHub 免配置直跑）',
                  'Sign in in 1 step for 100 free credits (Google / GitHub — ready to run)'
                )}
              </button>
            </div>
          </div>
        ) : null}

        <div className="translation-setup-secondary-drawer" data-expanded={secondaryExpanded || undefined}>
          <button
            type="button"
            className="translation-setup-drawer-toggle"
            aria-expanded={secondaryExpanded}
            aria-controls={drawerId}
            onClick={handleToggleSecondary}
          >
            <span className="translation-setup-drawer-toggle-label">
              {secondaryExpanded ? (
                <ChevronDown size={14} aria-hidden="true" />
              ) : (
                <ChevronRight size={14} aria-hidden="true" />
              )}
              <SlidersHorizontal size={13} aria-hidden="true" />
              {l(
                '自带 API Key 或本地离线模式（高级）',
                'Bring your own API key or local offline mode (Advanced)'
              )}
            </span>
          </button>

          {secondaryExpanded ? (
            <div id={drawerId} className="translation-setup-option is-secondary translation-setup-drawer-body">
              <div className="translation-setup-option-head">
                <p>
                  {l(
                    '接入你自己的大模型或云端语音识别 API Key，或在受支持的设备上准备本地语音识别模型。',
                    'Connect your own LLM or cloud ASR API key, or prepare a local speech recognition model on supported hardware.'
                  )}
                </p>
              </div>

              {status ? (
                <div className="translation-setup-asr-box" data-platform={platform} data-arch={arch}>
                  {unsupportedLocalArch ? (
                    <div className="translation-setup-asr-unsupported" role="status">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <div>
                        <strong>
                          {isIntelMac
                            ? l('当前 Intel macOS 不支持本地语音识别安装', 'Local speech recognition is not supported on Intel macOS')
                            : isLinux
                              ? l('当前 Linux 暂不支持受控本地语音识别安装', 'Managed local speech recognition is not supported on Linux')
                              : l('当前系统架构不支持本地语音识别安装', 'Local speech recognition is not supported on this architecture')}
                        </strong>
                        <p>
                          {l(
                            '请使用官方云端服务，或在设置中配置云端语音识别 API Key（如 OpenAI、阿里云、火山引擎）。',
                            'Use the official cloud service, or configure a cloud ASR API key (such as OpenAI, Aliyun, or Volcengine) in Settings.'
                          )}
                        </p>
                      </div>
                    </div>
                  ) : isWindowsX64 ? (
                    <div className="translation-setup-asr-details">
                      <div className="translation-setup-asr-title">
                        <strong>whisper.cpp (Windows x64)</strong>
                        {componentReady ? (
                          <span className="translation-setup-asr-ready">
                            <CheckCircle2 size={13} aria-hidden="true" />
                            {l('已就绪', 'Ready')}
                          </span>
                        ) : null}
                      </div>
                      <ul className="translation-setup-asr-sizing">
                        <li>{l('tiny（78 MB，快速试用）', 'tiny (78 MB, quick trial)')}</li>
                        <li>{l('large-v3-turbo（1.62 GB，纯 CPU 运行）', 'large-v3-turbo (1.62 GB, CPU-only)')}</li>
                      </ul>
                    </div>
                  ) : isAppleSilicon ? (
                    <div className="translation-setup-asr-details">
                      <div className="translation-setup-asr-title">
                        <strong>WhisperKit large-v2</strong>
                        <span className={componentReady ? 'translation-setup-asr-ready' : 'translation-setup-asr-state'}>
                          {componentReady ? (
                            <>
                              <CheckCircle2 size={13} aria-hidden="true" />
                              {l('已就绪', 'Ready')}
                            </>
                          ) : componentBusy && managedComponent ? (
                            <>
                              <LoaderCircle size={13} className="translation-setup-spin" aria-hidden="true" />
                              {localComponentPreparationMessage(managedComponent.state as 'downloading' | 'verifying' | 'extracting', l)}
                            </>
                          ) : managedComponent?.state === 'failed' ? (
                            l('下载失败，可重试', 'Download failed — retry')
                          ) : (
                            l('尚未下载', 'Not downloaded')
                          )}
                        </span>
                      </div>
                    </div>
                  ) : managedComponent ? (
                    <div className="translation-setup-asr-details">
                      <div className="translation-setup-asr-title">
                        <strong>{managedComponent.name}{managedComponent.model ? ` ${managedComponent.model}` : ''}</strong>
                        {componentReady ? (
                          <span className="translation-setup-asr-ready">
                            <CheckCircle2 size={13} aria-hidden="true" />
                            {l('已就绪', 'Ready')}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {componentBusy && managedComponent ? (
                    <div className="translation-setup-asr-progress" role="status">
                      {managedComponent.state === 'downloading' ? (
                        <>
                          <progress
                            max={100}
                            value={managedComponent.percent ?? undefined}
                            aria-label={l('本地语音识别组件下载进度', 'Local ASR download progress')}
                          />
                          <span>
                            {managedComponent.percent === null ? '' : `${Math.floor(managedComponent.percent)}% · `}
                            {componentProgressText(managedComponent)}
                          </span>
                        </>
                      ) : (
                        <span>{localComponentPreparationMessage(managedComponent.state as 'downloading' | 'verifying' | 'extracting', l)}</span>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="translation-setup-option-actions">
                {props.canConfigureCustomModel ? (
                  <button
                    type="button"
                    className="translation-setup-secondary-cta"
                    onClick={props.onOpenCustomModelSettings}
                  >
                    <SlidersHorizontal size={14} aria-hidden="true" />
                    {l('使用自己的模型', 'Custom model service')}
                  </button>
                ) : null}

                {canDownloadLocalAsr && managedComponent ? (
                  <button
                    type="button"
                    className="translation-setup-secondary-cta"
                    disabled={downloadStarting || componentBusy}
                    onClick={() => void startLocalAsrDownload()}
                  >
                    {downloadStarting || componentBusy ? (
                      <LoaderCircle size={14} className="translation-setup-spin" aria-hidden="true" />
                    ) : (
                      <Download size={14} aria-hidden="true" />
                    )}
                    {downloadStarting || componentBusy
                      ? l('正在准备本地识别…', 'Preparing local ASR…')
                      : managedComponent.state === 'failed'
                        ? l('重试下载本地识别', 'Retry local ASR download')
                        : l('一键下载本地语音识别', 'Download local ASR')}
                  </button>
                ) : null}

                <a
                  className="translation-setup-settings-link"
                  href={transcriptionSettingsHref}
                  onClick={handleSettingsClick}
                >
                  {l('语音识别设置', 'ASR settings')}
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
