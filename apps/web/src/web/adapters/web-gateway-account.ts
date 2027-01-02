import type { GatewayAccountState, GatewayModelCatalog, GatewayModelPurpose } from '@opencreator/protocol';
import type { GatewayAccountSettingsService, GatewayBillingSummary } from '../../services/gateway-account-service.js';
import { apiJson, apiResponse, clearCsrfToken, GatewayError } from './web-gateway-http.js';
import { authPopupUrl, checkout, validCheckoutURL } from './web-billing.js';

type Catalog = GatewayModelCatalog & { defaults?: Partial<Record<GatewayModelPurpose, string>> };
type State = GatewayAccountState;
type Listener = (state: State, reason?: 'auth' | 'billing') => void;
export type WebGatewayAccountService = GatewayAccountSettingsService & {
  getShellState(): Promise<State>;
  subscribe(listener: Listener): () => void;
  dispose(): void;
};

const taskModelKey = (accountId: string) => `opencreator:web-task-models:${accountId}`;

function loadTaskModels(accountId: string): State['taskModels'] {
  try {
    const models = JSON.parse(localStorage.getItem(taskModelKey(accountId)) ?? 'null');
    if (models && typeof models === 'object' && !Array.isArray(models)
      && Object.values(models).every(item => item && typeof item === 'object' && !Array.isArray(item)
        && Object.values(item).every(id => typeof id === 'string'))) return models;
  } catch { /* Invalid or unavailable storage. */ }
  return undefined;
}

export function createWebGatewayAccount(): WebGatewayAccountService {
  let cached: { state: State; time: number } | undefined;
  let pending: Promise<State> | undefined;
  let shellPending: Promise<State> | undefined;
  let catalog: Catalog | undefined;
  let loading: Promise<Catalog> | undefined;
  let generation = 0;
  let popup: Window | null = null;
  let summary: { id: string; value: GatewayBillingSummary } | undefined;
  const listeners = new Set<Listener>();
  const channels: BroadcastChannel[] = [];
  const preferences = new Map<string, Pick<State, 'selectedModels' | 'taskModels' | 'translationTargetLanguage'>>();

  function invalidate() {
    generation++;
    cached = pending = shellPending = summary = undefined;
  }

  function readCatalog(refresh = false) {
    if (loading) return loading;
    if (!refresh && catalog) return Promise.resolve(catalog);
    loading = apiJson<Catalog>('/api/v1/models/catalog?sizeLabels=1').then(value => {
      if (!Array.isArray(value.models)) throw new Error('invalid_catalog');
      // The shared reference reconciler checks the capability even for catalogs that only specify slots.
      for (const model of value.models) {
        if (model.modality === 'video' && (model.videoOptions?.maxImages ?? 0) > 0 && !model.capabilities.includes('image_to_video')) {
          model.capabilities = [...model.capabilities, 'image_to_video'];
        }
      }
      return catalog = value;
    }).finally(() => { loading = undefined; });
    return loading;
  }

  function filtered(value: Catalog, modality: GatewayModelPurpose): GatewayModelCatalog {
    return {
      models: value.models.filter(model => model.modality === modality),
      recommendedModelId: value.defaults?.[modality], catalogVersion: value.catalogVersion,
      updatedAt: value.updatedAt, refreshState: value.refreshState
    };
  }

  async function profile() {
    try {
      const { account } = await apiJson<{ account: State['account'] }>('/api/v1/me');
      return account?.id ? account : null;
    } catch (error) {
      if (error instanceof GatewayError && error.status === 401) return null;
      throw error;
    }
  }

  // The dashboard and local sample only need identity. Never cache this partial
  // state as a full model list when the user switches to a generation tool.
  function getShellState(): Promise<State> {
    if (pending) return pending;
    if (cached && Date.now() - cached.time < 30_000) return Promise.resolve(cached.state);
    const expected = generation;
    return shellPending ??= profile().then((account): State | Promise<State> => {
      if (expected !== generation) return getShellState();
      if (account) popup = null;
      return {
        source: 'gateway', transport: 'gateway', account, bindingVersion: null,
        authState: account ? 'signed_in' : popup && !popup.closed ? 'authorizing' : 'signed_out',
        activationState: 'inactive', activationError: null, models: []
      };
    }).finally(() => { if (expected === generation) shellPending = undefined; });
  }

  function getState(options?: { checkAuthorization?: boolean; refreshModels?: boolean }): Promise<State> {
    const refresh = options?.checkAuthorization || options?.refreshModels;
    if (refresh && !pending) invalidate();
    if (pending) return pending;
    if (cached && Date.now() - cached.time < 30_000) return Promise.resolve(cached.state);
    const expected = generation;
    pending = Promise.all([profile(), readCatalog(options?.refreshModels).catch(() => undefined)])
      .then(([account, data]): State | Promise<State> => {
        if (expected !== generation) return getState();
        if (account) popup = null;
        const defaults = data?.defaults ?? {};
        const key = account?.id ?? '';
        const prefs = preferences.get(key) ?? { taskModels: loadTaskModels(key) };
        preferences.set(key, prefs);
        const state: State = {
          source: 'gateway', transport: 'gateway', account, bindingVersion: null,
          authState: account ? 'signed_in' : popup && !popup.closed ? 'authorizing' : 'signed_out',
          activationState: data ? 'ready' : 'blocked',
          activationError: data ? null : { code: 'model_catalog_unavailable', message: 'model_catalog_unavailable' },
          models: data?.models ?? [], catalogVersion: data?.catalogVersion, catalogUpdatedAt: data?.updatedAt,
          catalogRefreshState: data?.refreshState ?? (data ? 'ready' : 'unavailable'),
          recommendedModels: defaults, ...prefs, selectedModels: { ...defaults, ...prefs?.selectedModels }
        };
        cached = { state, time: Date.now() };
        return state;
      }).finally(() => { if (expected === generation) pending = undefined; });
    return pending;
  }

  async function getSummary() {
    const expected = generation;
    const id = cached?.state.account?.id;
    const data = await apiJson<GatewayBillingSummary>('/api/v1/billing/summary');
    const value = { ...data, plansUrl: new URL('/pricing', location.origin).href };
    if (id && expected === generation) summary = { id, value };
    return value;
  }

  for (const reason of ['auth', 'billing'] as const) {
    if (typeof BroadcastChannel === 'undefined') break;
    const channel = new BroadcastChannel(`opencreator-${reason}`);
    channels.push(channel);
    channel.onmessage = ({ data }) => {
      if (data?.type !== (reason === 'auth' ? 'auth-complete' : 'order_completed')) return;
      if (reason === 'auth') clearCsrfToken();
      invalidate();
      void getState().then(state => {
        for (const notify of listeners) notify(state, reason);
      }).catch(() => { /* Retry on the next foreground refresh. */ });
    };
  }

  async function remember(update: (state: State) => Pick<State, 'selectedModels' | 'taskModels' | 'translationTargetLanguage'>) {
    const state = await getState();
    const key = state.account?.id ?? '';
    const changes = update(state);
    const prefs = { ...preferences.get(key), ...changes };
    preferences.set(key, prefs);
    if (changes.taskModels) {
      try { localStorage.setItem(taskModelKey(key), JSON.stringify(changes.taskModels)); }
      catch { /* Keep the in-memory selection when storage is blocked. */ }
    }
    const next = { ...state, ...prefs };
    if (cached?.state === state) cached.state = next;
    return next;
  }

  return {
    getState, getShellState, getSummary,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose() { channels.forEach(channel => channel.close()); listeners.clear(); },
    async getAvatar(accountId) {
      const response = await apiResponse(`/api/v1/me/avatar?accountId=${encodeURIComponent(accountId)}`);
      if (!/^image\/(png|jpeg|gif|webp)(;|$)/i.test(response.headers.get('content-type') ?? '')) throw new Error('invalid_avatar');
      return response.blob();
    },
    getCachedSummary: id => summary?.id === id ? summary.value : undefined,
    getCachedImageCatalog: () => catalog && filtered(catalog, 'image'),
    getCachedVideoCatalog: () => catalog && filtered(catalog, 'video'),
    getCachedTextCatalog: () => catalog && filtered(catalog, 'text'),
    getImageCatalog: async options => filtered(await readCatalog(options?.refresh), 'image'),
    getVideoCatalog: async options => filtered(await readCatalog(options?.refresh), 'video'),
    getTextCatalog: async options => filtered(await readCatalog(options?.refresh), 'text'),
    async start() {
      popup = window.open(authPopupUrl, '_blank');
      if (!popup) throw new Error('popup_blocked');
      invalidate();
      return { attemptId: crypto.randomUUID(), authorizationUrl: new URL(authPopupUrl, location.origin).href,
        expiresAt: new Date(Date.now() + 600_000).toISOString() };
    },
    async cancel() {
      popup?.close();
      popup = null;
      invalidate();
      return getState();
    },
    async logout() {
      await apiResponse('/api/v1/auth/logout', {});
      clearCsrfToken();
      invalidate();
      return getState();
    },
    activate: () => getState({ refreshModels: true }),
    async setSource(source) {
      if (source !== 'gateway') throw new Error('unsupported_source');
      return getState();
    },
    selectModel: (modality, model) => remember(state => ({ selectedModels: { ...state.selectedModels, [modality]: model } })),
    rememberTaskModel: (template, modality, model) => remember(state => ({
      taskModels: { ...state.taskModels, [template]: { ...state.taskModels?.[template], [modality]: model } }
    })),
    rememberTranslationTarget: (language, id) => remember(state => {
      if ((state.account?.id ?? null) !== id) throw new Error('account_changed');
      return { translationTargetLanguage: language };
    }),
    async getBalance() {
      try { return { status: 'ready', value: (await getSummary()).balance }; }
      catch { return { status: 'unavailable', lastKnown: summary?.value.balance ?? null, code: 'balance_unavailable' }; }
    },
    getPlans: () => apiJson('/api/v1/plans'),
    getOrders: () => apiJson('/api/v1/billing/orders'),
    getOrder: id => apiJson(`/api/v1/billing/orders/${encodeURIComponent(id)}`),
    getCreditGrants: cursor => apiJson('/api/v1/billing/ledger' + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : '')),
    async checkout(plan, operation, options) {
      const result = await checkout(plan, operation, options);
      if (!result.orderId || !validCheckoutURL(result.url, location.origin)) throw new Error('invalid_checkout');
      invalidate();
      return result;
    },
    portal: () => apiJson('/api/v1/billing/portal', {})
  };
}
