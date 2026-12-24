import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { createGatewayCreatorSource as CreateGatewayCreatorSourceFn } from '../../src/gateway/creator-service-source.js';
import type { SchedulerService } from '../../src/scheduler/service.js';

const captured = vi.hoisted(() => ({
  calls: [] as Array<Parameters<typeof CreateGatewayCreatorSourceFn>[0]>
}));

vi.mock('../../src/gateway/creator-service-source.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../src/gateway/creator-service-source.js')>();
  return {
    ...actual,
    createGatewayCreatorSource: vi.fn((input: Parameters<typeof actual.createGatewayCreatorSource>[0]) => {
      captured.calls.push(input);
      return actual.createGatewayCreatorSource(input);
    })
  };
});

import { buildServer } from '../../src/api/server.js';
import { createFileCreatorServicesConfigStore } from '../../src/creator-services/config-store.js';

afterEach(() => {
  captured.calls.length = 0;
});

it('wires createOfficialFetch with readCommonProxy into createGatewayCreatorSource in server.ts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oc-server-gateway-wiring-'));
  const dataDir = join(root, 'data');
  const connectTargets: string[] = [];
  const proxyServer = createHttpServer();
  proxyServer.on('connect', (req, socket) => {
    connectTargets.push(req.url ?? '');
    socket.end('HTTP/1.1 502 Proxy Mock\r\n\r\n');
  });
  await new Promise<void>(resolve => proxyServer.listen(0, '127.0.0.1', resolve));
  const proxyPort = (proxyServer.address() as AddressInfo).port;
  const configStore = createFileCreatorServicesConfigStore(join(dataDir, 'config', 'creator-services.json'));
  const initialConfig = await configStore.read();
  await configStore.write({ ...initialConfig, proxy: `http://127.0.0.1:${proxyPort}` });

  const scheduler = { start: vi.fn(), stop: vi.fn(), refreshTimer: vi.fn() } as unknown as SchedulerService;
  let server: Awaited<ReturnType<typeof buildServer>> | undefined;
  try {
    server = await buildServer({
      token: 'local-runtime-token',
      appHome: root,
      dataDir,
      codexHome: join(root, 'codex'),
      localCodexHome: join(root, 'codex'),
      defaultCwd: root,
      defaultProjectRoot: join(root, 'projects'),
      creatorExecutors: [],
      schedulerAutostart: false,
      scheduler
    });
    expect(captured.calls).toHaveLength(1);
    const wiredFetcher = captured.calls[0]?.fetcher;
    expect(typeof wiredFetcher).toBe('function');
    const response = await wiredFetcher!('https://gateway.example/v1/images/generations', { method: 'POST', body: '{}' });
    await response.body?.cancel();
    expect(response.status).toBe(502);
    expect(connectTargets).toContain('gateway.example:443');
  } finally {
    await server?.close();
    proxyServer.closeAllConnections();
    await new Promise<void>(resolve => proxyServer.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
});
