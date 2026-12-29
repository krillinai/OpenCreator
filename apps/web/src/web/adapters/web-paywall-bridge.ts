import {
  authPopupUrl, clearCheckoutOperation, createCheckout, fetchBillingOrder, fetchBillingSummary, fetchMe,
  fetchPlans, validCheckoutURL, type CheckoutInput
} from './web-billing.js';
import { ensureCsrfToken, GatewayError } from './web-gateway-http.js';
import { trackEvent } from '../engine/ui/telemetry.js';

export function verifiedOrder(data: unknown, id: string) {
  const order = (data as { order?: { id: string; status: string; reviewRequired?: boolean } })?.order;
  return order?.id === id && !order.reviewRequired ? order.status : undefined;
}

type Auth = {
  kind: 'auth';
  expired: boolean;
  note?: 'blocked' | 'wrong-account' | 'pending';
  verify(): void;
  open(): void;
  cancel(): void;
};

export type Stage = 'preflight' | 'transcribe' | 'translate' | 'dubbing';
export interface PaywallOptions {
  taskId: string;
  accountId: string;
  stage: Stage;
  allowClip?: boolean;
  estimate?: number;
  credits?: number;
  unitScale?: number;
  flush(): Promise<void>;
  onBalance(summary: Awaited<ReturnType<typeof fetchBillingSummary>>): void;
}

type Plan = CheckoutInput['planId'];
type Currency = CheckoutInput['currency'];
type Payment = Pick<PaywallOptions, 'stage' | 'allowClip' | 'estimate' | 'credits' | 'unitScale'> & {
  kind: 'payment';
  plans: Record<string, unknown>[];
  status: 'loading' | 'unavailable' | 'ready' | 'creating' | 'waiting' | 'checking' | 'failed' | 'blocked';
  checkout(planId: Plan, currency: Currency, locale: CheckoutInput['locale']): Promise<void>;
  reload(): void;
  clip(): void;
  cancel(): void;
};
export type AccessDialog = Auth | Payment;

export function creditPacks({ plans, unitScale }: Payment, currency: Currency) {
  return (['starter', 'creator', 'studio'] as const).flatMap(id => {
    const plan = plans.find(p => p.id === id);
    if (!plan) return [];
    const amount = Number(plan.currency === currency ? plan.amountUnits :
      currency === 'hkd' ? plan.wechatAmountUnits : plan.usdReferenceUnits) / 100;
    const credits = Number(plan.creditUnits) / (unitScale || 1_000_000);
    return amount > 0 && credits > 0 ? [{ id, credits, name: id.charAt(0).toUpperCase() + id.slice(1),
      price: `${currency === 'hkd' ? 'HK$' : '$'}${amount}` }] : [];
  });
}

const abort = () => new DOMException('paused', 'AbortError');

export function createPaywallBridge() {
  const observers = new Set<() => void>();
  let dialog: AccessDialog | undefined;
  let login: Promise<string> | undefined;
  let loginOwner: string | undefined;
  let pendingPayment: { account: string; task: string; work: Promise<'clip' | 'paid'> } | undefined;
  let disposed = false;
  let auth: Auth | undefined;
  let payment: Payment | undefined;
  const render = () => {
    dialog = auth ?? payment;
    for (const notify of observers) notify();
  };

  function requireLogin(accountId: string, flush: () => Promise<void>) {
    if (disposed) return Promise.reject<string>(abort());
    if (login) return loginOwner === accountId ? login : Promise.reject<string>(new Error('account_changed'));
    loginOwner = accountId;
    login = flush().then(() => new Promise<string>((resolve, reject) => {
      if (disposed) return reject(abort());
      let channel: BroadcastChannel | undefined;
      let checking = false;
      const finish = () => {
        if (auth?.verify !== verify) return;
        channel?.close();
        auth = undefined;
        render();
      };
      function note(message: Auth['note']) {
        if (auth?.verify === verify) {
          auth = { ...auth, note: message };
          render();
        }
      }
      async function verify() {
        if (checking || auth?.verify !== verify) return;
        checking = true;
        try {
          const { account } = await fetchMe();
          if (!account?.id || (accountId && account.id !== accountId)) return note('wrong-account');
          await ensureCsrfToken(true);
          if (auth?.verify !== verify) return;
          finish();
          resolve(account.id);
        } catch { note('pending'); }
        finally { checking = false; }
      }
      try {
        channel = new BroadcastChannel('opencreator-auth');
        channel.onmessage = event => { if (event.data?.type === 'auth-complete') void verify(); };
      } catch { /* Manual verification remains available. */ }
      auth = {
        kind: 'auth', expired: !!accountId, verify,
        open() {
          const popup = window.open(authPopupUrl, '_blank');
          if (!popup) note('blocked');
        },
        cancel() { finish(); reject(abort()); }
      };
      render();
    })).finally(() => { login = undefined; });
    return login;
  }

  function showPaywall(opts: PaywallOptions): Promise<'clip' | 'paid'> {
    if (disposed) return Promise.reject(abort());
    if (pendingPayment) {
      if (pendingPayment.account !== opts.accountId || pendingPayment.task !== opts.taskId) {
        return Promise.reject(new Error('payment_in_progress'));
      }
      return pendingPayment.work;
    }
    const work = requestPayment(opts).finally(() => { pendingPayment = undefined; });
    pendingPayment = { account: opts.accountId, task: opts.taskId, work };
    return work;
  }

  async function requestPayment(opts: PaywallOptions): Promise<'clip' | 'paid'> {
    const { accountId, taskId, stage, flush } = opts;
    await flush();
    if (disposed) throw abort();
    trackEvent(taskId, 'web_paywall_402_open', `stage:${stage}`);
    return new Promise((resolve, reject) => {
      let done = false;
      let channel: BroadcastChannel | undefined;
      let timer: ReturnType<typeof setInterval> | undefined;
      const stopPolling = () => {
        clearInterval(timer);
        channel?.close();
        channel = undefined;
      };
      function finish(answer?: 'clip' | 'paid') {
        if (done) return;
        done = true;
        stopPolling();
        payment = undefined;
        render();
        if (answer) resolve(answer);
        else reject(abort());
      }
      function update(status: Payment['status'], plans = payment?.plans ?? []) {
        if (done || !payment) return;
        payment = { ...payment, status, plans };
        render();
      }
      async function reload() {
        update('loading');
        try { update('ready', (await fetchPlans()).plans); }
        catch { update('unavailable'); }
      }
      async function loginIfExpired(err: unknown) {
        if (err instanceof GatewayError && err.status === 401 && !done) {
          try { await requireLogin(accountId, flush); } catch { finish(); }
        }
      }
      async function checkout(planId: Plan, currency: Currency, locale: CheckoutInput['locale']) {
        if (done || timer || payment?.status === 'creating') return;
        const popup = window.open('about:blank', '_blank');
        // Keep the source blob alive even if the browser blocks the payment popup.
        if (!popup || popup.closed) return update('blocked');
        const input = { accountId, planId, currency, locale };
        update('creating');
        try {
          popup.opener = null;
          if ((await fetchMe()).account.id !== accountId) throw new Error('account_changed');
          if (done) return popup.close();
          const { url, orderId } = await createCheckout(input);
          if (!orderId || !validCheckoutURL(url, location.origin)) throw new Error('invalid_checkout');
          if (done) return popup.close();
          try { localStorage.setItem(`opencreator:web-billing-order:${orderId}`, String(Date.now())); }
          catch { /* Polling still works without storage. */ }
          popup.location.replace(url);
          update('waiting');
          let checking = false;
          const poll = async () => {
            if (done || checking || payment?.status === 'failed') return;
            checking = true;
            try {
              const status = verifiedOrder(await fetchBillingOrder(orderId), orderId);
              if (done) return;
              if (status === 'completed') {
                const balance = await fetchBillingSummary();
                if (done) return;
                opts.onBalance(balance);
                clearCheckoutOperation(input);
                trackEvent(taskId, 'web_paywall_resume_ok', planId);
                try { popup.close(); } catch { /* Cross-origin payment tab. */ }
                finish('paid');
              } else if (['failed', 'expired', 'canceled'].includes(status ?? '')) {
                stopPolling();
                clearCheckoutOperation(input);
                update('failed');
              }
            } catch (err) {
              update('checking');
              await loginIfExpired(err);
            } finally { checking = false; }
          };
          try {
            channel = new BroadcastChannel('opencreator-billing');
            channel.onmessage = e => {
              if (e.data?.type === 'order_completed' && e.data.orderId === orderId) void poll();
            };
          } catch { /* Polling is authoritative. */ }
          timer = setInterval(poll, 3000);
        } catch (err) {
          popup.close();
          await loginIfExpired(err);
          update('failed');
        }
      }
      payment = {
        kind: 'payment', stage, plans: [], status: 'loading', estimate: opts.estimate,
        credits: opts.credits, allowClip: opts.allowClip, unitScale: opts.unitScale, checkout, reload,
        clip() { if (opts.allowClip && !timer && payment?.status !== 'creating') finish('clip'); },
        cancel() { finish(); }
      };
      void reload();
    });
  }
  async function resume<T>(work: (accountId: string) => Promise<T>, options: PaywallOptions): Promise<T> {
    let { accountId } = options;
    for (;;) {
      try { return await work(accountId); }
      catch (error) {
        if (!(error instanceof GatewayError)) throw error;
        if (error.status === 401) accountId = await requireLogin(accountId, options.flush);
        else if (error.status === 402) {
          const result = await showPaywall({ ...options, accountId, allowClip: false });
          if (result !== 'paid') throw abort();
        }
        else throw error;
      }
    }
  }
  return {
    requireLogin, showPaywall, resume,
    getSnapshot: () => dialog,
    subscribe(notify: () => void) {
      observers.add(notify);
      return () => { observers.delete(notify); };
    },
    dispose() { disposed = true; auth?.cancel(); payment?.cancel(); observers.clear(); }
  };
}
