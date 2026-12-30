import {
  createDefaultCreatorServicesConfig,
  defaultVideoGenerationModels,
  videoGenerationModelIds
} from '@opencreator/protocol';
import Fastify from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerCreatorServicesRoutes } from '../../src/api/routes.creator-services.js';
import { registerImageGenerationRoutes } from '../../src/api/routes.image-generation.js';
import { registerVideoGenerationRoutes } from '../../src/api/routes.video-generation.js';
import {
  createCreatorServicesConfigStore,
  parseCreatorServicesConfig,
  presentCreatorServicesConfig,
  retainCreatorServicesCredentials,
  type CreatorServicesConfigStore
} from '../../src/creator-services/config-store.js';
import {
  LXMONE_BASE_URL,
  LXMONE_DOCS_URL,
  LXMONE_TERMINAL_FAILURE_STATUSES,
  LxmoneValidationError,
  parseRetryAfterMs,
  probeLxmoneAuth,
  redactLxmoneSensitiveText,
  resolveLxmoneEndpoint
} from '../../src/creator-services/lxmone.js';
import { generateImageContents } from '../../src/image-generation/provider.js';
import { createImageGenerationService } from '../../src/image-generation/service.js';
import { createVideoGenerationService } from '../../src/video-generation/service.js';

let tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.map(dir => rm(dir, { recursive: true, force: true })));
  tempDirs = [];
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'opencreator-lxmone-'));
  tempDirs.push(dir);
  return dir;
}

function createMemoryConfigStore(config = createDefaultCreatorServicesConfig()): CreatorServicesConfigStore {
  let current = structuredClone(config);
  return {
    async read() { return structuredClone(current); },
    async write(next) { current = structuredClone(next); return structuredClone(current); },
    async reset() { current = createDefaultCreatorServicesConfig(); return structuredClone(current); }
  };
}

function headerValue(headers: HeadersInit | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  if (Array.isArray(headers)) {
    return headers.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  }
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return typeof entry?.[1] === 'string' ? entry[1] : undefined;
}

describe('lxmone.xyz provider integration', () => {
  it('enforces the fixed https://lxmone.xyz/v1 base URL and rejects cross-host or insecure URLs', () => {
    expect(LXMONE_BASE_URL).toBe('https://lxmone.xyz/v1');
    expect(LXMONE_DOCS_URL).toBe('https://lxmone.xyz/docs/');
    expect(resolveLxmoneEndpoint('', 'videos').toString()).toBe('https://lxmone.xyz/v1/videos');
    expect(resolveLxmoneEndpoint('https://lxmone.xyz', 'models').toString()).toBe('https://lxmone.xyz/v1/models');
    expect(resolveLxmoneEndpoint('https://lxmone.xyz/v1/', 'videos/vid_1').toString()).toBe('https://lxmone.xyz/v1/videos/vid_1');

    for (const invalid of [
      'http://lxmone.xyz/v1',
      'https://evil.example/v1',
      'https://127.0.0.1/v1',
      'https://user:secret@lxmone.xyz/v1',
      'https://lxmone.xyz/v1?foo=bar',
      'https://lxmone.xyz/v1#frag',
      'https://lxmone.xyz/v2',
      'https://lxmone.xyz:8443/v1'
    ]) {
      expect(() => resolveLxmoneEndpoint(invalid, 'videos')).toThrow(LxmoneValidationError);
      const config = createDefaultCreatorServicesConfig();
      config.video.lxmone.baseUrl = invalid;
      expect(() => parseCreatorServicesConfig(config)).toThrow();
    }
  });

  it('keeps lxmone.xyz strictly opt-in, parses legacy configs cleanly, and redacts/retains API keys', async () => {
    const defaults = createDefaultCreatorServicesConfig();
    expect(defaults.video.provider).toBe('seedance');
    expect(defaults.image.provider).toBe('codex-native');
    expect(defaults.video.lxmone).toEqual({
      baseUrl: 'https://lxmone.xyz/v1',
      apiKey: '',
      model: defaultVideoGenerationModels.lxmone
    });
    expect(defaults.image.lxmone).toEqual({
      baseUrl: 'https://lxmone.xyz/v1',
      apiKey: '',
      model: 'seedream-5.5'
    });
    expect(videoGenerationModelIds.lxmone).toEqual([
      'seedance-2.6-flash',
      'seedance-2.6',
      'wan3.0-video',
      'kling-4.5-preview',
      'pixverse-v7',
      'happywan'
    ]);

    // Legacy persisted config without lxmone blocks parses cleanly.
    const legacy = structuredClone(defaults) as Record<string, unknown>;
    const legacyImage = structuredClone(defaults.image) as Record<string, unknown>;
    const legacyVideo = structuredClone(defaults.video) as Record<string, unknown>;
    delete legacyImage.lxmone;
    delete legacyVideo.lxmone;
    legacy.image = legacyImage;
    legacy.video = legacyVideo;
    const store = createCreatorServicesConfigStore({
      getPassword: async () => JSON.stringify(legacy),
      setPassword: async () => undefined,
      deletePassword: async () => undefined
    });
    const loaded = await store.read();
    expect(loaded.video.lxmone.baseUrl).toBe('https://lxmone.xyz/v1');
    expect(loaded.image.lxmone.baseUrl).toBe('https://lxmone.xyz/v1');

    // Credential redaction and retention.
    const configured = createDefaultCreatorServicesConfig();
    configured.video.lxmone.apiKey = 'sk-lxmone-video-secret';
    configured.image.lxmone.apiKey = 'sk-lxmone-image-secret';
    const presented = presentCreatorServicesConfig(configured);
    expect(presented.config.video.lxmone.apiKey).toBe('');
    expect(presented.config.image.lxmone.apiKey).toBe('');
    expect(presented.configuredCredentials).toEqual(
      expect.arrayContaining(['video.lxmone.apiKey', 'image.lxmone.apiKey'])
    );
    const retained = retainCreatorServicesCredentials(presented.config, configured);
    expect(retained.video.lxmone.apiKey).toBe('sk-lxmone-video-secret');
    expect(retained.image.lxmone.apiKey).toBe('sk-lxmone-image-secret');
    const cleared = retainCreatorServicesCredentials(presented.config, configured, ['video.lxmone.apiKey']);
    expect(cleared.video.lxmone.apiKey).toBe('');
    expect(cleared.image.lxmone.apiKey).toBe('sk-lxmone-image-secret');
  });

  it('probes GET https://lxmone.xyz/v1/models with redirect:error and redacts keys on 401/errors', async () => {
    const apiKey = 'sk-lxmone-probe-secret-1234';
    const fetchOk = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe('https://lxmone.xyz/v1/models');
      expect(init?.redirect).toBe('error');
      expect(headerValue(init?.headers, 'authorization')).toBe(`Bearer ${apiKey}`);
      return Response.json({ data: [{ id: 'seedance-2.6-flash' }, { id: 'seedream-5.5' }] }, { status: 200 });
    });
    const ok = await probeLxmoneAuth({ apiKey, fetchImpl: fetchOk as typeof fetch });
    expect(ok).toEqual({
      connected: true,
      status: 200,
      models: ['seedance-2.6-flash', 'seedream-5.5']
    });

    const fetch401 = vi.fn(async () => new Response(JSON.stringify({
      error: { message: `invalid key ${apiKey}` }
    }), { status: 401 }));
    const unauth = await probeLxmoneAuth({ apiKey, fetchImpl: fetch401 as typeof fetch });
    expect(unauth.connected).toBe(false);
    expect(unauth.status).toBe(401);
    expect(JSON.stringify(unauth)).not.toContain(apiKey);

    const fetchRedirectError = vi.fn(async () => {
      throw new TypeError(`unexpected redirect with Bearer ${apiKey}`);
    });
    const redirFail = await probeLxmoneAuth({ apiKey, fetchImpl: fetchRedirectError as typeof fetch });
    expect(redirFail.connected).toBe(false);
    expect(redirFail.error).not.toContain(apiKey);

    // Daemon route POST /creator-services/lxmone/test
    const server = Fastify({ logger: false });
    try {
      const config = createDefaultCreatorServicesConfig();
      config.video.lxmone.apiKey = apiKey;
      await registerCreatorServicesRoutes(
        server,
        createMemoryConfigStore(config),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        fetch401 as typeof fetch
      );
      const res = await server.inject({
        method: 'POST',
        url: '/creator-services/lxmone/test',
        payload: { kind: 'video' }
      });
      expect(res.statusCode).toBe(401);
      expect(res.body).not.toContain(apiKey);
    } finally {
      await server.close();
    }
  });

  it('submits a single-attempt billable POST /v1/videos with Idempotency-Key and redirect:error (never retries)', async () => {
    const dataDir = await makeTempDir();
    const apiKey = 'sk-lxmone-submit-secret-5555';
    const config = createDefaultCreatorServicesConfig();
    config.video.provider = 'lxmone';
    config.video.lxmone.apiKey = apiKey;

    const failFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe('error');
      expect(headerValue(init?.headers, 'idempotency-key')).toBe('logical-submit-1');
      return Response.json(
        { error: { code: 'upstream_busy', message: `failed for key ${apiKey}` } },
        { status: 500 }
      );
    });
    const failingService = createVideoGenerationService({
      dataDir,
      configStore: createMemoryConfigStore(config),
      fetchImpl: failFetch as typeof fetch
    });
    let thrown: unknown;
    try {
      await failingService.create(
        { prompt: 'Ocean waves at sunrise', provider: 'lxmone', model: 'seedance-2.6-flash', size: '1280x720', duration: 5 },
        { logicalId: 'logical-submit-1' }
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(failFetch).toHaveBeenCalledTimes(1);
    expect(String((thrown as Error).message)).not.toContain(apiKey);

    // happywan uses `seconds` field; kling-4.5-preview validates duration >= 10 and rejects base64 image before billing.
    const okFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe('https://lxmone.xyz/v1/videos');
      expect(init?.redirect).toBe('error');
      expect(headerValue(init?.headers, 'idempotency-key')).toBeTruthy();
      return Response.json({ id: 'vid_happy_001', status: 'queued', progress: 0 }, { status: 200 });
    });
    const service = createVideoGenerationService({
      dataDir,
      configStore: createMemoryConfigStore(config),
      fetchImpl: okFetch as typeof fetch,
      createId: () => 'lxmone_happy_1234'
    });
    const created = await service.create({
      prompt: 'A quiet rainstorm',
      provider: 'lxmone',
      model: 'happywan',
      size: '720x1280',
      duration: 5
    });
    expect(created.status).toBe('queued');
    expect(JSON.parse(String(okFetch.mock.calls[0]?.[1]?.body))).toEqual({
      model: 'happywan',
      prompt: 'A quiet rainstorm',
      seconds: 5,
      resolution: '720p',
      aspect_ratio: '9:16'
    });

    await expect(service.create({
      prompt: 'Short kling test',
      provider: 'lxmone',
      model: 'kling-4.5-preview',
      size: '1280x720',
      duration: 5
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED', statusCode: 400 });

    await expect(service.create({
      prompt: 'Base64 kling test',
      provider: 'lxmone',
      model: 'kling-4.5-preview',
      size: '1280x720',
      duration: 10,
      referenceImage: { mime: 'image/png', data: Buffer.from('png').toString('base64') }
    })).rejects.toMatchObject({ code: 'VALIDATION_FAILED', statusCode: 400 });
    expect(okFetch).toHaveBeenCalledTimes(1);
  });

  it('handles 429 Retry-After (seconds and HTTP-date) and 409 backoff during GET /v1/videos/{id} polling', async () => {
    expect(parseRetryAfterMs('3')).toBe(3_000);
    expect(parseRetryAfterMs('Wed, 21 Oct 2026 07:28:05 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'))).toBe(5_000);

    const dataDir = await makeTempDir();
    const config = createDefaultCreatorServicesConfig();
    config.video.lxmone.apiKey = 'sk-lxmone-poll-key';
    const sleeps: number[] = [];
    let pollCalls = 0;
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target === 'https://lxmone.xyz/v1/videos' && init?.method === 'POST') {
        return Response.json({ id: 'vid_backoff_1', status: 'queued', progress: 0 }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/videos/vid_backoff_1' && init?.method === 'GET') {
        expect(init?.redirect).toBe('error');
        pollCalls += 1;
        if (pollCalls === 1) {
          return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
            status: 429,
            headers: { 'Retry-After': '2' }
          });
        }
        if (pollCalls === 2) {
          return new Response(JSON.stringify({ error: { message: 'state conflict' } }), { status: 409 });
        }
        return Response.json({ id: 'vid_backoff_1', status: 'in_progress', progress: 55 }, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const service = createVideoGenerationService({
      dataDir,
      configStore: createMemoryConfigStore(config),
      fetchImpl: fetchImpl as typeof fetch,
      sleep: async ms => { sleeps.push(ms); },
      createId: () => 'lxmone_poll_1234'
    });
    await service.create({
      prompt: 'City timelapse',
      provider: 'lxmone',
      model: 'seedance-2.6',
      size: '1280x720',
      duration: 5
    });
    const refreshed = await service.refresh('lxmone_poll_1234');
    expect(refreshed.status).toBe('in_progress');
    expect(refreshed.progress).toBe(55);
    expect(pollCalls).toBe(3);
    expect(sleeps).toEqual([2_000, 1_000]);
  });

  it.each([...LXMONE_TERMINAL_FAILURE_STATUSES])(
    'halts immediately as terminal failed on status "%s" without further polling',
    async terminalStatus => {
      const dataDir = await makeTempDir();
      const config = createDefaultCreatorServicesConfig();
      config.video.lxmone.apiKey = 'sk-lxmone-terminal-key';
      let pollCount = 0;
      const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url) === 'https://lxmone.xyz/v1/videos' && init?.method === 'POST') {
          return Response.json({ id: `vid_${terminalStatus}`, status: 'queued' }, { status: 200 });
        }
        pollCount += 1;
        return Response.json({ id: `vid_${terminalStatus}`, status: terminalStatus }, { status: 200 });
      });

      const service = createVideoGenerationService({
        dataDir,
        configStore: createMemoryConfigStore(config),
        fetchImpl: fetchImpl as typeof fetch,
        createId: () => `term_${terminalStatus}_1234`
      });
      await service.create({
        prompt: 'Terminal check',
        provider: 'lxmone',
        model: 'wan3.0-video',
        size: '1280x720',
        duration: 5
      });
      const first = await service.refresh(`term_${terminalStatus}_1234`);
      expect(first.status).toBe('failed');
      expect(first.publicFacts?.upstreamCode).toBe(terminalStatus);
      expect(pollCount).toBe(1);

      // Subsequent refresh returns persisted terminal state without hitting upstream again.
      const second = await service.refresh(`term_${terminalStatus}_1234`);
      expect(second.status).toBe('failed');
      expect(pollCount).toBe(1);
    }
  );

  it('downloads via /v1/videos/{id}/content fallback with redirect:manual, strips Authorization on 302 CDN hops, enforces HTTPS-only, and redacts signed URLs', async () => {
    const dataDir = await makeTempDir();
    const apiKey = 'sk-lxmone-cdn-secret-8888';
    const config = createDefaultCreatorServicesConfig();
    config.video.lxmone.apiKey = apiKey;
    const mp4Bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const signedCdnUrl = 'https://cdn.example.net/render/video.mp4?X-Amz-Signature=supersecret&token=tok999';

    const calls: Array<{ url: string; auth?: string; redirect?: RequestRedirect }> = [];
    const contentSleeps: number[] = [];
    let contentAttempts = 0;
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      calls.push({
        url: target,
        auth: headerValue(init?.headers, 'authorization'),
        redirect: init?.redirect
      });
      if (target === 'https://lxmone.xyz/v1/videos' && init?.method === 'POST') {
        return Response.json({ id: 'vid_content_302', status: 'queued' }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/videos/vid_content_302' && init?.method === 'GET') {
        return Response.json({ id: 'vid_content_302', status: 'completed', progress: 100 }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/videos/vid_content_302/content') {
        contentAttempts += 1;
        if (contentAttempts === 1) {
          return Response.json({ error: { message: 'not ready yet' } }, { status: 409 });
        }
        return new Response(null, { status: 302, headers: { Location: signedCdnUrl } });
      }
      if (target === signedCdnUrl) {
        return new Response(mp4Bytes, { status: 200, headers: { 'Content-Type': 'video/mp4' } });
      }
      return new Response('not found', { status: 404 });
    });

    const server = Fastify({ logger: false });
    try {
      await registerVideoGenerationRoutes(server, createVideoGenerationService({
        dataDir,
        configStore: createMemoryConfigStore(config),
        fetchImpl: fetchImpl as typeof fetch,
        sleep: async ms => { contentSleeps.push(ms); },
        createId: () => 'lxmone_cdn_1234'
      }));

      const created = await server.inject({
        method: 'POST',
        url: '/video-generation/results',
        payload: { prompt: 'A mountain train', provider: 'lxmone', model: 'pixverse-v7', size: '1280x720', duration: 5 }
      });
      expect(created.statusCode).toBe(202);

      const refreshed = await server.inject({ method: 'GET', url: '/video-generation/results/lxmone_cdn_1234' });
      expect(refreshed.statusCode).toBe(200);
      expect(refreshed.json().result).toMatchObject({ status: 'completed', size: mp4Bytes.length, mime: 'video/mp4' });
      expect(contentAttempts).toBe(2);
      expect(contentSleeps).toEqual([500]);

      const contentCall = calls.find(c => c.url === 'https://lxmone.xyz/v1/videos/vid_content_302/content');
      expect(contentCall).toMatchObject({ auth: `Bearer ${apiKey}`, redirect: 'manual' });
      const cdnCall = calls.find(c => c.url === signedCdnUrl);
      expect(cdnCall).toMatchObject({ auth: undefined, redirect: 'manual' });

      const downloaded = await server.inject({ method: 'GET', url: '/video-generation/results/lxmone_cdn_1234/content' });
      expect(downloaded.statusCode).toBe(200);
      expect(downloaded.rawPayload).toEqual(mp4Bytes);
    } finally {
      await server.close();
    }

    // Reject non-HTTPS CDN redirect hop and redact raw key + signed URL query string.
    const insecureFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target === 'https://lxmone.xyz/v1/videos' && init?.method === 'POST') {
        return Response.json({ id: 'vid_http_hop', status: 'completed' }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/videos/vid_http_hop/content') {
        return new Response(null, { status: 302, headers: { Location: 'http://cdn.example.net/insecure.mp4?sig=leak' } });
      }
      throw new Error('must not follow http:// redirect');
    });
    const insecureService = createVideoGenerationService({
      dataDir,
      configStore: createMemoryConfigStore(config),
      fetchImpl: insecureFetch as typeof fetch,
      createId: () => 'lxmone_http_1234'
    });
    await expect(insecureService.create({
      prompt: 'Insecure redirect test',
      provider: 'lxmone',
      model: 'seedance-2.6-flash',
      size: '1280x720',
      duration: 5
    })).rejects.toThrow(/HTTPS/);

    const redacted = redactLxmoneSensitiveText(
      `Bearer ${apiKey} failed fetching ${signedCdnUrl}`,
      apiKey
    );
    expect(redacted).not.toContain(apiKey);
    expect(redacted).not.toContain('supersecret');
    expect(redacted).not.toContain('tok999');
    expect(redacted).toContain('https://cdn.example.net/render/video.mp4?[REDACTED]');
  });

  it('supports lxmone.xyz image generation and edits with redirect:error, Idempotency-Key, and auth-stripped 302 CDN download', async () => {
    const dataDir = await makeTempDir();
    const apiKey = 'sk-lxmone-img-secret-7777';
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = 'lxmone';
    config.image.lxmone.apiKey = apiKey;
    config.image.lxmone.model = 'seedream-5.5';
    const pngBytes = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('lxmone-img')
    ]);
    const signedImageCdn = 'https://cdn.example.net/img/out.png?sig=secret-img';
    const calls: Array<{ url: string; auth?: string; redirect?: RequestRedirect; idem?: string }> = [];

    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      calls.push({
        url: target,
        auth: headerValue(init?.headers, 'authorization'),
        redirect: init?.redirect,
        idem: headerValue(init?.headers, 'idempotency-key')
      });
      if (target === 'https://lxmone.xyz/v1/images/generations') {
        return Response.json({ data: [{ url: 'https://lxmone.xyz/v1/files/img_1/content' }] }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/files/img_1/content') {
        return new Response(null, { status: 302, headers: { Location: signedImageCdn } });
      }
      if (target === signedImageCdn) {
        return new Response(pngBytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      if (target === 'https://lxmone.xyz/v1/images/edits') {
        return Response.json({ data: [{ b64_json: pngBytes.toString('base64') }] }, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });

    const server = Fastify({ logger: false });
    try {
      await registerImageGenerationRoutes(server, createImageGenerationService({
        dataDir,
        configStore: createMemoryConfigStore(config),
        fetchImpl: fetchImpl as typeof fetch,
        createId: () => 'lxmone_img_1234'
      }));
      const res = await server.inject({
        method: 'POST',
        url: '/image-generation/results',
        payload: {
          prompt: 'Editorial portrait in soft daylight',
          provider: 'lxmone',
          size: '1024x1024',
          quality: 'medium',
          count: 1,
          aspectRatio: '16:9',
          resolution: '2K'
        }
      });
      expect(res.statusCode).toBe(201);
      expect(res.json().result).toMatchObject({ provider: 'lxmone', model: 'seedream-5.5', count: 1 });
      expect(calls[0]).toMatchObject({
        url: 'https://lxmone.xyz/v1/images/generations',
        auth: `Bearer ${apiKey}`,
        redirect: 'error'
      });
      expect(calls[0]?.idem).toBeTruthy();
      expect(calls[1]).toMatchObject({
        url: 'https://lxmone.xyz/v1/files/img_1/content',
        auth: `Bearer ${apiKey}`,
        redirect: 'manual'
      });
      expect(calls[2]).toMatchObject({
        url: signedImageCdn,
        auth: undefined,
        redirect: 'manual'
      });
    } finally {
      await server.close();
    }

    const edited = await generateImageContents(
      { prompt: 'Make it golden hour', provider: 'lxmone', size: '1024x1024', quality: 'medium', count: 1 },
      config,
      { fetchImpl: fetchImpl as typeof fetch, referenceImages: [{ content: pngBytes, mime: 'image/png' }] }
    );
    expect(edited.model).toBe('seedream-5.5');
    expect(calls.at(-1)).toMatchObject({
      url: 'https://lxmone.xyz/v1/images/edits',
      auth: `Bearer ${apiKey}`,
      redirect: 'error'
    });

    // Redacts raw API keys and signed URLs when transport/redirect errors are thrown on lxmone image requests.
    const transportErrorFetch = vi.fn(async () => {
      throw new TypeError(`redirect failed for Bearer ${apiKey} at https://cdn.example.net/out.png?X-Amz-Signature=leak123`);
    });
    let thrownImageErr: unknown;
    try {
      await generateImageContents(
        { prompt: 'Transport error redaction test', provider: 'lxmone', size: '1024x1024', quality: 'medium', count: 1 },
        config,
        { fetchImpl: transportErrorFetch as typeof fetch }
      );
    } catch (error) {
      thrownImageErr = error;
    }
    expect(thrownImageErr).toBeInstanceOf(Error);
    expect((thrownImageErr as Error).message).not.toContain(apiKey);
    expect((thrownImageErr as Error).message).not.toContain('leak123');
    expect(JSON.stringify((thrownImageErr as { publicFacts?: unknown }).publicFacts)).not.toContain(apiKey);
    expect(JSON.stringify((thrownImageErr as { publicFacts?: unknown }).publicFacts)).not.toContain('leak123');
  });

  it('resolves metadata.direct_url and relative /v1/videos/{id}/content video download paths cleanly', async () => {
    const dataDir = await makeTempDir();
    const apiKey = 'sk-lxmone-rel-secret-4321';
    const config = createDefaultCreatorServicesConfig();
    config.video.lxmone.apiKey = apiKey;
    const mp4Bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const directCdnUrl = 'https://cdn.example.net/direct/clip.mp4?sig=direct-secret';
    const redirectCdnUrl = 'https://cdn.example.net/rel/clip.mp4?sig=rel-secret';

    // 1. Completed payload with metadata.direct_url downloads directly without Authorization header.
    const directCalls: Array<{ url: string; auth?: string; redirect?: RequestRedirect }> = [];
    const directFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      directCalls.push({ url: target, auth: headerValue(init?.headers, 'authorization'), redirect: init?.redirect });
      if (target === 'https://lxmone.xyz/v1/videos' && init?.method === 'POST') {
        return Response.json({ id: 'vid_meta_direct', status: 'queued' }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/videos/vid_meta_direct' && init?.method === 'GET') {
        return Response.json({
          id: 'vid_meta_direct',
          status: 'completed',
          progress: 100,
          metadata: { direct_url: directCdnUrl }
        }, { status: 200 });
      }
      if (target === directCdnUrl) {
        return new Response(mp4Bytes, { status: 200, headers: { 'Content-Type': 'video/mp4' } });
      }
      return new Response('not found', { status: 404 });
    });
    const directService = createVideoGenerationService({
      dataDir,
      configStore: createMemoryConfigStore(config),
      fetchImpl: directFetch as typeof fetch,
      createId: () => 'lxmone_meta_1234'
    });
    await directService.create({
      prompt: 'Metadata direct URL test',
      provider: 'lxmone',
      model: 'seedance-2.6-flash',
      size: '1280x720',
      duration: 5
    });
    const directRefreshed = await directService.refresh('lxmone_meta_1234');
    expect(directRefreshed.status).toBe('completed');
    expect(directRefreshed.size).toBe(mp4Bytes.length);
    expect(directCalls.find(call => call.url === directCdnUrl)).toMatchObject({
      auth: undefined,
      redirect: 'manual'
    });

    // 2. Completed payload with relative url "/v1/videos/{id}/content" routes to lxmone.xyz with Bearer auth and strips auth on 302 CDN hop.
    const relCalls: Array<{ url: string; auth?: string; redirect?: RequestRedirect }> = [];
    const relFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      relCalls.push({ url: target, auth: headerValue(init?.headers, 'authorization'), redirect: init?.redirect });
      if (target === 'https://lxmone.xyz/v1/videos' && init?.method === 'POST') {
        return Response.json({ id: 'vid_rel_content', status: 'queued' }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/videos/vid_rel_content' && init?.method === 'GET') {
        return Response.json({
          id: 'vid_rel_content',
          status: 'completed',
          progress: 100,
          url: '/v1/videos/vid_rel_content/content'
        }, { status: 200 });
      }
      if (target === 'https://lxmone.xyz/v1/videos/vid_rel_content/content') {
        return new Response(null, { status: 302, headers: { Location: redirectCdnUrl } });
      }
      if (target === redirectCdnUrl) {
        return new Response(mp4Bytes, { status: 200, headers: { 'Content-Type': 'video/mp4' } });
      }
      return new Response('not found', { status: 404 });
    });
    const relService = createVideoGenerationService({
      dataDir,
      configStore: createMemoryConfigStore(config),
      fetchImpl: relFetch as typeof fetch,
      createId: () => 'lxmone_rel_1234'
    });
    await relService.create({
      prompt: 'Relative content path test',
      provider: 'lxmone',
      model: 'seedance-2.6-flash',
      size: '1280x720',
      duration: 5
    });
    const relRefreshed = await relService.refresh('lxmone_rel_1234');
    expect(relRefreshed.status).toBe('completed');
    expect(relRefreshed.size).toBe(mp4Bytes.length);
    expect(relCalls.find(call => call.url === 'https://lxmone.xyz/v1/videos/vid_rel_content/content')).toMatchObject({
      auth: `Bearer ${apiKey}`,
      redirect: 'manual'
    });
    expect(relCalls.find(call => call.url === redirectCdnUrl)).toMatchObject({
      auth: undefined,
      redirect: 'manual'
    });
  });
});
