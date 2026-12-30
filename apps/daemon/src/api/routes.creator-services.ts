import type {
  CodexImageStatus,
  CodexProviderConfig,
  CreatorServicesCapabilitiesResponse,
  CreatorServicesConfig,
  CreatorServicesCredentialField,
  CreatorTtsPreviewRequest,
  CreatorTtsProvider
} from '@opencreator/protocol';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { ZodError } from 'zod/v3';
import {
  CreatorServicesConfigStoreError,
  creatorCredentialPaths,
  parseCreatorServicesConfig,
  presentCreatorServicesConfig,
  retainCreatorServicesCredentials,
  type CreatorServicesConfigStore
} from '../creator-services/config-store.js';
import { createKrillinCreatorServicesCapabilities } from '../creator/krillin/capabilities.js';
import {
  KrillinTtsServiceError,
  type KrillinTtsService
} from '../creator/krillin/tts-service.js';
import { apiError } from './errors.js';
import { gatewayCreatorBinding } from '../gateway/creator-service-source.js';
import { probeCreatorNetwork } from '../creator-services/network-probe.js';
import { probeLxmoneAuth } from '../creator-services/lxmone.js';

export async function registerCreatorServicesRoutes(
  server: FastifyInstance,
  store: CreatorServicesConfigStore,
  readCapabilities: () => CreatorServicesCapabilitiesResponse =
    createKrillinCreatorServicesCapabilities,
  ttsService?: Pick<KrillinTtsService, 'listVoices' | 'preview'>,
  onConfigurationChanged?: () => Promise<void> | void,
  readCodexImageStatus?: () => Promise<CodexImageStatus>,
  readCodexModelStatus?: () => Promise<CodexProviderConfig>,
  networkStore: CreatorServicesConfigStore = store,
  localStore: CreatorServicesConfigStore = networkStore,
  probeFetch?: typeof fetch
): Promise<void> {
  server.get('/creator-services/network', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try { return { proxy: (await networkStore.read()).proxy }; }
    catch (error) { return sendStoreError(reply, error); }
  });
  server.patch<{ Body: unknown }>('/creator-services/network', async (request, reply) => {
    const proxy = parseNetworkProxy(request.body);
    if (proxy === undefined) {
      return reply.code(400).send(apiError('VALIDATION_FAILED', 'Enter a valid HTTP or HTTPS proxy URL'));
    }
    try {
      const current = await networkStore.read();
      const saved = await networkStore.write({ ...current, proxy });
      return { proxy: saved.proxy };
    } catch (error) { return sendStoreError(reply, error); }
  });
  server.post<{ Body: unknown }>('/creator-services/network/test', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const proxy = parseNetworkProxy(request.body);
    if (proxy === undefined) {
      return reply.code(400).send(apiError('VALIDATION_FAILED', 'Enter a valid HTTP or HTTPS proxy URL'));
    }
    return await probeCreatorNetwork(proxy);
  });
  server.get('/creator-services/capabilities', async () => readCapabilities());
  server.get('/creator-services/model/codex/status', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      return await readCodexModelStatus?.() ?? {
        authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: ''
      } satisfies CodexProviderConfig;
    } catch {
      return { authentication: 'none', apiKeyConfigured: false, baseUrl: '', model: '' } satisfies CodexProviderConfig;
    }
  });
  server.get('/creator-services/image/codex/status', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return readCodexImageStatus ? await readCodexImageStatus() : {
      authentication: 'none', ready: false, executionMode: null,
      message: 'Codex image capability checks are not configured. Update or check the Runtime.'
    } satisfies CodexImageStatus;
  });

  server.get('/creator-services/config', async (_request, reply) => {
    try {
      const config = await store.read();
      if (gatewayCreatorBinding(config)) {
        const result = presentCreatorServicesConfig(config);
        clearOfficialAddresses(result.config);
        result.configuredCredentials = [];
        return result;
      }
      return presentCreatorServicesConfig(config);
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });

  server.get('/creator-services/video/local', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try { return presentCreatorServicesConfig(await localStore.read()); }
    catch (error) { return sendStoreError(reply, error); }
  });

  server.patch<{ Body: unknown }>('/creator-services/video/local', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const body = request.body;
    if (typeof body !== 'object' || body === null || Array.isArray(body)
      || !Object.hasOwn(body, 'video') || Object.keys(body).some(key => !['video', 'clearCredentials'].includes(key))) {
      return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid local video settings'));
    }
    const update = body as { video: unknown; clearCredentials?: unknown };
    const clear = update.clearCredentials ?? [];
    if (!Array.isArray(clear) || clear.some(field => typeof field !== 'string'
      || !field.startsWith('video.') || !(creatorCredentialPaths as readonly string[]).includes(field))) {
      return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid video credential fields'));
    }
    try {
      const current = await localStore.read();
      const next = parseCreatorServicesConfig({ ...current, video: update.video });
      const saved = await localStore.write(retainCreatorServicesCredentials(next, current, clear as CreatorServicesCredentialField[]));
      return presentCreatorServicesConfig(saved);
    } catch (error) {
      if (error instanceof ZodError) return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid local video settings'));
      return sendStoreError(reply, error);
    }
  });

  server.patch<{ Body: unknown }>('/creator-services/config', async (request, reply) => {
    try {
      // Only this validation failure is a client error; other TypeErrors still
      // reach the generic store handler below.
      let update: ReturnType<typeof readCreatorServicesConfigUpdate>;
      try {
        update = readCreatorServicesConfigUpdate(request.body);
      } catch (error) {
        if (error instanceof TypeError) {
          return reply.code(400).send(apiError('VALIDATION_FAILED', error.message));
        }
        throw error;
      }
      const config = parseCreatorServicesConfig(update.config);
      const unsupportedProvider = unsupportedTranscriptionProvider(
        config,
        readCapabilities()
      );
      if (unsupportedProvider !== undefined) {
        return reply.code(400).send(apiError(
          'unsupported_capability',
          `Transcription provider is unavailable on this Runtime: ${unsupportedProvider}`
        ));
      }
      const current = await store.read();
      if (networkStore !== store) config.proxy = (await networkStore.read()).proxy;
      const saved = await store.write(retainCreatorServicesCredentials(
        config,
        current,
        update.clearCredentials
      ));
      try {
        await onConfigurationChanged?.();
      } catch (error) {
        server.log.warn({ error }, 'Creator workflow configuration reconciliation failed');
      }
      return presentCreatorServicesConfig(saved);
    } catch (error) {
      if (error instanceof ZodError) {
        const issues = error.issues.map(issue => ({
          field: issue.path.join('.'),
          message: issue.message
        }));
        const firstIssue = issues[0];
        return reply.code(400).send(apiError(
          'VALIDATION_FAILED',
          firstIssue === undefined
            ? 'Creator services configuration is invalid'
            : `Invalid field ${firstIssue.field || 'config'}: ${firstIssue.message}`,
          { fields: issues }
        ));
      }
      return sendStoreError(reply, error);
    }
  });

  server.post<{ Body: unknown }>('/creator-services/transcription/test', async (request, reply) => {
    try {
      const body = request.body as { baseUrl?: string; apiKey?: string; model?: string; timeoutMs?: number };
      const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.replace(/\/+$/, '') : '';
      const model = typeof body.model === 'string' ? body.model.trim() : '';
      if (!/^https?:\/\//i.test(baseUrl) || !model) return reply.code(400).send(apiError('VALIDATION_FAILED', 'FunASR Base URL and model are required'));
      const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), Math.min(Math.max(body.timeoutMs ?? 10000, 1000), 60000));
      try {
        const saved = await store.read();
        const configured = saved.transcription.funasr;
        const apiKey = typeof body.apiKey === 'string' && body.apiKey
          ? body.apiKey
          : configured.baseUrl.replace(/\/+$/, '') === baseUrl ? configured.apiKey : '';
        const response = await fetch(`${baseUrl}/models`, { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {}, signal: controller.signal });
        const payload = await response.json().catch(() => undefined) as { data?: Array<{ id?: string }> } | undefined;
        if (!response.ok) return reply.code(502).send(apiError('SMART_DUBBING_UPSTREAM_ERROR', `FunASR connection failed (HTTP ${response.status})`));
        const models = Array.isArray(payload?.data)
          ? payload.data.map(item => item.id).filter((id): id is string => typeof id === 'string')
          : [];
        if (!models.includes(model)) return reply.code(502).send(apiError('SMART_DUBBING_UPSTREAM_ERROR', `FunASR model ${model} is not available`));
        return { connected: true, model, models, capabilities: ['audio.transcriptions'] };
      } finally { clearTimeout(timer); }
    } catch (error) { return reply.code(502).send(apiError('SMART_DUBBING_UPSTREAM_ERROR', error instanceof Error && error.name === 'AbortError' ? 'FunASR connection timed out' : 'FunASR connection failed')); }
  });

  server.post<{ Body: unknown }>('/creator-services/lxmone/test', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const body = typeof request.body === 'object' && request.body !== null && !Array.isArray(request.body)
      ? request.body as { apiKey?: unknown; kind?: unknown }
      : {};
    const kind = body.kind === 'image' ? 'image' : 'video';
    try {
      const saved = await localStore.read();
      const apiKey = typeof body.apiKey === 'string' && body.apiKey.trim().length > 0
        ? body.apiKey.trim()
        : saved[kind].lxmone.apiKey;
      const result = await probeLxmoneAuth({ apiKey, proxy: saved.proxy, fetchImpl: probeFetch });
      if (!result.connected) {
        return reply.code(result.status === 401 ? 401 : 502).send(apiError(
          result.status === 401 ? 'UNAUTHORIZED' : 'VIDEO_GENERATION_UPSTREAM_ERROR',
          result.error ?? 'lxmone.xyz connection failed'
        ));
      }
      return { connected: true, status: result.status, models: result.models };
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });

  server.delete('/creator-services/config', async (_request, reply) => {
    try {
      const proxy = networkStore !== store ? (await networkStore.read()).proxy : undefined;
      const reset = await store.reset();
      return presentCreatorServicesConfig(proxy === undefined ? reset : await store.write({ ...reset, proxy }));
    } catch (error) {
      return sendStoreError(reply, error);
    }
  });

  if (ttsService !== undefined) {
    server.get<{
      Querystring: { provider?: string; model?: string };
    }>('/creator-services/tts/voices', async (request, reply) => {
      const provider = parseTtsProvider(request.query.provider);
      if (provider === undefined) {
        return reply.code(400).send(apiError(
          'VALIDATION_FAILED',
          'A valid TTS provider is required'
        ));
      }
      try {
        return await ttsService.listVoices(provider, request.query.model);
      } catch (error) {
        return sendTtsError(reply, error);
      }
    });

    server.post<{ Body: CreatorTtsPreviewRequest }>(
      '/creator-services/tts/preview',
      async (request, reply) => {
        const provider = parseTtsProvider(request.body?.provider);
        if (
          provider === undefined
          || typeof request.body?.voiceId !== 'string'
          || request.body.voiceId.trim().length === 0
        ) {
          return reply.code(400).send(apiError(
            'VALIDATION_FAILED',
            'A valid TTS provider and voice are required'
          ));
        }
        try {
          const result = await ttsService.preview({
            provider,
            voiceId: request.body.voiceId,
            ...(typeof request.body.model === 'string' ? { model: request.body.model } : {}),
            ...(typeof request.body.language === 'string' ? { language: request.body.language } : {}),
            ...(typeof request.body.text === 'string' ? { text: request.body.text } : {})
          });
          if (result.language) reply.header('Content-Language', result.language);
          return reply
            .header('Content-Type', result.mime)
            .header('Content-Length', String(result.content.length))
            .header('Cache-Control', 'no-store')
            .header('X-Content-Type-Options', 'nosniff')
            .send(result.content);
        } catch (error) {
          return sendTtsError(reply, error);
        }
      }
    );
  }
}

function clearOfficialAddresses(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'baseUrl' || key === 'apiKey' || key === 'proxy') (value as Record<string, unknown>)[key] = '';
    else clearOfficialAddresses(child);
  }
}

function parseNetworkProxy(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => key !== 'proxy') || typeof body.proxy !== 'string') return undefined;
  const proxy = body.proxy.trim();
  if (proxy.length > 2048) return undefined;
  if (!proxy) return proxy;
  try {
    const url = new URL(proxy);
    if (['http:', 'https:'].includes(url.protocol) && url.hostname && !url.search && !url.hash
      && (url.pathname === '/' || url.pathname === '')) return proxy;
  } catch {}
  return undefined;
}

function readCreatorServicesConfigUpdate(value: unknown): {
  config: unknown;
  clearCredentials: CreatorServicesCredentialField[];
} {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { config: value, clearCredentials: [] };
  }
  const record = value as Record<string, unknown>;
  if (!Object.hasOwn(record, 'config')) return { config: value, clearCredentials: [] };
  const clearCredentials = record.clearCredentials ?? [];
  if (!Array.isArray(clearCredentials) || clearCredentials.some(candidate => (
    typeof candidate !== 'string'
    || !(creatorCredentialPaths as readonly string[]).includes(candidate)
  ))) {
    throw new TypeError('clearCredentials must contain only supported credential fields');
  }
  return {
    config: record.config,
    clearCredentials: clearCredentials as CreatorServicesCredentialField[]
  };
}

function sendStoreError(reply: FastifyReply, error: unknown) {
  if (error instanceof CreatorServicesConfigStoreError) {
    return reply.code(503).send(apiError(error.code, 'Local configuration file is unavailable'));
  }
  throw error;
}

function sendTtsError(reply: FastifyReply, error: unknown) {
  if (error instanceof KrillinTtsServiceError) {
    return reply.code(error.statusCode).send(apiError(error.code, error.message, undefined, undefined, error.publicFacts));
  }
  throw error;
}

function parseTtsProvider(value: unknown): CreatorTtsProvider | undefined {
  if (value === 'openai' || value === 'aliyun' || value === 'minimax' || value === 'edge-tts' || value === 'volcengine') {
    return value;
  }
  return undefined;
}

function unsupportedTranscriptionProvider(
  config: CreatorServicesConfig,
  capabilities: CreatorServicesCapabilitiesResponse
): CreatorServicesConfig['transcription']['provider'] | undefined {
  const selected = capabilities.transcription.providers.find(
    candidate => candidate.provider === config.transcription.provider
  );
  return selected?.available === true ? undefined : config.transcription.provider;
}
