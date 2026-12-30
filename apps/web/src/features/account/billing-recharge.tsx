import type { GatewayAccountState } from '@opencreator/protocol';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ExternalNavigation } from '../../host/bridge.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import type { LocalizeCopy } from '../../i18n/useLocalizedCopy.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import { creditPlansURL } from './billing-display.js';

export type BillingRechargeContextValue = {
  opening: boolean;
  lastOpenedAt: number | null;
  openRecharge(): Promise<boolean>;
};

const BillingRechargeContext = createContext<BillingRechargeContextValue | null>(null);

export function buyCreditsCtaLabel(l: LocalizeCopy): string {
  return l('充值积分（$5 / ¥39）', 'Buy credits ($5 / ¥39)', 'Köp krediter ($5 / ¥39)');
}

function buildStarterPacksURL(
  plansUrl: string | undefined,
  language: string,
  accountId?: string,
  billingReturnUrl?: string
): string | undefined {
  const base = creditPlansURL(plansUrl, language);
  if (!base) return undefined;
  const url = new URL(base);
  url.searchParams.set('view', 'packs');
  url.searchParams.set('pack', 'starter');
  url.searchParams.set('from', 'app');
  if (accountId) url.searchParams.set('account', accountId);
  if (billingReturnUrl) url.searchParams.set('returnTo', billingReturnUrl);
  return url.href;
}

export function BillingRechargeProvider(props: {
  gatewayAccountService?: GatewayAccountSettingsService | null;
  gatewayState?: GatewayAccountState | null;
  billingReturnUrl?: string;
  prepareExternalNavigation?(): ExternalNavigation;
  openExternal?(url: string): Promise<void> | void;
  children: ReactNode;
}) {
  const { language } = useAppLanguage();
  const [opening, setOpening] = useState(false);
  const [lastOpenedAt, setLastOpenedAt] = useState<number | null>(null);
  const openingRef = useRef(false);
  const accountId = props.gatewayState?.authState === 'signed_in'
    ? props.gatewayState.account?.id
    : undefined;
  const service = props.gatewayAccountService;

  const openRecharge = useCallback(async (): Promise<boolean> => {
    if (openingRef.current) return false;
    openingRef.current = true;
    setOpening(true);
    let navigation: ExternalNavigation | undefined;
    try {
      navigation = props.prepareExternalNavigation?.();
      let plansUrl = accountId ? service?.getCachedSummary?.(accountId)?.plansUrl : undefined;
      if (!plansUrl && accountId && service?.getSummary) {
        const summary = await service.getSummary().catch(() => undefined);
        plansUrl = summary?.plansUrl;
      }
      const fallback = buildStarterPacksURL(plansUrl, language, accountId, props.billingReturnUrl);
      if (!fallback) {
        navigation?.close();
        return false;
      }
      const basePlans = creditPlansURL(plansUrl, language);
      let url = fallback;
      if (accountId && service?.openWebAccount) {
        try {
          const result = await service.openWebAccount('recharge', language === 'zh-CN' ? 'zh' : 'en');
          const target = new URL(result.url);
          if (
            !basePlans
            || target.origin !== new URL(basePlans).origin
            || target.pathname !== '/auth'
            || !/^#handoff=[A-Za-z0-9_-]{32,128}$/.test(target.hash)
            || target.username
            || target.password
          ) {
            throw new Error('Invalid account link');
          }
          url = target.href;
        } catch {
          // Fall back to the direct starter-pack URL on older gateways, 5xx, network, or link mismatch errors.
        }
      }
      if (navigation) navigation.navigate(url);
      else if (props.openExternal) await props.openExternal(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
      setLastOpenedAt(Date.now());
      return true;
    } catch {
      navigation?.close();
      return false;
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  }, [accountId, language, props.billingReturnUrl, props.openExternal, props.prepareExternalNavigation, service]);

  const value = useMemo<BillingRechargeContextValue>(() => ({
    opening,
    lastOpenedAt,
    openRecharge
  }), [lastOpenedAt, openRecharge, opening]);

  return (
    <BillingRechargeContext.Provider value={value}>
      {props.children}
    </BillingRechargeContext.Provider>
  );
}

export function useBillingRecharge(): BillingRechargeContextValue {
  const context = useContext(BillingRechargeContext);
  const { language } = useAppLanguage();
  const [fallbackOpening, setFallbackOpening] = useState(false);
  const [fallbackOpenedAt, setFallbackOpenedAt] = useState<number | null>(null);

  const fallbackOpen = useCallback(async () => {
    if (fallbackOpening) return false;
    setFallbackOpening(true);
    try {
      const url = buildStarterPacksURL(undefined, language);
      if (!url) return false;
      window.open(url, '_blank', 'noopener,noreferrer');
      setFallbackOpenedAt(Date.now());
      return true;
    } catch {
      return false;
    } finally {
      setFallbackOpening(false);
    }
  }, [fallbackOpening, language]);

  return context ?? {
    opening: fallbackOpening,
    lastOpenedAt: fallbackOpenedAt,
    openRecharge: fallbackOpen
  };
}
