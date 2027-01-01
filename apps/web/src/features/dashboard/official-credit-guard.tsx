import type { GatewayModel } from '@opencreator/protocol';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import { formatGatewayCreditAmount, formatGatewayCredits } from '../account/billing-display.js';
import { IssueNotice } from '../issues/IssuePresenter.js';

const CREDIT_UNIT_SCALE = 1_000_000;
const BALANCE_CACHE_TTL_MS = 10_000;

function resolutionKeyForVideoSize(size: string): string | undefined {
  if (size.includes('@')) return size.split('@')[0]?.trim() || undefined;
  const match = /^(\d+)x(\d+)$/.exec(size.trim());
  if (!match) return undefined;
  const minDim = Math.min(Number(match[1]), Number(match[2]));
  if (!Number.isFinite(minDim) || minDim <= 0) return undefined;
  if (minDim <= 540) return '480p';
  if (minDim <= 720) return '720p';
  if (minDim <= 800) return '768p';
  return '1080p';
}

function parsePositiveUnitString(value: string | undefined): bigint | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = BigInt(value);
  return parsed > 0n ? parsed : undefined;
}

export function estimateOfficialImageUnits(
  model: GatewayModel | undefined,
  count: number,
  _options?: { resolution?: string; quality?: string }
): bigint | undefined {
  const safeCount = Number.isFinite(count) && count > 0 ? Math.max(1, Math.round(count)) : 1;
  const price = model?.price;
  const estimate = price?.estimates?.image;
  const imagesPerBatch = Math.max(1, estimate?.images ?? model?.imageOptions?.imagesPerRequest ?? 1);
  const batches = BigInt(Math.ceil(safeCount / imagesPerBatch));
  const estimateUnits = parsePositiveUnitString(estimate?.creditUnits);
  if (estimateUnits !== undefined) {
    return estimateUnits * batches;
  }
  if (typeof price?.perRequest === 'number' && Number.isFinite(price.perRequest) && price.perRequest > 0) {
    return BigInt(Math.round(price.perRequest * CREDIT_UNIT_SCALE)) * batches;
  }
  return 1_000_000n;
}

export function estimateOfficialAutoClipUnits(
  textModel: GatewayModel | undefined,
  transcriptionModel: GatewayModel | undefined,
  input: {
    sourceType: 'url' | 'file';
    durationSeconds?: number;
    usingOfficialTranscription: boolean;
  }
): bigint | undefined {
  let total = parsePositiveUnitString(textModel?.price?.estimates?.call?.creditUnits) ?? 0n;
  if (input.usingOfficialTranscription && input.sourceType === 'file') {
    const minutes = Math.max(1, (input.durationSeconds ?? 60) / 60);
    const perMinute = transcriptionModel?.price?.perMinute;
    const estMinute = Number(transcriptionModel?.price?.estimates?.minute?.creditUnits);
    if (typeof perMinute === 'number' && Number.isFinite(perMinute) && perMinute > 0) {
      total += BigInt(Math.round(perMinute * minutes * CREDIT_UNIT_SCALE));
    } else if (Number.isFinite(estMinute) && estMinute > 0) {
      total += BigInt(Math.round(estMinute * minutes));
    }
  }
  return total > 0n ? total : 1_000_000n;
}

export function estimateOfficialVideoUnits(
  model: GatewayModel | undefined,
  size: string,
  duration: number
): bigint | undefined {
  const price = model?.price;
  if (!price || !Number.isFinite(duration) || duration <= 0) return undefined;
  const rates = price.videoUnitsPerSecond;
  if (rates) {
    const key = resolutionKeyForVideoSize(size);
    const rate = (key !== undefined ? rates[key] : undefined)
      ?? rates['720p']
      ?? Object.values(rates).find(value => Number.isFinite(value) && value > 0);
    if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
      return BigInt(Math.round(rate * duration));
    }
  }
  const clip = price.estimates?.clip;
  const clipUnits = Number(clip?.creditUnits);
  if (clip && Number.isFinite(clipUnits) && clipUnits > 0 && typeof clip.seconds === 'number' && clip.seconds > 0) {
    return BigInt(Math.round((clipUnits / clip.seconds) * duration));
  }
  if (typeof price.perRequest === 'number' && Number.isFinite(price.perRequest) && price.perRequest > 0) {
    return BigInt(Math.round(price.perRequest * CREDIT_UNIT_SCALE));
  }
  return undefined;
}

export function estimateOfficialTranslationUnits(input: {
  stageId: string | undefined;
  usingOfficialText: boolean;
  textModel?: GatewayModel;
  usingOfficialTranscription: boolean;
  transcriptionModel?: GatewayModel;
  usingOfficialSpeech: boolean;
  speechModel?: GatewayModel;
  preferPlatformCaptions: boolean;
  sourceType: 'url' | 'file' | 'subtitle';
  hasImportedSubtitle: boolean;
  durationSeconds?: number;
  subtitleCharCount?: number;
}): bigint | undefined {
  if (!input.stageId) return 0n;
  if (
    input.stageId === 'download'
    || input.stageId === 'render-horizontal'
    || input.stageId === 'render-vertical'
    || input.stageId === 'prepare-source-video'
    || input.stageId === 'preview-source-video'
  ) {
    return 0n;
  }
  if (input.stageId === 'subtitle') {
    let requiresOfficial = false;
    let total = 0n;
    if (input.usingOfficialText) {
      requiresOfficial = true;
      total += parsePositiveUnitString(input.textModel?.price?.estimates?.call?.creditUnits) ?? 1_000_000n;
    }
    if (
      input.usingOfficialTranscription
      && !input.hasImportedSubtitle
      && (input.sourceType === 'file' || !input.preferPlatformCaptions)
    ) {
      requiresOfficial = true;
      const minutes = Math.max(1, (input.durationSeconds ?? 60) / 60);
      const perMinute = input.transcriptionModel?.price?.perMinute;
      const estMinute = Number(input.transcriptionModel?.price?.estimates?.minute?.creditUnits);
      if (typeof perMinute === 'number' && Number.isFinite(perMinute) && perMinute > 0) {
        total += BigInt(Math.round(perMinute * minutes * CREDIT_UNIT_SCALE));
      } else if (Number.isFinite(estMinute) && estMinute > 0) {
        total += BigInt(Math.round(estMinute * minutes));
      }
    }
    if (!requiresOfficial) return 0n;
    return total > 0n ? total : 1n;
  }
  if (input.stageId === 'tts') {
    if (!input.usingOfficialSpeech) return 0n;
    const chars = Math.max(100, input.subtitleCharCount ?? 500);
    const perMillionChars = input.speechModel?.price?.perMillionCharacters;
    if (typeof perMillionChars === 'number' && Number.isFinite(perMillionChars) && perMillionChars > 0) {
      return BigInt(Math.round(chars * perMillionChars));
    }
    const callUnits = parsePositiveUnitString(input.speechModel?.price?.estimates?.call?.creditUnits);
    if (callUnits !== undefined) return callUnits;
    const perMinute = input.speechModel?.price?.perMinute;
    if (typeof perMinute === 'number' && Number.isFinite(perMinute) && perMinute > 0) {
      const minutes = Math.max(1, (input.durationSeconds ?? 60) / 60);
      return BigInt(Math.round(perMinute * minutes * CREDIT_UNIT_SCALE));
    }
    return 1_000_000n;
  }
  return undefined;
}

export type CreditPreflightBlock = {
  baselineUnits: bigint;
  availableUnits: bigint;
  requiredUnits?: bigint;
};

export function useOfficialCreditGuard(options: {
  enabled: boolean;
  accountId?: string;
  gatewayAccountService?: GatewayAccountSettingsService | null;
  estimatedUnits?: bigint;
  hasCreditsError: boolean;
}) {
  const { enabled, accountId, gatewayAccountService, estimatedUnits, hasCreditsError } = options;
  const cachedUnits = (() => {
    if (!accountId || !gatewayAccountService?.getCachedSummary) return undefined;
    const raw = gatewayAccountService.getCachedSummary(accountId)?.balance?.availableUnits;
    return raw && /^\d+$/.test(raw) ? BigInt(raw) : undefined;
  })();
  const [availableUnits, setAvailableUnits] = useState<bigint | undefined>(cachedUnits);
  const [preflightBlocked, setPreflightBlocked] = useState<CreditPreflightBlock | undefined>();
  const [replenished, setReplenished] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const lastFetchedRef = useRef<{ accountId: string; units: bigint; at: number }>();
  const errorBaselineRef = useRef<bigint | undefined>();
  const baselinePromiseRef = useRef<Promise<void>>();
  const prevHasCreditsErrorRef = useRef(hasCreditsError);
  const preflightBlockedRef = useRef<CreditPreflightBlock | undefined>();
  const availableUnitsRef = useRef<bigint | undefined>(cachedUnits);
  const refreshingRef = useRef(false);
  const mountedRef = useRef(true);
  preflightBlockedRef.current = preflightBlocked;
  availableUnitsRef.current = availableUnits;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const prevAccountIdRef = useRef(accountId);
  useEffect(() => {
    if (prevAccountIdRef.current === accountId) return;
    prevAccountIdRef.current = accountId;
    setAvailableUnits(cachedUnits);
    setPreflightBlocked(undefined);
    setReplenished(false);
    errorBaselineRef.current = undefined;
    baselinePromiseRef.current = undefined;
    prevHasCreditsErrorRef.current = hasCreditsError;
    lastFetchedRef.current = undefined;
  }, [accountId]);

  const fetchAvailableUnits = useCallback(async (force = false): Promise<bigint | undefined> => {
    if (!accountId || !gatewayAccountService) return undefined;
    const cached = lastFetchedRef.current;
    if (!force && cached && cached.accountId === accountId && Date.now() - cached.at < BALANCE_CACHE_TTL_MS) {
      return cached.units;
    }
    try {
      let raw: string | undefined;
      if (typeof gatewayAccountService.getBalance === 'function') {
        const balance = await gatewayAccountService.getBalance();
        if (balance?.status === 'ready') raw = balance.value.availableUnits;
      }
      if (raw === undefined && typeof gatewayAccountService.getSummary === 'function') {
        const summary = await gatewayAccountService.getSummary();
        raw = summary?.balance?.availableUnits;
      }
      if (!raw || !/^\d+$/.test(raw)) return undefined;
      const units = BigInt(raw);
      lastFetchedRef.current = { accountId, units, at: Date.now() };
      if (mountedRef.current) setAvailableUnits(units);
      return units;
    } catch {
      return undefined;
    }
  }, [accountId, gatewayAccountService]);

  const refreshBalance = useCallback(async () => {
    if (refreshingRef.current || !accountId || !gatewayAccountService) return undefined;
    refreshingRef.current = true;
    if (mountedRef.current) setRefreshing(true);
    try {
      if (hasCreditsError && errorBaselineRef.current === undefined && baselinePromiseRef.current) {
        await baselinePromiseRef.current;
      }
      const next = await fetchAvailableUnits(true);
      if (next === undefined || !mountedRef.current) return next;
      const blocked = preflightBlockedRef.current;
      const baseline = blocked?.baselineUnits ?? errorBaselineRef.current;
      if ((blocked !== undefined || hasCreditsError) && baseline !== undefined && next > baseline) {
        const target = blocked?.requiredUnits;
        const enough = target !== undefined && target > 0n ? next >= target : next > 0n;
        if (enough) {
          setReplenished(true);
          if (blocked) {
            setPreflightBlocked(undefined);
          }
        }
      } else if (blocked !== undefined && baseline !== undefined && next >= (blocked.requiredUnits ?? 1n) && next > 0n) {
        setReplenished(true);
        setPreflightBlocked(undefined);
      }
      return next;
    } finally {
      refreshingRef.current = false;
      if (mountedRef.current) setRefreshing(false);
    }
  }, [accountId, fetchAvailableUnits, gatewayAccountService, hasCreditsError]);

  const checkBeforeSubmit = useCallback(async (requiredUnits?: bigint): Promise<{
    allowed: boolean;
    availableUnits?: bigint;
    requiredUnits?: bigint;
  }> => {
    if (!enabled || !accountId || !gatewayAccountService) return { allowed: true };
    if (requiredUnits === 0n) return { allowed: true };
    const current = await fetchAvailableUnits(false);
    if (current === undefined) return { allowed: true };
    const target = requiredUnits ?? estimatedUnits;
    const threshold = target ?? 1n;
    if (current < threshold || (current <= 0n && threshold > 0n)) {
      if (mountedRef.current) {
        setReplenished(false);
        setPreflightBlocked({ baselineUnits: current, availableUnits: current, requiredUnits: target });
      }
      return { allowed: false, availableUnits: current, requiredUnits: target };
    }
    if (mountedRef.current) {
      setPreflightBlocked(undefined);
      setReplenished(false);
    }
    return { allowed: true, availableUnits: current };
  }, [accountId, enabled, estimatedUnits, fetchAvailableUnits, gatewayAccountService]);

  const clearPreflightBlock = useCallback(() => {
    setPreflightBlocked(undefined);
    setReplenished(false);
    errorBaselineRef.current = undefined;
    baselinePromiseRef.current = undefined;
  }, []);

  useEffect(() => {
    const hadCreditsError = prevHasCreditsErrorRef.current;
    prevHasCreditsErrorRef.current = hasCreditsError;
    if (!hasCreditsError) {
      errorBaselineRef.current = undefined;
      baselinePromiseRef.current = undefined;
      if (hadCreditsError && !preflightBlocked) {
        setReplenished(false);
      }
      return;
    }
    if (!hadCreditsError) {
      errorBaselineRef.current = undefined;
      baselinePromiseRef.current = undefined;
    }
    if (errorBaselineRef.current === undefined && !baselinePromiseRef.current) {
      const staleFallback = availableUnitsRef.current;
      const pending = fetchAvailableUnits(true).then(units => {
        if (errorBaselineRef.current === undefined) {
          errorBaselineRef.current = units ?? staleFallback;
        }
      }).finally(() => {
        if (baselinePromiseRef.current === pending) baselinePromiseRef.current = undefined;
      });
      baselinePromiseRef.current = pending;
    }
  }, [fetchAvailableUnits, hasCreditsError, preflightBlocked]);

  const watching = preflightBlocked !== undefined || hasCreditsError;
  useEffect(() => {
    if (!watching || !accountId || !gatewayAccountService) return;
    const onFocus = () => { void refreshBalance(); };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshBalance();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [accountId, gatewayAccountService, refreshBalance, watching]);

  return {
    availableUnits,
    estimatedUnits,
    preflightBlocked,
    replenished,
    refreshing,
    refreshBalance,
    checkBeforeSubmit,
    clearPreflightBlock
  };
}

export function OfficialCreditGuardBanner(props: {
  guard: ReturnType<typeof useOfficialCreditGuard>;
  onResume(): void;
  resumeDisabled?: boolean;
}) {
  const l = useLocalizedCopy();
  const { guard } = props;
  if (guard.replenished) {
    const balance = guard.availableUnits !== undefined ? formatGatewayCredits(guard.availableUnits.toString()) : '--';
    return (
      <section className="official-credit-replenished" role="status">
        <p>{l(
          `积分已到账（当前可用 ${balance} 积分），可一键从断点继续任务。`,
          `Credits updated (${balance} available). Resume from the last checkpoint.`,
          `Krediterna har uppdaterats (${balance} tillgängliga). Fortsätt från senaste kontrollpunkt.`
        )}</p>
        <button type="button" disabled={props.resumeDisabled} onClick={props.onResume}>
          {l('从断点继续', 'Resume from checkpoint', 'Fortsätt från kontrollpunkt')}
        </button>
      </section>
    );
  }
  if (!guard.preflightBlocked) return null;
  const available = formatGatewayCredits(guard.preflightBlocked.availableUnits.toString());
  const required = guard.preflightBlocked.requiredUnits !== undefined
    ? formatGatewayCreditAmount(Number(guard.preflightBlocked.requiredUnits) / 1_000_000)
    : undefined;
  const description = required !== undefined
    ? l(
        `当前可用 ${available} 积分，本次预计需要约 ${required} 积分。请充值后继续，无需消耗失败调用。`,
        `Available: ${available} credits. Estimated cost: ~${required} credits. Top up credits before submitting.`,
        `Tillgängligt: ${available} krediter. Beräknad kostnad: cirka ${required} krediter. Fyll på krediter innan du startar.`
      )
    : l(
        `当前可用 ${available} 积分，请充值后再提交任务。`,
        `Available: ${available} credits. Top up credits before submitting.`,
        `Tillgängligt: ${available} krediter. Fyll på krediter innan du startar.`
      );
  return (
    <IssueNotice
      title={l('积分不足，无法提交任务', 'Not enough credits to start', 'Otillräckligt med krediter för att starta')}
      description={description}
      creditsInsufficient
      actions={(
        <div className="issue-presenter-actions">
          <button
            type="button"
            disabled={guard.refreshing}
            onClick={() => void guard.refreshBalance()}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {guard.refreshing
              ? l('正在刷新…', 'Refreshing…', 'Uppdaterar…')
              : l('刷新余额', 'Refresh balance', 'Uppdatera saldo')}
          </button>
        </div>
      )}
    />
  );
}
