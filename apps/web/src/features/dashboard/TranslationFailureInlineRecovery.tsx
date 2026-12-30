import { useEffect, useRef, useState } from 'react';
import {
  supportedVideoSourcePlatform,
  type ConnectionPlatform,
  type PlatformConnectionState
} from '@opencreator/protocol';
import { CheckCircle2, FileVideo, Link2, Loader2, RefreshCw, Upload, X } from 'lucide-react';
import type { PlatformConnectionsService } from '../../services/platform-connections-service.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import {
  isYtDlpCaptionConnectionRefused,
  isYtDlpCaptionExtractorFailure,
  isYtDlpCaptionTimeout,
  isYtDlpPlatformLoginRequired
} from '../issues/issue-catalog.js';

export function isPlatformAuthOrSessionFailure(
  code: string | null | undefined,
  message: string | null | undefined
): boolean {
  if (code === 'login_required' || code === 'platform_session_required') return true;
  if (isYtDlpPlatformLoginRequired(code, message)) return true;
  return code === 'platform_caption_access_failed'
    && /cookies? (?:are )?no longer valid|cookies? (?:have |has )?expired/i.test(message ?? '');
}

export function isYouTubeCaptionRateLimitOrParseFailure(
  code: string | null | undefined,
  message: string | null | undefined
): boolean {
  if (code !== 'platform_caption_access_failed') return false;
  if (isPlatformAuthOrSessionFailure(code, message)) return false;
  if (isYtDlpCaptionTimeout(code, message) || isYtDlpCaptionConnectionRefused(code, message)) return false;
  const text = message ?? '';
  if (/\b403\b|forbidden|douyin|session_required/i.test(text)) return false;
  return /\b429\b|too many requests|rate.?limit/i.test(text)
    || /parse|parsing|malformed|invalid.*(?:caption|subtitle|vtt|srt|ttml|xml|json3)|(?:caption|subtitle).*(?:parse|format|decode|corrupt|empty|extract)|unexpected token|json3|vtt|ttml/i.test(text)
    || isYtDlpCaptionExtractorFailure(code, message);
}

export function canOfferSkipPlatformCaptions(input: {
  sourceType: 'file' | 'url' | 'subtitle';
  videoUrl: string;
  errorCode: string | null | undefined;
  errorMessage: string | null | undefined;
  preferPlatformCaptions: boolean;
  asrReady: boolean;
}): boolean {
  // (i) YouTube URL
  if (input.sourceType !== 'url' || supportedVideoSourcePlatform(input.videoUrl) !== 'youtube') return false;
  // (ii) caption-specific 429 or caption parse error (platform_caption_access_failed, NOT login_required and NOT Douyin 403/session)
  if (!isYouTubeCaptionRateLimitOrParseFailure(input.errorCode, input.errorMessage)) return false;
  // (iii) preferPlatformCaptions === true
  if (input.preferPlatformCaptions !== true) return false;
  // (iv) local or cloud ASR is ready
  if (!input.asrReady) return false;
  return true;
}

export function TranslationFailureInlineRecovery(props: {
  platform: ConnectionPlatform | null;
  service?: PlatformConnectionsService | null;
  disabled?: boolean;
  ariaLabel?: string;
  onRetry?(): void | Promise<void>;
  onSelectLocalVideo?(file: File): void | Promise<void>;
}) {
  const l = useLocalizedCopy();
  const [state, setState] = useState<PlatformConnectionState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const cookieFileInput = useRef<HTMLInputElement>(null);
  const videoFileInput = useRef<HTMLInputElement>(null);
  const requestVersion = useRef(0);

  const platform = props.platform;
  const service = props.service;
  const isYouTube = platform === 'youtube';
  const platformName = isYouTube ? 'YouTube' : l('抖音', 'Douyin');

  useEffect(() => {
    if (!service || !platform) return;
    let canceled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const version = requestVersion.current;
      try {
        const next = await (isYouTube ? service.getYouTube() : service.getDouyin());
        if (!canceled && version === requestVersion.current) {
          setState(next);
          setError(undefined);
        }
      } catch {
        // Keep inline recovery usable even if initial poll fails.
      }
      if (!canceled) timer = setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [service, platform, isYouTube]);

  async function act(operation: () => Promise<PlatformConnectionState>) {
    setBusy(true);
    setError(undefined);
    ++requestVersion.current;
    try {
      setState(await operation());
    } catch {
      setError(l('平台连接操作未完成，请检查网络或重试。', 'Platform connection failed. Check your network or try again.'));
    } finally {
      ++requestVersion.current;
      setBusy(false);
    }
  }

  const connecting = state?.status === 'connecting';
  const connected = state?.status === 'connected';
  const awaitingLogin = connecting && Boolean(state?.actionRequired);
  const actionDisabled = Boolean(props.disabled) || busy || !service || !platform;

  return (
    <div
      className="translation-inline-platform-recovery"
      role="group"
      aria-label={props.ariaLabel ?? (props.onSelectLocalVideo
        ? l('平台登录与素材替代方案', 'Platform connection and local video fallback')
        : l('平台连接与重试', 'Platform connection and retry'))}
    >
      {service && platform ? (
        <div className="translation-inline-platform-actions">
          {awaitingLogin ? (
            <button
              type="button"
              className="issue-presenter-recharge-action"
              disabled={actionDisabled}
              onClick={() => void act(isYouTube ? service.completeYouTubeLogin : service.completeDouyinLogin)}
            >
              <CheckCircle2 size={14} aria-hidden="true" />
              {l('完成登录', 'Finish sign-in')}
            </button>
          ) : null}

          {connecting ? (
            <button
              type="button"
              disabled={actionDisabled}
              onClick={() => void act(isYouTube ? service.cancelYouTube : service.cancelDouyin)}
            >
              <X size={14} aria-hidden="true" />
              {l('取消连接', 'Cancel connection')}
            </button>
          ) : (
            <button
              type="button"
              className="issue-presenter-recharge-action"
              disabled={actionDisabled}
              onClick={() => void act(() => isYouTube ? service.connectYouTube() : service.connectDouyin())}
            >
              {connected || state?.status === 'expired' ? (
                <RefreshCw size={14} aria-hidden="true" />
              ) : (
                <Link2 size={14} aria-hidden="true" />
              )}
              {connected || state?.status === 'expired'
                ? isYouTube
                  ? l('重新连接 YouTube', 'Reconnect YouTube')
                  : l('重新连接抖音', 'Reconnect Douyin')
                : isYouTube
                  ? l('连接 YouTube 账号', 'Connect YouTube account')
                  : l('连接抖音账号', 'Connect Douyin account')}
            </button>
          )}

          {!connecting ? (
            <button
              type="button"
              disabled={actionDisabled}
              onClick={() => cookieFileInput.current?.click()}
            >
              <Upload size={14} aria-hidden="true" />
              {l('导入 .txt Cookie', 'Import .txt Cookie')}
            </button>
          ) : null}

          {!connecting && props.onRetry ? (
            <button
              type="button"
              disabled={Boolean(props.disabled) || busy}
              onClick={() => void props.onRetry?.()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {l('立即重试', 'Retry now')}
            </button>
          ) : null}

          <input
            ref={cookieFileInput}
            type="file"
            accept=".txt"
            hidden
            aria-label={l('导入 .txt Cookie 文件', 'Import .txt Cookie file')}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file || !service) return;
              if (file.size > 1024 * 1024) {
                setError(l('文件过大，请选择有效的 .txt Cookie 文件。', 'The file is too large. Select a valid .txt cookie file.'));
                return;
              }
              void act(async () => (isYouTube ? service.importYouTube(await file.text()) : service.importDouyin(await file.text())));
            }}
          />
        </div>
      ) : null}

      {connecting ? (
        <p className="translation-inline-platform-status" role="status">
          <Loader2 size={13} className="translation-setup-spin" aria-hidden="true" />{' '}
          {state?.message ?? (isYouTube
            ? l('正在连接 YouTube 登录态…', 'Connecting YouTube session…')
            : l('正在连接抖音会话…', 'Connecting Douyin session…'))}
        </p>
      ) : connected ? (
        <p className="translation-inline-platform-status" role="status">
          {props.onRetry
            ? l('已连接，点击“立即重试”即可继续。', 'Connected. Click Retry now to continue.')
            : l(`已连接 ${platformName}，点击下方“重试当前阶段”即可继续。`, `${platformName} is connected. Click Retry stage below to continue.`)}
        </p>
      ) : state?.message ? (
        <p className="translation-inline-platform-status" role="status">{state.message}</p>
      ) : null}

      {error ? (
        <p className="translation-inline-platform-status" role="status">{error}</p>
      ) : null}

      {props.onSelectLocalVideo ? (
        <div
          className="translation-inline-platform-dropzone"
          data-dragging={dragging || undefined}
          onDragOver={event => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files?.[0];
            if (file) void props.onSelectLocalVideo?.(file);
          }}
        >
          <span>
            {l(
              '或拖入本地视频文件继续（保留当前翻译语言与输出设置）',
              'Or drop a local video file here to continue (keeps your current language and output settings)'
            )}
          </span>
          <button
            type="button"
            disabled={props.disabled}
            onClick={() => videoFileInput.current?.click()}
          >
            <FileVideo size={14} aria-hidden="true" />
            {l('改用本地视频', 'Use local video')}
          </button>
          <input
            ref={videoFileInput}
            type="file"
            accept="video/*,audio/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mp3,.wav,.m4a,.aac,.flac,.ogg"
            hidden
            aria-label={l('选择本地视频文件', 'Choose a local video file')}
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void props.onSelectLocalVideo?.(file);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
