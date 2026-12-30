import { gatewayModelIdMatches } from '@opencreator/protocol';
import { isDirectTransport } from './supplier.js';
import { createDefaultCreatorServicesConfig, gatewayDefaultVoiceId, gatewayModelReady, gatewayTranslationFlashModel, type CreatorServicesConfig, type CreatorProviderRequest, type CreatorStageRun, type CreatorJob, type GatewayModel } from '@opencreator/protocol';
import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { CreatorTelemetrySink } from '../telemetry/creator.js';
import { supportsCreatorTaskTrace } from '../telemetry/task-trace.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import type { CreatorServicesConfigStore } from '../creator-services/config-store.js';
import { KRILLIN_LLM_ROUTE_PREFIX } from '../creator/krillin/codex-llm-gateway.js';
import type { GatewayAccountService } from './account-service.js';
import { GatewayError } from './client.js';
import type { CreatorServiceBinding } from '../creator/repository.js';
import type { CreatorProviderRequestLedger, CreatorProviderLookupResult } from '../creator/provider-requests.js';
import { createDirectTransport, directRequestId } from './direct-transport.js';
import { createOfficialFetch } from './official-fetch.js';
import { chatAnywhereImage } from './chatanywhere-media.js';
import { resolveGatewaySpeech } from './speech-response.js';
import { resolveVideoTranscription } from './video-transcription-recovery.js';
import type { GatewayAccountState } from '@opencreator/protocol';
import { publicFactsFromFailure } from '../creator/public-error-facts.js';
import { extractDiagnosticEvidence, type FailureDiagnostic } from '../telemetry/diagnostic.js';

export class CreatorGatewayNotReadyError extends GatewayError {
  readonly publicFacts;
  readonly failureDiagnostic: FailureDiagnostic;

  constructor(activation: GatewayAccountState['activationError']) {
    super('GATEWAY_SERVICES_NOT_READY', 503, activation?.request);
    const request = activation?.request;
    const operation = request?.path === '/api/v1/auth/refresh' ? 'gateway.auth.refresh'
      : activation?.stage ? `gateway.activation.${activation.stage}` : 'gateway.activation';
    const networkCode = request?.networkCode;
    if (activation) {
      this.cause = Object.assign(new Error(), { code: activation.code,
        ...(networkCode ? { cause: Object.assign(new Error(), { code: networkCode }) } : {}) });
    }
    this.publicFacts = { ...publicFactsFromFailure(this, 'opencreator-gateway'),
      ...(request?.httpStatus === undefined ? {} : { httpStatus: request.httpStatus }) };
    this.failureDiagnostic = { version: 1, operation, causes: [],
      ...(activation ? { steps: [{ operation, code: activation.code, result: 'failed' }] } : {}),
      ...(networkCode ? { evidence: extractDiagnosticEvidence(networkCode) } : {}) };
  }
}

export type GatewayCreatorBinding = { accountId: string; bindingVersion: string; baseUrl: string; apiKey: string; models: Record<string, string>; catalog?: GatewayModel[]; capabilities?: Record<string, string[]>; speechVoices?: string[]; logicalId?: string; stageRunId?: string };
type OfficialServiceBinding = Extract<CreatorServiceBinding, { source: 'gateway' }>;
const bindings = new WeakMap<CreatorServicesConfig, GatewayCreatorBinding>();
export function gatewayCreatorBinding(config: CreatorServicesConfig) { return bindings.get(config); }

export function createGatewayCreatorSource(input: {
  account: Pick<GatewayAccountService, 'peekState' | 'modelCredentials'> & Partial<Pick<GatewayAccountService, 'beginModelUse' | 'recoverModelCredentials' | 'reportModelFailure' | 'reportModelSuccess'>>;
  manual: CreatorServicesConfigStore;
  getLocalOrigin(): string | undefined;
  fetcher?: typeof fetch;
  readJobBinding?(jobId: string): CreatorServiceBinding;
  finalizeJobBinding?(jobId: string, binding: CreatorServiceBinding): void;
  readJobState?(jobId: string): CreatorJob['state'] | undefined;
  readJobTemplateId?(jobId: string): string | undefined;
  readStageRun?(stageRunId: string): CreatorStageRun | undefined;
  ledger?: CreatorProviderRequestLedger;
  directRequestsRoot?: string;
  telemetry?: Pick<CreatorTelemetrySink, 'gatewayCall' | 'traceEnabled'>;
  videoTranscriptionRetryDelays?: readonly number[];
}) {
  const capabilities = new Map<string, { token: string; accountId: string; bindingVersion: string; supplierBase: string; logicalId?: string; stageRunId?: string; jobId?: string }>();
  const context = new AsyncLocalStorage<{ snapshot: CreatorServiceBinding; logicalId: string; stageRunId: string; jobId: string; allowManualSource: boolean }>();
  const translationPreflight = new AsyncLocalStorage<{ jobId: string; binding: OfficialServiceBinding }>();
  const inFlight = new Map<AbortController, { stageRunId?: string; done: Promise<void> }>();
  const resolvingTranscriptions = new Map<string, Promise<{ response: Response; receipt: CreatorProviderRequest }>>();
  const remoteTasks = new Set<string>();
  const prefix = `${KRILLIN_LLM_ROUTE_PREFIX}/gateway/v1`;
  const officialFetch = input.fetcher ?? createOfficialFetch({ readProxy: async () => (await input.manual.read()).proxy });
  const direct = input.directRequestsRoot ? createDirectTransport(input.directRequestsRoot,
    officialFetch,
    input.account.recoverModelCredentials ? async (accountId, failedKey, baseUrl) => {
      const current = await input.account.modelCredentials();
      if (current.accountId !== accountId) throw new GatewayError('auth_required', 401);
      const updated = current.modelKey !== failedKey ? current : await input.account.recoverModelCredentials!(current.keyVersion);
      if (updated.accountId !== accountId) throw new GatewayError('auth_required', 401);
      if (updated.baseUrl !== baseUrl) throw new GatewayError('supplier_binding_changed', 409);
      return updated.modelKey !== failedKey ? updated.modelKey : undefined;
    } : undefined) : undefined;
  function snapshot(templateId?: string, allowPending = false): CreatorServiceBinding {
    if (templateId === 'video-download') return { source: 'manual' };
    const state = input.account.peekState();
    if (state.source === 'manual') return { source: 'manual' };
    if (state.authState !== 'signed_in') throw new GatewayError('auth_required', 401);
    if (state.activationState !== 'ready' || !state.account || !state.bindingVersion) {
      if (allowPending && templateId === 'video-translation' && state.account) {
        return { source: 'gateway', accountId: state.account.id, bindingVersion: null, supplier: state.supplier, models: {}, capabilities: {} };
      }
      throw new GatewayError('services_not_ready');
    }
    const models: Record<string, string> = {};
    const caps: Record<string, string[]> = {};
    for (const model of state.models) {
      if(!gatewayModelReady(model))continue;
      if (!models[model.modality] || state.selectedModels?.[model.modality] === model.id) {
        models[model.modality] = model.id; caps[model.modality] = [...model.capabilities];
      }
    }
    if(state.transport==='gateway'){
      for (const modality of ['text','image','video','speech','transcription'] as const) {
        const id = state.selectedModels?.[modality];
        const selected = state.models.find(model => gatewayModelIdMatches(model.id, id) && model.modality === modality && gatewayModelReady(model)
          && (modality !== 'text' || model.capabilities.includes('chat'))
          && (modality !== 'transcription' || model.capabilities.includes('subtitle_timestamps')));
        if (selected) { models[modality] = selected.id; caps[modality] = [...selected.capabilities]; }
        else { delete models[modality]; delete caps[modality]; }
      }
    }
    const flash = templateId === 'video-translation' ? gatewayTranslationFlashModel(state.models) : undefined;
    if (flash) { models.text = flash.id; caps.text = [...flash.capabilities]; }
    return { source: 'gateway', accountId: state.account.id, bindingVersion: state.bindingVersion, supplier: state.supplier ?? 'openrouter', models, capabilities: caps };
  }
  function assertSnapshot(value: CreatorServiceBinding, recovery = false, allowManualSource = false, translation = false) {
    const state = input.account.peekState();
    if (value.source === 'gateway' && state.authState !== 'signed_in') throw new GatewayError('auth_required', 401);
    if (value.source === 'gateway' && ((!recovery || value.bindingVersion === null) && state.activationState !== 'ready')) {
      if (translation) throw new CreatorGatewayNotReadyError(state.activationError);
      throw new GatewayError('services_not_ready');
    }
    if ((value.source !== state.source && !(allowManualSource && value.source === 'manual')) || (value.source === 'gateway' && value.accountId !== state.account?.id)) throw new GatewayError('task_source_mismatch', 409);
    if (value.source === 'gateway' && state.supplier && (value.supplier || value.bindingVersion !== null)) {
      const supplier = value.supplier ?? (value.bindingVersion?.startsWith(`${value.accountId}:88api:`) ? '88api'
        : value.bindingVersion?.startsWith(`${value.accountId}:chatanywhere:`) ? 'chatanywhere' : 'openrouter');
      if (supplier !== state.supplier) throw new GatewayError('supplier_binding_changed', 409);
    }
  }
  function videoSource(jobId: string) {
    if (input.readJobTemplateId?.(jobId) !== 'video-generation') return undefined;
    const value = input.readJobState?.(jobId)?.videoServiceSource;
    return value === 'manual' || value === 'gateway' ? value : undefined;
  }
  function assertJob(jobId: string) {
    if (input.readJobTemplateId?.(jobId) === 'video-download' || videoSource(jobId)) return;
    const current = prospectiveTranslationBinding(jobId) ?? input.readJobBinding?.(jobId);
    if (current) assertSnapshot(current, false, false, input.readJobTemplateId?.(jobId) === 'video-translation');
  }
  function prospectiveTranslationBinding(jobId: string) {
    const scope = translationPreflight.getStore();
    return scope?.jobId === jobId ? scope.binding : undefined;
  }
  function translationStartBinding(confirmedAccountId: string): OfficialServiceBinding {
    const state = input.account.peekState();
    if (state.authState !== 'signed_in') throw new GatewayError('auth_required', 401);
    if (state.source !== 'gateway' || state.account?.id !== confirmedAccountId) throw new GatewayError('task_source_mismatch', 409);
    if (state.activationState !== 'ready' || !state.bindingVersion) throw new CreatorGatewayNotReadyError(state.activationError);
    const current = snapshot('video-translation');
    if (current.source !== 'gateway') throw new GatewayError('task_source_mismatch', 409);
    return current;
  }
  async function binding(): Promise<GatewayCreatorBinding | undefined> {
    const scope = context.getStore();
    if (scope) assertSnapshot(scope.snapshot, false, scope.allowManualSource);
    if (scope?.snapshot.source === 'manual' || (!scope && input.account.peekState().source === 'manual')) return undefined;
    const credentials = await input.account.modelCredentials();
    const original = scope?.snapshot.source === 'gateway' ? scope.snapshot : undefined;
    if (scope && original && input.readJobTemplateId?.(scope.jobId) === 'video-translation'
      && original.accountId !== credentials.accountId) throw new GatewayError('task_source_mismatch', 409);
    const local = input.getLocalOrigin();
    if (!local) throw new GatewayError('services_not_ready');
    const bindingVersion = original?.bindingVersion ?? credentials.bindingVersion;
    let capability = [...capabilities.values()].find(value => value.accountId === credentials.accountId && value.bindingVersion === bindingVersion && value.supplierBase === credentials.baseUrl && value.logicalId === scope?.logicalId && value.stageRunId === scope?.stageRunId);
    if (!capability) {
      capability = { accountId: credentials.accountId, bindingVersion, supplierBase: credentials.baseUrl, logicalId: scope?.logicalId, stageRunId: scope?.stageRunId, jobId: scope?.jobId, token: `oclocal_${randomBytes(32).toString('base64url')}` };
      capabilities.set(capability.token, capability);
    }
    const speechModel = original?.models?.speech ?? credentials.defaults.speech;
    const speechVoices = credentials.models.find(model => model.modality === 'speech' && gatewayModelIdMatches(model.id, speechModel))?.voices;
    const defaults={...credentials.defaults};
    if(credentials.transport==='gateway')defaults.transcription=credentials.models.find(model=>model.id===defaults.transcription&&model.capabilities.includes('subtitle_timestamps')&&gatewayModelReady(model))?.id??'';
    return { accountId: credentials.accountId, bindingVersion, baseUrl: `${local}${prefix}`, apiKey: capability.token, models: original?.models ?? defaults, catalog: credentials.models, capabilities: original?.capabilities ?? Object.fromEntries(credentials.models.filter(model => defaults[model.modality] === model.id).map(model => [model.modality, model.capabilities])), speechVoices, logicalId: scope?.logicalId, stageRunId: scope?.stageRunId };
  }
  const store: CreatorServicesConfigStore = {
    async read() {
      const source = await binding(); if (!source) return input.manual.read();
      const config = createDefaultCreatorServicesConfig();
      const model = (modality: string) => ({ baseUrl: source.baseUrl, apiKey: source.apiKey, model: source.models[modality] ?? '' });
      config.proxy = (await input.manual.read()).proxy;
      config.llm = { ...model('text'), source: 'custom', jsonMode: true };
      config.image.provider = 'openai'; config.image.openai = model('image');
      config.tts.provider = 'openai'; config.tts.openai = { ...config.tts.openai, ...model('speech') };
      if (source.speechVoices?.length) config.tts.openai.defaultVoiceId = source.speechVoices[0]!;
      else if (source.capabilities?.speech?.includes('default_voice')) config.tts.openai.defaultVoiceId = gatewayDefaultVoiceId;
      config.transcription.provider = 'openai'; config.transcription.openai = model('transcription');
      bindings.set(config, source); return config;
    },
    async write(config) { if (input.account.peekState().source !== 'manual') throw new GatewayError('official_config_read_only', 409); return input.manual.write(config); },
    async reset() { if (input.account.peekState().source !== 'manual') throw new GatewayError('official_config_read_only', 409); return input.manual.reset(); }
  };
  async function queryProviderRequest(request: CreatorProviderRequest) {
      if (input.readJobBinding) assertSnapshot(input.readJobBinding(request.jobId), true);
      if (!input.ledger || !request.gateway || !request.provider.startsWith('opencreator-gateway-')) throw new GatewayError('capability_unsupported', 400);
      const use = await input.account.beginModelUse?.({ recovery: true });
      try {
        let credentials = use?.credentials ?? await input.account.modelCredentials();
        if (credentials.accountId !== request.gateway.accountId) throw new GatewayError('task_source_mismatch', 409);
        const videoTranscription = request.provider === 'opencreator-gateway-audio/transcriptions'
          && credentials.transport === 'gateway' && input.readJobTemplateId?.(request.jobId) === 'video-translation'
          && input.readStageRun?.(request.stageRunId)?.stageId === 'subtitle';
        const transcriptionRecovery = videoTranscription ? input.ledger.transcriptionRecovery(request.id, credentials.baseUrl) : undefined;
        if (videoTranscription && !transcriptionRecovery) throw new GatewayError('task_source_mismatch', 409);
        const requestId = request.remoteTaskId ?? (isDirectTransport(credentials.transport)
          ? directRequestId(credentials.accountId, request.requestKey)
          : credentials.transport === 'gateway'
            ? `ocreq_${createHash('sha256').update(`${credentials.accountId}:${request.requestKey}`).digest('hex').slice(0, 48)}`
            : undefined);
        if (!requestId) throw new GatewayError('request_outcome_unknown', 409);
        const signal = AbortSignal.timeout(30_000);
        let lookupResult: Promise<CreatorProviderLookupResult> | undefined;
        let refreshedCredentials = false;
        const lookupOnce = async (): Promise<CreatorProviderLookupResult> => {
          let response: Response;
          try {
            response = isDirectTransport(credentials.transport) && direct
              ? await direct.request({ account: credentials.accountId, baseUrl: credentials.baseUrl, key: credentials.modelKey, resource: `requests/${requestId}`, method: 'GET', body: undefined, contentType: 'application/json', identity: '', fingerprint: '', signal,
                onModelFailure: async (id, modality, facts) => { await input.account.reportModelFailure?.(credentials, id, modality, facts); },
                onModelSuccess: async (id, modality, operation) => { await input.account.reportModelSuccess?.(credentials, id, modality, operation); } })
              : await officialFetch(`${credentials.baseUrl}/requests/${encodeURIComponent(requestId)}`, { method: 'GET', headers: { Authorization: `Bearer ${credentials.modelKey}` }, redirect: 'error', signal });
          } catch (error) { if (error instanceof GatewayError && error.code === 'request_not_found') return { status: 'not_found' }; throw error; }
          if (response.status === 401 && !refreshedCredentials && credentials.transport === 'gateway' && input.account.recoverModelCredentials) {
            refreshedCredentials = true;
            await response.body?.cancel();
            const updated = await input.account.recoverModelCredentials(credentials.keyVersion);
            if (updated.accountId !== credentials.accountId || updated.baseUrl !== credentials.baseUrl) throw new GatewayError('supplier_binding_changed', 409);
            if (updated.modelKey !== credentials.modelKey) {
              credentials = updated;
              return lookupOnce();
            }
          }
          if (response.status === 401) throw new GatewayError('auth_required', 401);
          if (response.status === 404) {
            if (videoTranscription) {
              const failure = await response.json().catch(() => null) as { error?: { code?: string } } | null;
              if (failure?.error?.code !== 'request_not_found') throw new GatewayError('gateway_unavailable');
              if (transcriptionRecovery?.read().accepted) return { status: 'waiting_remote', remoteTaskId: requestId };
            }
            return { status: 'not_found' };
          }
          if (!response.ok) throw new GatewayError('gateway_unavailable');
          const result = await response.json() as { requestId?: string; state?: string; billingState?: string };
          if (result.requestId !== requestId) throw new GatewayError('invalid_gateway_response');
          if (videoTranscription && ['reserved', 'submitting', 'waiting_upstream', 'outcome_unknown', 'succeeded', 'failed', 'canceled'].includes(result.state ?? '')) {
            transcriptionRecovery?.markAccepted();
            if (result.state === 'reserved') return { status: 'waiting_remote', remoteTaskId: requestId };
          }
          if (result.state === 'succeeded') return { status: 'succeeded', remoteTaskId: requestId };
          if (request.provider === 'opencreator-gateway-audio/transcriptions'
            && result.state === 'failed' && result.billingState !== 'released') return { status: 'waiting_remote', remoteTaskId: requestId };
          if (result.state === 'failed' || result.state === 'canceled') return { status: 'failed', remoteTaskId: requestId };
          if (result.state === 'outcome_unknown') return { status: 'not_found' };
          if (!['submitting', 'waiting_upstream'].includes(result.state ?? '')) throw new GatewayError('invalid_gateway_response');
          return { status: 'waiting_remote', remoteTaskId: requestId };
        };
        const lookup = async (): Promise<CreatorProviderLookupResult> => {
          for (let attempt = 0; ; attempt++) {
            try { return await lookupOnce(); }
            catch (error) {
              if (attempt >= 2 || signal.aborted || error instanceof GatewayError && ['task_source_mismatch', 'supplier_binding_changed', 'auth_required'].includes(error.code)) throw error;
              await delay(250 * 2 ** attempt, undefined, { signal });
            }
          }
        };
        const provider = { lookupByRequestKey: true, lookup: () => lookupResult ??= lookup() };
        await input.ledger.recover(request.id, provider);
        for (const related of input.ledger.findByRemoteTaskId(request.jobId, requestId)) {
          if (related.id !== request.id && related.gateway?.accountId === credentials.accountId && related.provider.startsWith('opencreator-gateway-')) await input.ledger.recover(related.id, provider);
        }
      } finally { await use?.release(); }
  }
  return {
    store, binding, snapshot, assertJob, queryProviderRequest,
    translationStartBinding,
    withTranslationPreflightBinding<T>(jobId: string, binding: OfficialServiceBinding, check: () => Promise<T>): Promise<T> {
      return translationPreflight.run({ jobId, binding }, check);
    },
    async runForJob<T>(jobId: string, stageRunId: string, work: () => Promise<T>): Promise<T> {
      const stage = input.readStageRun?.(stageRunId);
      const resumed = typeof stage?.progress.resumedFromStageRunId === 'string';
      const pinned = stage?.progress.videoServiceSource;
      const source = input.readJobTemplateId?.(jobId) === 'video-download' ? 'manual'
        : pinned === 'manual' || pinned === 'gateway' ? pinned
        : resumed ? input.readJobBinding?.(jobId).source : videoSource(jobId);
      const jobBinding = (stageRunId === `preflight:${jobId}` ? prospectiveTranslationBinding(jobId) : undefined)
        ?? input.readJobBinding?.(jobId);
      let original = source === 'manual' ? { source: 'manual' as const }
        : source === 'gateway' ? resumed && jobBinding?.source === 'gateway' ? jobBinding : snapshot('video-generation')
          : jobBinding ?? snapshot();
      const translation = input.readJobTemplateId?.(jobId) === 'video-translation';
      assertSnapshot(original, false, source === 'manual', translation);
      if (original.source === 'gateway' && original.bindingVersion === null) {
        original = snapshot('video-translation');
        input.finalizeJobBinding?.(jobId, original);
      }
      if (original.source === 'gateway') {
        const pinnedVideoModel = stage?.progress.videoModelId;
        const choices = typeof pinnedVideoModel === 'string'
          ? { ...(input.readJobState?.(jobId)?.officialModels as Record<string, string> | undefined), video: pinnedVideoModel }
          : input.readJobState?.(jobId)?.officialModels;
        // Task choices below still take precedence; never change the Agent/global default.
        const flash = input.readJobTemplateId?.(jobId) === 'video-translation'
          ? gatewayTranslationFlashModel(input.account.peekState().models) : undefined;
        if (flash) original = { ...original, models: { ...original.models, text: flash.id },
          capabilities: { ...original.capabilities, text: [...flash.capabilities] } };
        if (choices !== undefined) {
          if (!choices || typeof choices !== 'object' || Array.isArray(choices)) throw new GatewayError('invalid_model', 400);
          original = { ...original, models: { ...original.models }, capabilities: { ...original.capabilities } };
          const catalog = input.account.peekState().models;
          for (const [modality, id] of Object.entries(choices)) {
            const selected = catalog.find(candidate => candidate.modality === modality && gatewayModelIdMatches(candidate.id, id) && gatewayModelReady(candidate) && (modality !== 'text' || candidate.capabilities.includes('chat') || candidate.capabilities.includes('responses')));
            if (!selected) {
              const resumed = typeof input.readStageRun?.(stageRunId)?.progress.resumedFromStageRunId === 'string';
              if (!resumed || !['image', 'video'].includes(modality) || typeof id !== 'string') throw new GatewayError('invalid_model', 400);
              original.models[modality] = id;
              continue;
            }
            original.models[modality] = typeof id === 'string' ? id : selected.id; original.capabilities[modality] = [...selected.capabilities];
          }
        }
      }
      let logicalId = stageRunId;
      if (original.source === 'gateway' && input.readStageRun) {
        let stage = input.readStageRun(stageRunId);
        const visited = new Set<string>();
        while (stage && typeof stage.progress.resumedFromStageRunId === 'string') {
          visited.add(stage.id);
          const parent = input.readStageRun(stage.progress.resumedFromStageRunId);
          if (!parent || parent.jobId !== jobId || parent.stageId !== stage.stageId || parent.scopeKey !== stage.scopeKey || visited.has(parent.id)) throw new GatewayError('request_identity_unavailable', 409);
          logicalId = parent.id; stage = parent;
        }
      }
      let failed = false;
      try {
        return await context.run({ snapshot: original, logicalId, stageRunId, jobId, allowManualSource: source === 'manual' }, work);
      } catch (error) {
        failed = true;
        throw error;
      } finally {
        // A completed response can precede the gateway's accounting receipt.
        const requests = [...inFlight.entries()].filter(([, entry]) => entry.stageRunId === stageRunId);
        if (failed) for (const [controller] of requests) controller.abort();
        await Promise.all(requests.map(([, entry]) => entry.done));
        const pending = input.ledger?.requestsForStage(stageRunId).filter(request => request.gateway !== undefined
          && ['submitting', 'waiting_remote', 'unknown_remote_acceptance'].includes(request.status)) ?? [];
        for (let offset = 0; offset < pending.length; offset += 3) {
          await Promise.allSettled(pending.slice(offset, offset + 3).map(queryProviderRequest));
        }
      }
    },
    async revoke() {
      capabilities.clear(); remoteTasks.clear();
      const pending = [...inFlight.values()].map(entry => entry.done);
      for (const controller of inFlight.keys()) controller.abort();
      await direct?.close();
      await Promise.all(pending);
    },
    isBusy() { return inFlight.size > 0 || remoteTasks.size > 0 || direct?.isBusy() === true; },
    async register(server: FastifyInstance) {
      await server.register(async scoped => {
        scoped.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: 64 * 1024 * 1024 }, (_r, body, done) => done(null, body));
        scoped.addContentTypeParser(/^(image|video|audio)\//, { parseAs: 'buffer', bodyLimit: 100_000_000 }, (_r, body, done) => done(null, body));
        scoped.route({ method: ['GET', 'POST'], url: `${prefix}/*`, bodyLimit: 100_000_000, async handler(request, reply) {
          const token = request.headers.authorization?.replace(/^Bearer /, '');
          const original = token ? capabilities.get(token) : undefined;
          if (!original || token !== original.token) return reply.code(401).send({ error: { code: 'auth_required', message: 'Local authorization has expired' } });
          const resource = (request.params as { '*': string })['*'];
          if (!/^(chat\/completions|responses|images\/(generations|edits)|audio\/(speech|transcriptions)|video\/(quotes|assets|jobs(\/[A-Za-z0-9_-]{12,128}(\/result)?)?)|videos\/tasks|requests\/[A-Za-z0-9_-]{12,128}(\/result)?)$/.test(resource)) return reply.code(404).send({ error: { code: 'capability_unsupported', message: 'Operation is unavailable' } });
          const controller = new AbortController();
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(resource === 'audio/speech' ? 600_000 : 180_000)]);
          let complete!: () => void;
          inFlight.set(controller, { stageRunId: original.stageRunId, done: new Promise<void>(resolve => { complete = resolve; }) });
          let streaming = false;
          let releaseUse: (() => Promise<void>) | undefined;
          const chatStream = request.method === 'POST' && resource === 'chat/completions' && (request.body as { stream?: unknown })?.stream === true;
          let heartbeat: NodeJS.Timeout | undefined;
          const disconnected = () => { if (!reply.raw.writableFinished) controller.abort(); };
          reply.raw.once('close', disconnected);
          const finish = () => {
            clearInterval(heartbeat); reply.raw.removeListener('close', disconnected);
            inFlight.delete(controller); void releaseUse?.(); releaseUse = undefined; complete();
          };
          type StreamErrorMeta = { upstreamMessage?: string; param?: string; requestId?: string };
          const sendStreamError = (error: unknown, transportCode?: string) => {
            clearInterval(heartbeat);
            heartbeat = undefined;
            const meta = error instanceof GatewayError ? (error as GatewayError & StreamErrorMeta) : undefined;
            if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.end(`data: ${JSON.stringify({ error: {
              code: error instanceof GatewayError ? error.code : 'gateway_unavailable',
              status: error instanceof GatewayError ? error.status : 503,
              ...(transportCode ? { upstreamCode: transportCode, transportCode } : {}),
              ...(meta?.param ? { param: meta.param } : {}),
              ...(meta?.requestId ? { request_id: meta.requestId } : {}),
              type: 'upstream_error',
              message: meta?.upstreamMessage
                ?? (transportCode
                  ? `Official service request could not be completed (${transportCode})`
                  : 'Official service request could not be completed')
            } })}\n\n`);
          };
          let receipt: CreatorProviderRequest | undefined;
          let reconcile = async () => {};
          const markUnknown = (error?: unknown) => {
            if (!receipt || !input.ledger) return;
            receipt = input.ledger.findLatest(receipt.provider, receipt.requestKey);
            if (receipt && ['submitting', 'waiting_remote'].includes(receipt.status)) receipt = input.ledger.markUnknownRemoteAcceptance(receipt.id, error);
            if (error !== undefined) {
              const transportCode = error instanceof GatewayError ? undefined : sanitizeTransportCauseCode(error);
              request.log.warn({ requestId: receipt?.remoteTaskId, code: error instanceof GatewayError ? error.code : 'gateway_status_lookup_failed', ...(transportCode ? { transportCode } : {}) }, 'Gateway request status could not be confirmed');
            }
          };
          try {
            // 提前建立 SSE 连接，避免账号协调和上游准备耗尽 Krillin 的响应头等待时间。
            if (chatStream) {
              reply.hijack();
              reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-store, no-transform', connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
              // go-openai includes SSE comments in its error buffer, obscuring later API errors.
              const keepAlive = `data: ${JSON.stringify({ id: `chatcmpl-${randomUUID()}`, object: 'chat.completion.chunk',
                created: Math.floor(Date.now() / 1000), model: (request.body as { model?: string })?.model ?? '', choices: [] })}\n\n`;
              reply.raw.write(keepAlive);
              heartbeat = setInterval(() => { if (!reply.raw.destroyed && !reply.raw.writableEnded) reply.raw.write(keepAlive); }, 10_000);
              heartbeat.unref();
            }
            const use = await input.account.beginModelUse?.({ recovery: request.method === 'GET' }); releaseUse = use?.release;
            signal.throwIfAborted();
            const credentials = use?.credentials ?? await input.account.modelCredentials();
            signal.throwIfAborted();
            if (capabilities.get(original.token) !== original || credentials.accountId !== original.accountId) throw new GatewayError('auth_required', 401);
            if (credentials.baseUrl !== original.supplierBase) throw new GatewayError('supplier_binding_changed', 409);
            const headers: Record<string,string> = { Authorization: `Bearer ${credentials.modelKey}`, 'Content-Type': request.headers['content-type'] ?? 'application/json' };
            if (request.headers.prefer === 'respond-async' && resource.startsWith('images/')) headers.Prefer = 'respond-async';
            const identity = request.headers['idempotency-key'];
            let body = request.method === 'GET' ? undefined : Buffer.isBuffer(request.body) ? new Uint8Array(request.body) : JSON.stringify(request.body);
            const digest = request.method === 'POST' && resource !== 'video/assets' && (isDirectTransport(credentials.transport) || (original.logicalId && typeof identity !== 'string')) ? await requestDigest(request.body, headers['Content-Type']!) : undefined;
            signal.throwIfAborted();
            if (request.method === 'POST') headers['Idempotency-Key'] = typeof identity === 'string' ? identity : original.logicalId
              ? `creator:${createHash('sha256').update(JSON.stringify([original.logicalId, resource, digest])).digest('hex')}`
              : randomUUID();
            const gatewayTranscription = credentials.transport === 'gateway' && resource === 'audio/transcriptions' && request.method === 'POST';
            const videoTranscription = gatewayTranscription && original.jobId && original.stageRunId
              && input.readJobTemplateId?.(original.jobId) === 'video-translation'
              && input.readStageRun?.(original.stageRunId)?.stageId === 'subtitle';
            let priorTranscription = false;
            if (input.ledger && original.logicalId && original.jobId && digest && /^(chat\/completions|responses|images\/(generations|edits)|audio\/(speech|transcriptions))$/.test(resource)) {
              const provider = `opencreator-gateway-${resource}`;
              if (gatewayTranscription && original.stageRunId && input.readStageRun && typeof identity !== 'string') {
                let stage = input.readStageRun(original.stageRunId);
                while (stage) {
                  const key = `creator:${createHash('sha256').update(JSON.stringify([stage.id, resource, digest])).digest('hex')}`;
                  receipt = input.ledger.findLatest(provider, key);
                  if (receipt || typeof stage.progress.resumedFromStageRunId !== 'string') break;
                  stage = input.readStageRun(stage.progress.resumedFromStageRunId);
                }
                // Distinct segments in this run can progress while an earlier receipt is being reconciled.
                if (!receipt && input.ledger.pendingForStage({ jobId: original.jobId, stageId: 'subtitle' })
                  .some(entry => entry.provider === provider && entry.stageRunId !== original.stageRunId)) {
                  throw new GatewayError('request_outcome_unknown', 409);
                }
              }
              const requestKey = receipt?.requestKey ?? headers['Idempotency-Key']!;
              headers['Idempotency-Key'] = requestKey;
              receipt ??= input.ledger.findLatest(provider, requestKey);
              priorTranscription = gatewayTranscription && receipt !== undefined;
              receipt ??= input.ledger.registerBeforeSubmit({ jobId: original.jobId, stageRunId: original.stageRunId ?? original.logicalId,
                scopeKey: input.readStageRun?.(original.stageRunId ?? original.logicalId)?.scopeKey,
                provider, requestKey, request: { operation: resource, fingerprint: digest }, gateway: { accountId: original.accountId, bindingVersion: original.bindingVersion, logicalId: requestKey } });
              if (receipt.status === 'registered') receipt = input.ledger.markSubmitting(receipt.id);
              reconcile = async () => {
                try {
                  await queryProviderRequest(input.ledger!.findLatest(receipt!.provider, receipt!.requestKey) ?? receipt!);
                } catch (error) { markUnknown(error); }
              };
            }
            signal.throwIfAborted();
            let response: Response;
            if (isDirectTransport(credentials.transport)) {
              if (!direct) throw new GatewayError('services_not_ready');
              let modelMetadata: GatewayModel | undefined;
              let cachedResponse: Response | undefined;
              if (request.method === 'POST') {
                const modality = resource.startsWith('images/') ? 'image' : resource === 'audio/speech' ? 'speech' : resource === 'audio/transcriptions' ? 'transcription' : resource.startsWith('video') ? 'video' : 'text';
                const model = Buffer.isBuffer(request.body)
                  ? (await new Request('http://localhost', { method: 'POST', headers: { 'Content-Type': headers['Content-Type']! }, body: new Uint8Array(request.body) }).formData()).get('model')
                  : (request.body as { model?: unknown })?.model;
                modelMetadata = credentials.models.find(candidate => candidate.modality === modality && gatewayModelIdMatches(candidate.id, model));
                if (!modelMetadata) {
                  if (modality === 'image' || modality === 'video') cachedResponse = await direct.replay(credentials.accountId, headers['Idempotency-Key']!, digest ?? '');
                  if (!cachedResponse) throw new GatewayError('invalid_model', 400);
                }
              }
              response = cachedResponse ?? await direct.request({ account: credentials.accountId, baseUrl: credentials.baseUrl, key: credentials.modelKey, resource, method: request.method, body: request.body, contentType: headers['Content-Type']!, identity: headers['Idempotency-Key'] ?? '', fingerprint: digest ?? '', signal, model: modelMetadata, asyncImage: request.headers.prefer === 'respond-async',
                onModelFailure: async (id, modality, facts) => { await input.account.reportModelFailure?.(credentials, id, modality, facts); },
                onModelSuccess: async (id, modality, operation) => { await input.account.reportModelSuccess?.(credentials, id, modality, operation); } });
            } else {
              if (credentials.transport === 'gateway' && request.method === 'POST' && resource.startsWith('images/')) {
                const id = Buffer.isBuffer(request.body)
                  ? (await new Request('http://localhost', { method: 'POST', headers: { 'Content-Type': headers['Content-Type']! }, body: new Uint8Array(request.body) }).formData()).get('model')
                  : (request.body as { model?: unknown })?.model;
                const model = credentials.models.find(model => gatewayModelIdMatches(model.id, id) && model.modality === 'image');
                const native = model?.catalogSchema === 2 ? { body: request.body, contentType: headers['Content-Type']! }
                  : await chatAnywhereImage(resource, request.body, headers['Content-Type']!, model);
                headers['Content-Type'] = native.contentType;
                body = Buffer.isBuffer(native.body) ? new Uint8Array(native.body) : JSON.stringify(native.body);
              }
              const gatewayRequest = async (target: string, method = 'GET', payload?: typeof body, options?: {
                probeSignal?: AbortSignal;
                recoverTransportError?: (error: unknown, resend: () => Promise<Response>) => Promise<Response>;
              }): Promise<Response> => {
                const requestSignal = options?.probeSignal ?? signal;
                const requestOnce = () => {
                  const send = (requestHeaders: Record<string, string>) => officialFetch(`${credentials.baseUrl}/${target}`, { method, headers: requestHeaders, body: payload, redirect: 'error', signal: requestSignal });
                if (videoTranscription && original.jobId && input.readJobBinding) {
                  assertSnapshot(input.readJobBinding(original.jobId), true);
                  if (capabilities.get(original.token) !== original) throw new GatewayError('auth_required', 401);
                }
                  const telemetry = input.telemetry;
                  let trace: Parameters<CreatorTelemetrySink['gatewayCall']>[0] | undefined;
                  try {
                    if (credentials.transport === 'gateway' && telemetry?.traceEnabled() && original.jobId && original.stageRunId) {
                      const feature = input.readJobTemplateId?.(original.jobId);
                      const lookup = /^(?:requests|video\/jobs)\/[A-Za-z0-9_-]{12,128}(?:\/result)?$/.test(target);
                      const operation = lookup ? target.endsWith('/result') ? 'result_read' : 'status_lookup' : target;
                      if (feature && supportsCreatorTaskTrace(feature)
                        && /^(?:result_read|status_lookup|audio\/(?:speech|transcriptions)|chat\/completions|responses|images\/(?:generations|edits)|video\/(?:jobs|quotes|assets))$/.test(operation)) {
                        const stageId = input.readStageRun?.(original.stageRunId)?.stageId;
                        trace = { event_type: 'request_started', feature, task_id: original.jobId, attempt_id: original.stageRunId,
                          ...(stageId ? { stage_id: stageId } : {}), operation, call_id: randomUUID() };
                        telemetry.gatewayCall(trace);
                      }
                    }
                  } catch { trace = undefined; }
                  if (!trace) return send(headers);
                  const facts = trace;
                  const started = performance.now();
                  const finish = (response?: Response, error?: unknown) => {
                    try {
                      const id = response?.headers.get('x-request-id') ?? (target.startsWith('requests/') ? target.split('/')[1] : undefined);
                      const transportCode = response ? undefined : sanitizeTransportCauseCode(error);
                      telemetry?.gatewayCall({ ...facts, event_type: 'request_finished',
                        outcome: response?.ok ? 'succeeded' : 'failed', duration_ms: Math.round(performance.now() - started),
                        ...(response ? { http_status: response.status } : { code: requestSignal.aborted ? 'request_aborted' : transportCode ?? 'transport_error' }),
                        ...(id && /^ocreq_[0-9a-f]{48}$/.test(id) ? { gateway_request_id: id } : {}) });
                    } catch { /* Telemetry is best effort. */ }
                  };
                  return send({ ...headers, 'X-OC-Call-ID': facts.call_id! }).then(response => { finish(response); return response; }, error => { finish(undefined, error); throw error; });
                };
                let result: Response;
                try { result = await requestOnce(); }
                catch (error) {
                  if (!options?.recoverTransportError || requestSignal.aborted) throw error;
                  return options.recoverTransportError(error, requestOnce);
                }
                if (!options?.probeSignal && credentials.transport === 'gateway' && result.status === 401 && input.account.recoverModelCredentials) {
                  await result.body?.cancel();
                  const updated = await input.account.recoverModelCredentials(credentials.keyVersion);
                  if (updated.accountId !== credentials.accountId || updated.baseUrl !== credentials.baseUrl) throw new GatewayError('supplier_binding_changed', 409);
                  if (updated.modelKey !== headers.Authorization?.replace(/^Bearer /, '')) {
                    headers.Authorization = `Bearer ${updated.modelKey}`;
                    result = await requestOnce();
                  }
                }
                return result;
              };
              let resolvedTranscription: Response | undefined;
              if (videoTranscription && receipt && input.ledger) {
                const ledger = input.ledger;
                const parentId = input.readStageRun?.(original.stageRunId!)?.progress.resumedFromStageRunId;
                const parent = typeof parentId === 'string' ? input.readStageRun?.(parentId) : undefined;
                const manualRetryOf = parent?.status === 'failed' && parent.errorCode === 'audio_transcription_submission_unconfirmed'
                  ? parent.id : undefined;
                const resolveReceipt = (entry: CreatorProviderRequest, previous: boolean) => {
                  const id = `ocreq_${createHash('sha256').update(`${credentials.accountId}:${entry.requestKey}`).digest('hex').slice(0, 48)}`;
                  if (entry.jobId !== original.jobId || entry.gateway?.accountId !== credentials.accountId
                    || entry.gateway.bindingVersion !== original.bindingVersion || (entry.remoteTaskId && entry.remoteTaskId !== id)) {
                    throw new GatewayError('task_source_mismatch', 409);
                  }
                  const state = ledger.transcriptionRecovery(entry.id, credentials.baseUrl);
                  if (!state) throw new GatewayError('task_source_mismatch', 409);
                  return resolveVideoTranscription({
                    id, previous, state, signal, manualRetryOf, retryDelays: input.videoTranscriptionRetryDelays,
                    mayReplay: !['succeeded', 'canceled'].includes(entry.status)
                      && (entry.status !== 'failed' || entry.stageRunId !== original.stageRunId),
                    request: (target, lookupSignal) => gatewayRequest(target, 'GET', undefined, { probeSignal: lookupSignal }),
                    submit: () => gatewayRequest(resource, request.method, body),
                    onReplay: () => request.log.info({ gatewayRequestId: id, stageRunId: original.stageRunId, replays: state.read().replays }, 'Replaying missing transcription request'),
                    onReconciliation: (initial, resolution, code) => console.warn(JSON.stringify({
                      event: 'gateway_transcription_reconciliation', gatewayRequestId: id,
                      initialStatus: initial.status, resolution, publicCode: code
                    }))
                  });
                };
                const first = receipt;
                const key = first.id;
                const shared = resolvingTranscriptions.get(key);
                if (shared) {
                  const result = await shared;
                  receipt = result.receipt;
                  resolvedTranscription = result.response.clone();
                } else {
                  const work = (async () => {
                    const result = await resolveReceipt(first, priorTranscription);
                    if (!result.mayStartNewAttempt || first.stageRunId === original.stageRunId) return { response: result.response, receipt: first };
                    const requestKey = `creator:${createHash('sha256').update(JSON.stringify([original.stageRunId, resource, digest])).digest('hex')}`;
                    headers['Idempotency-Key'] = requestKey;
                    receipt = ledger.findLatest(first.provider, requestKey) ?? ledger.registerBeforeSubmit({
                      jobId: original.jobId!, stageRunId: original.stageRunId!,
                      scopeKey: input.readStageRun?.(original.stageRunId!)?.scopeKey, provider: first.provider, requestKey,
                      request: { operation: resource, fingerprint: digest! },
                      gateway: { accountId: original.accountId, bindingVersion: original.bindingVersion, logicalId: requestKey }
                    });
                    const previous = receipt.status !== 'registered';
                    if (!previous) receipt = ledger.markSubmitting(receipt.id);
                    return { response: (await resolveReceipt(receipt, previous)).response, receipt };
                  })();
                  resolvingTranscriptions.set(key, work);
                  try {
                    const result = await work;
                    receipt = result.receipt;
                    resolvedTranscription = result.response.clone();
                  } finally { resolvingTranscriptions.delete(key); }
                }
              }
              const videoRecoveryHandled = resolvedTranscription !== undefined;
              const pendingTranscription = (id: string) => Response.json({ error: { code: 'request_outcome_unknown', message: 'Transcription request is pending verification' } },
                { status: 409, headers: { 'X-Request-ID': id } });
              const transcriptionStatus = async (id: string, probe?: Response): Promise<'pending' | 'released' | Response> => {
                const status = probe ?? await gatewayRequest(`requests/${id}`);
                if (!status.ok) { await status.body?.cancel(); return 'pending'; }
                const value = await status.json() as { requestId?: string; state?: string; billingState?: string };
                if (value.requestId !== id) throw new GatewayError('invalid_gateway_response');
                if (value.state === 'succeeded') {
                  const result = await gatewayRequest(`requests/${id}/result`);
                  if (result.status !== 200 || !result.headers.get('content-type')?.startsWith('application/json')) {
                    await result.body?.cancel(); return 'pending';
                  }
                  if (receipt && input.ledger && ['submitting', 'waiting_remote', 'unknown_remote_acceptance'].includes(receipt.status)) {
                    receipt = await input.ledger.recover(receipt.id, { lookupByRequestKey: false,
                      lookup: async () => ({ status: 'succeeded', remoteTaskId: id }) });
                  }
                  return result;
                }
                if (value.state === 'failed' && value.billingState === 'released') {
                  if (receipt && input.ledger && ['submitting', 'waiting_remote', 'unknown_remote_acceptance'].includes(receipt.status)) {
                    receipt = await input.ledger.recover(receipt.id, { lookupByRequestKey: false,
                      lookup: async () => ({ status: 'failed', remoteTaskId: id }) });
                  }
                  return 'released';
                }
                if (!['reserved', 'submitting', 'waiting_upstream', 'outcome_unknown', 'failed', 'canceled'].includes(value.state ?? '')) throw new GatewayError('invalid_gateway_response');
                return 'pending';
              };
              const recoverInitialTranscription = (requestKey: string) => async (error: unknown, resend: () => Promise<Response>) => {
                const id = `ocreq_${createHash('sha256').update(`${credentials.accountId}:${requestKey}`).digest('hex').slice(0, 48)}`;
                const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(2_000)]);
                const probe = await gatewayRequest(`requests/${id}`, 'GET', undefined, { probeSignal }).catch(() => undefined);
                if (probe?.status === 404) {
                  const failure = await probe.json().catch(() => null) as { error?: { code?: string } } | null;
                  if (failure?.error?.code === 'request_not_found' && !probeSignal.aborted) return resend();
                  throw error;
                }
                if (!probe?.ok) { await probe?.body?.cancel(); throw error; }
                const status = await transcriptionStatus(id, probe);
                return status instanceof Response ? status : pendingTranscription(id);
              };
              if (!videoRecoveryHandled && priorTranscription && receipt && receipt.status !== 'registered') {
                const id = receipt.remoteTaskId ?? `ocreq_${createHash('sha256').update(`${credentials.accountId}:${receipt.requestKey}`).digest('hex').slice(0, 48)}`;
                const prior = receipt.status === 'failed' && !receipt.remoteTaskId ? 'released' : await transcriptionStatus(id);
                if (prior instanceof Response) resolvedTranscription = prior;
                else if (prior === 'pending' || receipt.stageRunId === original.stageRunId) resolvedTranscription = pendingTranscription(id);
                else {
                  const requestKey = `creator:${createHash('sha256').update(JSON.stringify([original.stageRunId, resource, digest])).digest('hex')}`;
                  headers['Idempotency-Key'] = requestKey;
                  receipt = input.ledger!.findLatest(receipt.provider, requestKey) ?? input.ledger!.registerBeforeSubmit({ jobId: original.jobId!, stageRunId: original.stageRunId!,
                    scopeKey: input.readStageRun?.(original.stageRunId!)?.scopeKey, provider: receipt.provider, requestKey,
                    request: { operation: resource, fingerprint: digest! }, gateway: { accountId: original.accountId, bindingVersion: original.bindingVersion, logicalId: requestKey } });
                  if (receipt.status === 'registered') receipt = input.ledger!.markSubmitting(receipt.id);
                  resolvedTranscription = await gatewayRequest(resource, request.method, body);
                }
              }
              const resumeSpeech = credentials.transport === 'gateway' && resource === 'audio/speech' && request.method === 'POST' && receipt?.remoteTaskId;
              const speechResponse = (accepted?: Response) => resolveGatewaySpeech({ response: accepted, requestId: receipt?.remoteTaskId ?? undefined,
                  signal, request: gatewayRequest, async onReceipt(value) {
                    if (!receipt || !input.ledger) return;
                    if (['submitting', 'waiting_remote', 'unknown_remote_acceptance'].includes(receipt.status)) receipt = input.ledger.markWaitingRemote(receipt.id, value.requestId);
                    receipt = await input.ledger.recover(receipt.id, { lookupByRequestKey: false, async lookup() {
                      if (value.state === 'succeeded') return { status: 'succeeded', remoteTaskId: value.requestId };
                      if (value.state === 'failed' || value.state === 'canceled') return { status: 'failed', remoteTaskId: value.requestId };
                      if (value.state === 'outcome_unknown') return { status: 'not_found' };
                      return { status: 'waiting_remote', remoteTaskId: value.requestId };
                    } });
                  } });
              if (resumeSpeech) response = await speechResponse();
              else {
                response = resolvedTranscription ?? await gatewayRequest(resource, request.method, body,
                  gatewayTranscription && receipt && !priorTranscription ? { recoverTransportError: recoverInitialTranscription(receipt.requestKey) } : undefined);
                if (credentials.transport === 'gateway' && resource === 'audio/speech' && request.method === 'POST' && response.status === 202) response = await speechResponse(response);
              }
              if (gatewayTranscription && !videoRecoveryHandled && (response.status === 202 || response.status === 503)) {
                const id = response.headers.get('x-request-id');
                const error = response.status === 503 ? (await response.clone().json().catch(() => null)) as { error?: { code?: string } } | null : null;
                if (id && /^ocreq_[0-9a-f]{48}$/.test(id) && (response.status === 202 || error?.error?.code === 'request_outcome_unknown')) {
                  if (receipt && input.ledger && ['submitting', 'waiting_remote', 'unknown_remote_acceptance'].includes(receipt.status)) receipt = input.ledger.markWaitingRemote(receipt.id, id);
                  await response.body?.cancel();
                  const status = await transcriptionStatus(id);
                  console.warn(JSON.stringify({ event: 'gateway_transcription_reconciliation', gatewayRequestId: id,
                    initialStatus: response.status, resolution: status instanceof Response ? 'succeeded' : status,
                    publicCode: error?.error?.code ?? (response.status === 202 ? 'accepted' : 'unknown') }));
                  response = status instanceof Response ? status : pendingTranscription(id);
                }
              }
            }
            signal.throwIfAborted();
            const id = response.headers.get('x-request-id');
            if (!chatStream) {
              reply.code(response.status).header('Cache-Control', 'no-store');
              reply.header('Content-Type', response.headers.get('content-type') ?? 'application/json');
              if (id) reply.header('X-Request-ID', id);
            }
            if (receipt && input.ledger) {
              receipt = input.ledger.findLatest(receipt.provider, receipt.requestKey);
              if (receipt && ['submitting', 'waiting_remote', 'unknown_remote_acceptance'].includes(receipt.status)) {
                // A trace ID on a rejected request is not an accepted model request.
                if (!response.ok && [400, 401, 402, 403, 404, 413, 415, 422, 429].includes(response.status)
                  && receipt.status !== 'unknown_remote_acceptance') receipt = input.ledger.markFailed(receipt.id);
                else if (id && /^[A-Za-z0-9_-]{12,128}$/.test(id)) receipt = input.ledger.markWaitingRemote(receipt.id, id);
                else markUnknown();
              }
            }
            if (resource === 'video/jobs' || resource === 'videos/tasks' || (response.status === 202 && resource.startsWith('images/')) || /^(requests|video\/jobs)\/[A-Za-z0-9_-]+$/.test(resource)) {
              const value = await response.json() as { requestId?: string; state?: string };
              if (value.requestId) {
                if (['succeeded','failed','canceled','outcome_unknown'].includes(value.state ?? '')) remoteTasks.delete(value.requestId);
                else if (resource === 'video/jobs' || resource === 'videos/tasks' || remoteTasks.has(value.requestId)) remoteTasks.add(value.requestId);
                if (request.method === 'GET' && original.jobId && input.ledger && /^requests\//.test(resource)) {
                  for (const entry of input.ledger.findByRemoteTaskId(original.jobId, value.requestId).filter(item => item.provider.startsWith('opencreator-gateway-images/'))) {
                    await input.ledger.recover(entry.id, { lookupByRequestKey: false, async lookup() {
                      if (value.state === 'succeeded') return { status: 'succeeded' };
                      if (value.state === 'failed') return { status: 'failed' };
                      if (value.state === 'outcome_unknown') return { status: 'not_found' };
                      return { status: 'waiting_remote', remoteTaskId: value.requestId! };
                    } });
                  }
                }
              }
              return value;
            }
            if (chatStream && !response.ok) {
              let upstreamError: { code?: unknown; message?: unknown; param?: unknown } | undefined;
              try {
                const text = (await response.text()).slice(0, 64 * 1024);
                const parsed = JSON.parse(text) as { error?: { code?: unknown; message?: unknown; param?: unknown } };
                if (parsed?.error && typeof parsed.error === 'object') upstreamError = parsed.error;
              } catch { /* Preserve HTTP status for non-JSON error responses. */ }
              const code = typeof upstreamError?.code === 'string' && upstreamError.code.trim()
                ? upstreamError.code.trim()
                : response.status === 402 ? 'credits_insufficient' : 'official_service_unavailable';
              const gatewayError = Object.assign(new GatewayError(code, response.status), {
                ...(typeof upstreamError?.message === 'string' && upstreamError.message.trim()
                  ? { upstreamMessage: upstreamError.message.trim().slice(0, 1_000) } : {}),
                ...(typeof upstreamError?.param === 'string' && upstreamError.param.trim()
                  ? { param: upstreamError.param.trim() } : {}),
                ...(id ? { requestId: id } : {})
              });
              throw gatewayError;
            }
            if (chatStream && !response.headers.get('content-type')?.includes('text/event-stream')) {
              const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
              if (contentType.includes('application/json') || contentType.includes('+json')) {
                const payload = await response.json().catch(() => null) as {
                  id?: unknown;
                  created?: unknown;
                  model?: unknown;
                  error?: { code?: unknown; message?: unknown; param?: unknown; status?: unknown };
                  choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
                  usage?: unknown;
                } | null;
                if (payload?.error && typeof payload.error === 'object') {
                  const status = typeof payload.error.status === 'number' ? payload.error.status : 502;
                  const code = typeof payload.error.code === 'string' && payload.error.code.trim()
                    ? payload.error.code.trim() : 'official_service_unavailable';
                  throw Object.assign(new GatewayError(code, status), {
                    ...(typeof payload.error.message === 'string' && payload.error.message.trim()
                      ? { upstreamMessage: payload.error.message.trim().slice(0, 1_000) } : {}),
                    ...(typeof payload.error.param === 'string' && payload.error.param.trim()
                      ? { param: payload.error.param.trim() } : {}),
                    ...(id ? { requestId: id } : {})
                  });
                }
                const firstChoice = Array.isArray(payload?.choices) ? payload.choices[0] : undefined;
                const rawContent = firstChoice?.message?.content;
                const content = typeof rawContent === 'string'
                  ? rawContent
                  : Array.isArray(rawContent)
                    ? rawContent.map(part => (typeof (part as { text?: unknown })?.text === 'string' ? (part as { text: string }).text : '')).join('')
                    : undefined;
                if (content !== undefined) {
                  clearInterval(heartbeat);
                  heartbeat = undefined;
                  const chunkId = typeof payload?.id === 'string' && payload.id ? payload.id : `chatcmpl-${randomUUID()}`;
                  const created = typeof payload?.created === 'number' ? payload.created : Math.floor(Date.now() / 1000);
                  const model = typeof payload?.model === 'string' && payload.model
                    ? payload.model : ((request.body as { model?: string })?.model ?? '');
                  const finishReason = typeof firstChoice?.finish_reason === 'string' && firstChoice.finish_reason
                    ? firstChoice.finish_reason : 'stop';
                  if (!reply.raw.destroyed && !reply.raw.writableEnded) {
                    reply.raw.write(`data: ${JSON.stringify({ id: chunkId, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] })}\n\n`);
                    if (content) reply.raw.write(`data: ${JSON.stringify({ id: chunkId, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
                    reply.raw.write(`data: ${JSON.stringify({ id: chunkId, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: {}, finish_reason: finishReason }] })}\n\n`);
                    if (payload?.usage !== undefined) reply.raw.write(`data: ${JSON.stringify({ id: chunkId, object: 'chat.completion.chunk', created, model, choices: [], usage: payload.usage })}\n\n`);
                    reply.raw.end('data: [DONE]\n\n');
                  }
                  await reconcile();
                  return reply;
                }
              } else {
                await response.body?.cancel();
              }
              throw new GatewayError('invalid_gateway_response', 503);
            }
            if (!response.body) return reply.send();
            const stream = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
            streaming = true;
            stream.once('close', () => { void reconcile().finally(finish); });
            const abort = () => stream.destroy(new Error('Official service forwarding was interrupted'));
            signal.addEventListener('abort', abort, { once: true });
            stream.once('close', () => signal.removeEventListener('abort', abort));
            if (chatStream) {
              clearInterval(heartbeat);
              heartbeat = undefined;
              stream.once('error', sendStreamError);
              stream.pipe(reply.raw);
              return reply;
            }
            return reply.send(stream);
          } catch (error) {
            const transportCode = error instanceof GatewayError ? undefined : sanitizeTransportCauseCode(error);
            if (receipt?.remoteTaskId) await reconcile();
            else if (receipt && input.ledger && error instanceof GatewayError && [400, 401, 402, 403, 404, 422, 429].includes(error.status) && ['submitting', 'waiting_remote'].includes(receipt.status)) receipt = input.ledger.markFailed(receipt.id);
            else markUnknown();
            if (transportCode) {
              request.log.warn({ resource, code: 'gateway_unavailable', transportCode }, 'Official gateway transport request failed');
            }
            if (chatStream) { sendStreamError(error, transportCode); return reply; }
            return reply.code(error instanceof GatewayError ? error.status : 503).send({
              error: {
                code: error instanceof GatewayError ? error.code : 'gateway_unavailable',
                ...(transportCode ? { upstreamCode: transportCode, transportCode } : {}),
                message: transportCode
                  ? `Official service request could not be completed (${transportCode})`
                  : 'Official service request could not be completed'
              }
            });
          } finally { if (!streaming) finish(); }
        } });
      });
    }
  };
}

async function requestDigest(body: unknown, contentType: string): Promise<string> {
  let value = body;
  if (Buffer.isBuffer(body) && contentType.startsWith('multipart/form-data')) {
    const form = await new Request('http://localhost', { method: 'POST', headers: { 'Content-Type': contentType }, body: new Uint8Array(body) }).formData();
    const fields = await Promise.all([...form.entries()].map(async ([name, item]) => [name, typeof item === 'string' ? item : {
      mime: item.type, size: item.size, digest: createHash('sha256').update(new Uint8Array(await item.arrayBuffer())).digest('hex')
    }]));
    value = fields.sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  }
  return createHash('sha256').update(JSON.stringify(canonicalValue(value))).digest('hex');
}
function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([name, item]) => [name, canonicalValue(item)]));
  return value;
}

const TRANSPORT_CAUSE_CODES = new Set([
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'ECONNRESET',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ERR_TLS_SOCKET_DISCONNECTED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
]);

const SSL_TRANSPORT_CAUSE_CODE = /^ERR_SSL_[A-Z0-9_]{1,48}$/;

function matchTransportCauseCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const code = value.trim();
  return TRANSPORT_CAUSE_CODES.has(code) || SSL_TRANSPORT_CAUSE_CODE.test(code) ? code : undefined;
}

export function sanitizeTransportCauseCode(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let timedOut = false;
  const inspect = (value: unknown, depth: number): string | undefined => {
    if (depth >= 4 || value === null || typeof value !== 'object' || seen.has(value)) return undefined;
    seen.add(value);
    const code = matchTransportCauseCode((value as { code?: unknown }).code);
    if (code !== undefined) return code;
    if ((value as { name?: unknown }).name === 'TimeoutError') timedOut = true;
    const fromCause = inspect((value as { cause?: unknown }).cause, depth + 1);
    if (fromCause !== undefined) return fromCause;
    const nested = (value as { errors?: unknown }).errors;
    if (Array.isArray(nested)) {
      for (const item of nested.slice(0, 4)) {
        const fromItem = inspect(item, depth + 1);
        if (fromItem !== undefined) return fromItem;
      }
    }
    return undefined;
  };
  return inspect(error, 0) ?? (timedOut ? 'ETIMEDOUT' : undefined);
}
