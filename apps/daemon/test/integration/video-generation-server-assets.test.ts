import { createServer } from 'node:http';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { createGatewayConfigStore } from '../../src/gateway/config-store.js';

const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const assetId = `ocasset_${'a'.repeat(48)}`;
const expiresAt = '2030-01-01T00:00:00.000Z';

describe('video generation asset route on buildServer()', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  async function startFixture() {
    const root = await mkdtemp(join(tmpdir(), 'oc-video-assets-server-'));
    cleanups.push(() => rm(root, { recursive: true, force: true }));

    let failUpload = false;
    const receivedUploads: Array<{ contentType: string | undefined; bytes: Buffer }> = [];
    let gatewayOrigin = '';

    const bootstrapPayload = () => ({
      schemaVersion: 3 as const,
      transport: 'gateway' as const,
      supplier: 'chatanywhere' as const,
      keyRotation: false,
      account: { id: 'acc-video-assets', email: 'qa@example.test', verified: true },
      keyVersion: '1',
      bindingVersion: 'acc-video-assets:1',
      baseUrl: `${gatewayOrigin}/v1`,
      defaults: { text: 'gpt-5.2', video: 'kling-video-3' },
      models: [
        {
          id: 'gpt-5.2',
          modality: 'text' as const,
          capabilities: ['responses', 'chat'],
          status: 'ready' as const
        },
        {
          id: 'kling-video-3',
          modality: 'video' as const,
          capabilities: ['generate', 'image_to_video'],
          resolutions: ['720p'],
          aspectRatios: ['16:9'],
          durations: [5],
          status: 'ready' as const,
          videoOptions: {
            profile: 'kling',
            maxImages: 30,
            maxVideos: 0,
            maxAudios: 0,
            firstLastFrames: false,
            framesExclusive: false,
            generateAudio: false
          }
        }
      ]
    });

    const gateway = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/api/v1/client/bootstrap') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(bootstrapPayload()));
        return;
      }
      if (url.pathname === '/api/v1/billing/summary' || url.pathname === '/api/v1/billing/balance') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ balanceUnits: '1000000000', grantedUnits: '0', usedUnits: '0' }));
        return;
      }
      if (url.pathname === '/v1/video/assets' && request.method === 'POST') {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        receivedUploads.push({
          contentType: request.headers['content-type'],
          bytes: Buffer.concat(chunks)
        });
        if (failUpload) {
          response.writeHead(502, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ error: { code: 'upstream_error', message: 'simulated failure' } }));
          return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ assetId, expiresAt }));
        return;
      }
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: { code: 'not_found' } }));
    });
    await new Promise<void>(resolve => gateway.listen(0, '127.0.0.1', resolve));
    cleanups.push(async () => {
      gateway.closeAllConnections();
      await new Promise<void>(resolve => gateway.close(() => resolve()));
    });
    const gatewayAddress = gateway.address();
    if (!gatewayAddress || typeof gatewayAddress === 'string') {
      throw new Error('Missing mock gateway address');
    }
    gatewayOrigin = `http://127.0.0.1:${gatewayAddress.port}`;

    const fakeCodexDir = join(root, 'fake-codex');
    await mkdir(fakeCodexDir, { recursive: true });
    const fakeCodexBin = join(fakeCodexDir, 'codex');
    await writeFile(fakeCodexBin, `#!/usr/bin/env node
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
const send = value => process.stdout.write(JSON.stringify(value) + '\\n');
rl.on('line', line => {
  const message = JSON.parse(line);
  if (message.method === 'initialize') {
    send({ id: message.id, result: { userAgent: 'fake' } });
  } else if (message.method === 'skills/extraRoots/set' || message.method === 'config/mcpServer/reload') {
    send({ id: message.id, result: {} });
  } else if (message.method === 'skills/list') {
    send({ id: message.id, result: { data: [{ skills: [] }] } });
  }
});
`, 'utf8');
    await chmod(fakeCodexBin, 0o755);

    const dataDir = join(root, 'data');
    await createGatewayConfigStore(dataDir).writeCredentials({
      ...bootstrapPayload(),
      accessToken: 'test-access-token-123456',
      refreshToken: 'test-refresh-token-123456',
      expiresIn: 900,
      accessExpiresAt: new Date(Date.now() + 900_000).toISOString()
    });

    const server = await buildServer({
      token: 'local-runtime-token',
      appHome: root,
      dataDir,
      codexBin: fakeCodexBin,
      codexHome: join(root, 'codex'),
      localCodexHome: join(root, 'codex'),
      defaultCwd: root,
      defaultProjectRoot: join(root, 'projects'),
      gatewayOrigin,
      runtimeTransport: 'app-server',
      creatorPresetRegistry: {
        catalogHash: 'test-empty',
        listPublished: () => [],
        get: () => {
          throw new Error('preset not found');
        }
      },
      creatorExecutors: [],
      schedulerAutostart: false
    });
    cleanups.push(() => server.close());

    const origin = await server.listen({ host: '127.0.0.1', port: 0 });
    await expect.poll(async () => {
      const state = await fetch(`${origin}/gateway/account`, {
        headers: { Authorization: 'Bearer local-runtime-token' }
      });
      return ((await state.json()) as { activationState?: string }).activationState;
    }, { timeout: 10_000 }).toBe('ready');

    return {
      origin,
      receivedUploads,
      setFailUpload(value: boolean) {
        failUpload = value;
      }
    };
  }

  it('registers authenticated POST /video-generation/assets while keeping retired result routes unregistered', async () => {
    const fixture = await startFixture();

    const uploaded = await fetch(`${fixture.origin}/video-generation/assets?mime=image/png`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer local-runtime-token',
        'Content-Type': 'application/vnd.opencreator.video-reference'
      },
      body: pngBytes
    });
    expect(uploaded.status).toBe(200);
    expect(await uploaded.json()).toEqual({ assetId, expiresAt });
    expect(fixture.receivedUploads).toHaveLength(1);
    expect(fixture.receivedUploads[0]?.contentType).toBe('image/png');
    expect(fixture.receivedUploads[0]?.bytes.equals(pngBytes)).toBe(true);

    const unauthorized = await fetch(`${fixture.origin}/video-generation/assets?mime=image/png`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/vnd.opencreator.video-reference' },
      body: pngBytes
    });
    expect(unauthorized.status).toBe(401);

    fixture.setFailUpload(true);
    const failed = await fetch(`${fixture.origin}/video-generation/assets?mime=image/png`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer local-runtime-token',
        'Content-Type': 'application/vnd.opencreator.video-reference'
      },
      body: pngBytes
    });
    expect(failed.status).toBe(502);
    expect(await failed.json()).toMatchObject({
      error: {
        code: 'VIDEO_GENERATION_UPSTREAM_ERROR',
        publicFacts: {
          kind: 'unavailable',
          provider: 'opencreator-gateway-video',
          httpStatus: 502
        }
      }
    });

    const retired = await fetch(`${fixture.origin}/video-generation/results`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer local-runtime-token',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        prompt: 'Retired route check',
        provider: 'seedance',
        size: '1280x720',
        duration: 5
      })
    });
    expect(retired.status).toBe(404);
  });
});
